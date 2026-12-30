// @vitest-environment node
// End-to-end checks of the accounting and access rules against a real SQL Server.
// Skipped unless TEST_DATABASE_URL points at a THROWAWAY database, which is created, migrated,
// used and then DROPPED:
//   $env:TEST_DATABASE_URL="sqlserver://HOST;database=payable_hub_selftest;user=sa;password=...;trustServerCertificate=true"
//   npx vitest run src/server/finance.integration.test.ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sql from "mssql";

const url = process.env["TEST_DATABASE_URL"];
if (url) process.env["DATABASE_URL"] = url;

type Db = typeof import("./db.server");
type Finance = typeof import("./finance.server");
type User = import("./auth.server").SessionUser;
// ConnectionPool keeps its config at runtime, but the mssql typings do not declare it.
const poolConfig = (pool: sql.ConnectionPool) => (pool as unknown as { config: sql.config }).config;

describe.skipIf(!url)("SQL Server finance rules", { timeout: 30_000 }, () => {
  let db: Db;
  let fin: Finance;
  let admin: User;
  let alice: User;
  let bob: User;
  const base = {
    owner: "",
    owner_id: null,
    supplier: "Acme Pte Ltd",
    supplier_id: null,
    supplier_ref: "",
    description: "Stationery",
    invoice_date: "2026-04-15",
    amount: 100,
    gst_percent: 9 as const,
    entered_qb: false,
  };

  const invoiceByNumber = async (n: string) =>
    (await fin.listInvoices()).find((i) => i.number === n)!;
  const pdfForm = (body = "%PDF-1.4 test") => {
    const form = new FormData();
    form.set("pdf", new File([body], "invoice.pdf", { type: "application/pdf" }));
    return form;
  };

  beforeAll(async () => {
    if (!/selftest|test/i.test(url!))
      throw new Error("TEST_DATABASE_URL must name a throwaway *test* database");
    db = await import("./db.server");
    fin = await import("./finance.server");
    const { hashPassword } = await import("./crypto.server");
    await db.getPool(); // creates the database and applies database/schema.sql
    const mk = async (email: string, name: string, isAdmin: boolean): Promise<User> => {
      const { recordset } = await (
        await db.request()
      )
        .input("email", sql.NVarChar, email)
        .input("name", sql.NVarChar, name)
        .input("hash", sql.NVarChar, await hashPassword("password123"))
        .input("admin", sql.Bit, isAdmin)
        .query<{ id: string }>(
          `INSERT INTO dbo.users (email, full_name, password_hash, is_admin) OUTPUT inserted.id VALUES (@email, @name, @hash, @admin)`,
        );
      return { userId: recordset[0]!.id.toLowerCase(), email, fullName: name, isAdmin };
    };
    admin = await mk("admin@test.local", "Ada Admin", true);
    alice = await mk("alice@test.local", "Alice", false);
    bob = await mk("bob@test.local", "", false);
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    const pool = await db.getPool();
    const name = poolConfig(pool).database!;
    await pool.close();
    const master = await new sql.ConnectionPool({
      ...poolConfig(pool),
      database: "master",
    }).connect();
    await master
      .request()
      .batch(
        `ALTER DATABASE ${"[" + name + "]"} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${"[" + name + "]"};`,
      );
    await master.close();
  }, 60_000);

  it("schema script is idempotent (re-applying it changes nothing)", async () => {
    const { default: schema } = await import("../../database/schema.sql?raw");
    // Own connection, like the app's migrator: the script's SET NOCOUNT ON must not reach the pool.
    const conn = await new sql.ConnectionPool({
      ...poolConfig(await db.getPool()),
      pool: { max: 1, min: 0 },
    }).connect();
    try {
      for (const batch of schema.split(/^\s*GO\s*$/im))
        if (batch.trim()) await conn.request().batch(batch);
    } finally {
      await conn.close();
    }
  });

  it("suppliers: add, list, delete keeps invoice supplier name", async () => {
    await fin.addSupplier(alice, {
      name: "Acme Pte Ltd",
      payment_term: "30 days",
      contact_numbers: "",
      bank_details: "",
      uen: "201912345A",
      gst_registration_number: "",
      address_line_1: "",
      postal_code: "",
      country: "Singapore",
    });
    const [s] = await fin.listSuppliers();
    expect(s).toMatchObject({
      name: "Acme Pte Ltd",
      uen: "201912345A",
      country: "Singapore",
      created_by: alice.userId,
    });
    await fin.saveInvoice(alice, undefined, { ...base, number: "SUP-1", supplier_id: s!.id });
    // Only the creator or an admin may delete a supplier.
    await expect(fin.removeSupplier(bob, s!.id)).rejects.toThrow(/Only the person who added/);
    await fin.removeSupplier(alice, s!.id);
    expect(await invoiceByNumber("SUP-1")).toMatchObject({
      supplier: "Acme Pte Ltd",
      supplier_id: null,
    });
    await fin.addSupplier(bob, {
      name: "Bob Supplies",
      payment_term: "",
      contact_numbers: "",
      bank_details: "",
      uen: "",
      gst_registration_number: "",
      address_line_1: "",
      postal_code: "",
      country: "",
    });
    const bobs = (await fin.listSuppliers()).find((x) => x.name === "Bob Supplies")!;
    await fin.removeSupplier(admin, bobs.id);
    expect((await fin.listSuppliers()).some((x) => x.id === bobs.id)).toBe(false);
  });

  it("password reset: one-time token, expires, signs the user out", async () => {
    const pr = await import("./password-reset.server");
    const { sha256Hex, verifyPassword } = await import("./crypto.server");
    const token = "test-reset-token-0123456789abcdef";
    const run = async (q: string) =>
      (await db.request())
        .input("u", sql.UniqueIdentifier, alice.userId)
        .input("h", sql.Char(64), sha256Hex(token))
        .query(q);
    await run(`INSERT INTO dbo.sessions (token_hash, user_id, expires_at) VALUES (REPLICATE('a',64), @u, DATEADD(DAY,1,SYSUTCDATETIME()));
               INSERT INTO dbo.password_resets (token_hash, user_id, expires_at) VALUES (@h, @u, DATEADD(MINUTE,60,SYSUTCDATETIME()));`);
    expect(await pr.isResetTokenValid(token)).toBe(true);
    await pr.resetPasswordWithToken(token, "brand-new-pass");
    const { recordset } = await run(
      `SELECT password_hash, (SELECT COUNT(*) FROM dbo.sessions WHERE user_id=@u) AS sessions FROM dbo.users WHERE id=@u`,
    );
    expect(await verifyPassword("brand-new-pass", recordset[0].password_hash)).toBe(true);
    expect(recordset[0].sessions).toBe(0);
    // Used once only.
    expect(await pr.isResetTokenValid(token)).toBe(false);
    await expect(pr.resetPasswordWithToken(token, "another-pass")).rejects.toThrow(
      /invalid or has expired/,
    );
    // Expired tokens are refused.
    const old = "test-expired-token-0123456789abcdef";
    await (
      await db.request()
    )
      .input("u", sql.UniqueIdentifier, alice.userId)
      .input("h", sql.Char(64), sha256Hex(old))
      .query(
        `INSERT INTO dbo.password_resets (token_hash, user_id, expires_at) VALUES (@h, @u, DATEADD(MINUTE,-1,SYSUTCDATETIME()))`,
      );
    expect(await pr.isResetTokenValid(old)).toBe(false);
  });

  it("new invoices are Pending with database-calculated GST, Unpaid, and audited", async () => {
    await fin.saveInvoice(alice, undefined, { ...base, number: "INV-1" });
    const inv = await invoiceByNumber("INV-1");
    expect(inv).toMatchObject({
      approval: "Pending",
      payment: "Unpaid",
      gst: 9,
      gst_percent: 9,
      amount: 100,
      amount_paid: 0,
      invoice_date: "2026-04-15",
      paid_date: null,
      created_by: alice.userId,
    });
    const history = await fin.listApprovalHistory(inv.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      previous_status: null,
      new_status: "Pending",
      actor_name: "Alice",
    });
    await fin.saveInvoice(alice, undefined, {
      ...base,
      number: "ZERO-GST",
      amount: 55.55,
      gst_percent: 0,
    });
    expect(await invoiceByNumber("ZERO-GST")).toMatchObject({ gst: 0 });
    await fin.saveInvoice(alice, undefined, { ...base, number: "ROUND", amount: 33.33 });
    expect((await invoiceByNumber("ROUND")).gst).toBe(3); // 2.9997 -> 3.00
  });

  it("rejects duplicate invoice numbers ignoring case and spaces", async () => {
    await expect(fin.saveInvoice(bob, undefined, { ...base, number: " inv-1 " })).rejects.toThrow(
      "Duplicate invoice number",
    );
  });

  it("users edit only their own pending invoices; admins edit any", async () => {
    const inv = await invoiceByNumber("INV-1");
    await fin.saveInvoice(alice, inv.id, { ...base, number: "INV-1", amount: 200 });
    expect(await invoiceByNumber("INV-1")).toMatchObject({ amount: 200, gst: 18 });
    await expect(fin.saveInvoice(bob, inv.id, { ...base, number: "INV-1" })).rejects.toThrow(
      "your own invoices",
    );
    await expect(fin.deleteInvoice(bob, inv.id)).rejects.toThrow("your own invoices");
    await fin.saveInvoice(admin, inv.id, { ...base, number: "INV-1", amount: 100 });
    expect((await invoiceByNumber("INV-1")).amount).toBe(100);
  });

  it("payments require approval", async () => {
    const inv = await invoiceByNumber("INV-1");
    await expect(fin.recordPayment(inv.id, 10, "2026-05-01")).rejects.toThrow("approved invoice");
  });

  it("rejection needs a reason and is recorded in history", async () => {
    await fin.saveInvoice(alice, undefined, { ...base, number: "REJ-1" });
    const inv = await invoiceByNumber("REJ-1");
    await expect(fin.setApproval(admin, inv.id, "Rejected", "  ")).rejects.toThrow(
      "reason is required",
    );
    await fin.setApproval(admin, inv.id, "Rejected", "Wrong supplier");
    expect(await invoiceByNumber("REJ-1")).toMatchObject({
      approval: "Rejected",
      rejection_reason: "Wrong supplier",
    });
    const [latest] = await fin.listApprovalHistory(inv.id);
    expect(latest).toMatchObject({
      previous_status: "Pending",
      new_status: "Rejected",
      reason: "Wrong supplier",
      actor_name: "Ada Admin",
    });
  });

  it("approved invoices: partial and full payments, limits and paid date", async () => {
    const inv = await invoiceByNumber("INV-1");
    await fin.setApproval(admin, inv.id, "Approved", null);
    await expect(fin.recordPayment(inv.id, 40, null)).rejects.toThrow("paid date");
    await fin.recordPayment(inv.id, 40, "2026-05-01");
    expect(await invoiceByNumber("INV-1")).toMatchObject({
      payment: "Partially paid",
      amount_paid: 40,
      paid_date: "2026-05-01",
    });
    await expect(fin.recordPayment(inv.id, 109.01, "2026-05-02")).rejects.toThrow("exceeds");
    await fin.recordPayment(inv.id, 109, "2026-05-03");
    expect(await invoiceByNumber("INV-1")).toMatchObject({
      payment: "Fully paid",
      amount_paid: 109,
      paid_date: "2026-05-03",
    });
    await expect(fin.setApproval(admin, inv.id, "Rejected", "late")).rejects.toThrow(
      "payments recorded",
    );
    await expect(fin.saveInvoice(alice, inv.id, { ...base, number: "INV-1" })).rejects.toThrow(
      "your own invoices",
    );
    await expect(
      fin.saveInvoice(admin, inv.id, { ...base, number: "INV-1", amount: 50 }),
    ).rejects.toThrow("cannot exceed");
    await fin.recordPayment(inv.id, 0, "2026-05-04");
    expect(await invoiceByNumber("INV-1")).toMatchObject({
      payment: "Unpaid",
      amount_paid: 0,
      paid_date: null,
    });
  });

  it("approval history cannot be edited or deleted, but goes with its invoice", async () => {
    const inv = await invoiceByNumber("REJ-1");
    await expect(
      (await db.request()).query(`UPDATE dbo.approval_history SET actor_name = N'x'`),
    ).rejects.toThrow("cannot be changed");
    await expect((await db.request()).query(`DELETE FROM dbo.approval_history`)).rejects.toThrow(
      "cannot be changed",
    );
    await fin.deleteInvoice(admin, inv.id);
    expect(await fin.listApprovalHistory(inv.id)).toHaveLength(0);
  });

  it("invoice owners: admin masterlist with unique names; deletion keeps invoice owner name", async () => {
    await fin.saveInvoiceOwner({ name: "Finance Team" });
    await expect(fin.saveInvoiceOwner({ name: " finance team " })).rejects.toThrow(
      "already exists",
    );
    const [owner] = await fin.listInvoiceOwners();
    await fin.saveInvoiceOwner({ id: owner!.id, name: "Finance" });
    await fin.saveInvoice(alice, undefined, {
      ...base,
      number: "OWN-1",
      owner: "Finance",
      owner_id: owner!.id,
    });
    await fin.removeInvoiceOwner(owner!.id);
    expect(await invoiceByNumber("OWN-1")).toMatchObject({ owner: "Finance", owner_id: null });
  });

  it("recurring invoices: shared list any user can add to, edit and delete from", async () => {
    const rec = await import("./recurring-invoices.server");
    await rec.saveRecurringInvoice(alice, { service_provider: "Zeta Hosting", note: "" });
    await rec.saveRecurringInvoice(alice, { service_provider: "Acme Telecom", note: "Fibre" });
    const rows = await rec.listRecurringInvoices();
    expect(rows.map((r) => r.service_provider)).toEqual(["Acme Telecom", "Zeta Hosting"]);
    expect(rows[0]).toMatchObject({ note: "Fibre", created_by: alice.userId });
    const id = rows[0]!.id;
    await rec.saveRecurringInvoice(bob, { id, service_provider: "Acme Telecom", note: "5G" });
    expect((await rec.listRecurringInvoices())[0]).toMatchObject({
      id,
      note: "5G",
      created_by: alice.userId, // editing keeps the original creator
    });
    await rec.removeRecurringInvoice(id);
    expect(await rec.listRecurringInvoices()).toHaveLength(1);
    await expect(rec.removeRecurringInvoice(id)).rejects.toThrow("could not be deleted");
    await expect(
      rec.saveRecurringInvoice(bob, { id, service_provider: "Gone", note: "" }),
    ).rejects.toThrow("no longer exists");
  });

  it("invoice PDFs: upload, attach, team access, cleanup", async () => {
    await expect(fin.uploadPdf(alice, pdfForm("not a pdf"))).rejects.toThrow("not a valid PDF");
    const path = await fin.uploadPdf(alice, pdfForm());
    expect(path).toMatch(new RegExp(`^${alice.userId}/[0-9a-f-]{36}\\.pdf$`));
    await expect(fin.readPdf(bob, path)).rejects.toThrow("not found"); // not attached yet
    await expect(
      fin.saveInvoice(bob, undefined, { ...base, number: "PDF-X", pdf_path: path }),
    ).rejects.toThrow("Invalid invoice PDF path");
    await fin.saveInvoice(alice, undefined, { ...base, number: "PDF-1", pdf_path: path });
    expect(Buffer.from(await fin.readPdf(bob, path), "base64").toString()).toBe("%PDF-1.4 test");
    await fin.discardPdf(alice, path); // attached: must be kept
    expect(await fin.readPdf(alice, path)).toBeTruthy();
    const orphan = await fin.uploadPdf(alice, pdfForm());
    await fin.discardPdf(alice, orphan);
    await expect(fin.readPdf(alice, orphan)).rejects.toThrow("not found");
    await fin.deleteInvoice(alice, (await invoiceByNumber("PDF-1")).id);
    await expect(fin.readPdf(alice, path)).rejects.toThrow("not found");
  });
});
