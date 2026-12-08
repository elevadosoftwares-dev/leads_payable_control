// Suppliers, invoices, approvals, payments, invoice owners and invoice PDFs.
// These functions hold the access rules (who may edit, delete, approve or pay), checked inside
// transactions where it matters. The accounting maths (GST, payment status, unique invoice numbers, payment needs
// approval) is enforced by database/schema.sql itself.
import { randomUUID } from "node:crypto";

import type { SessionUser } from "./auth.server";
import {
  isConstraintError,
  isDuplicateKeyError,
  lowerId,
  request,
  sql,
  withTransaction,
} from "./db.server";
import type { Invoice } from "@/lib/invoices";

type Supplier = {
  id: string;
  name: string;
  payment_term: string;
  contact_numbers: string;
  bank_details: string;
  uen: string | null;
  gst_registration_number: string | null;
  address_line_1: string | null;
  postal_code: string | null;
  country: string | null;
  created_by: string;
  created_at: string;
};
export type SupplierInput = {
  name: string;
  payment_term: string;
  contact_numbers: string;
  bank_details: string;
  uen: string;
  gst_registration_number: string;
  address_line_1: string;
  postal_code: string;
  country: string;
};
export type InvoiceInput = {
  number: string;
  owner: string;
  owner_id?: string | null | undefined;
  pdf_path?: string | null | undefined;
  supplier: string;
  supplier_id: string | null;
  supplier_ref: string;
  description: string;
  invoice_date: string;
  amount: number;
  gst_percent: 0 | 9;
  entered_qb: boolean;
};

const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** Turns constraint violations into the messages the UI shows. */
function friendlyError(error: unknown, invoiceNumber?: string): Error {
  const message = (error as { message?: string } | null)?.message ?? "";
  if (isDuplicateKeyError(error)) {
    if (message.includes("uq_invoices_number"))
      return new Error(`Duplicate invoice number: ${invoiceNumber ?? ""}`.trim());
    if (message.includes("uq_invoice_owners_name"))
      return new Error("An invoice owner with this name already exists");
    return new Error("This record already exists");
  }
  if (isConstraintError(error)) {
    if (message.includes("fk_invoices_owner"))
      return new Error("The selected invoice owner no longer exists");
    if (message.includes("fk_invoices_supplier"))
      return new Error("The selected supplier no longer exists");
    if (message.includes("ck_invoices_amounts"))
      return new Error("Paid amount cannot exceed the invoice total");
    if (message.includes("ck_invoices_payment_needs_approval"))
      return new Error("Payments require an approved invoice");
    if (message.includes("ck_invoices_paid_date")) return new Error("A paid date is required");
    if (message.includes("ck_invoices_gst_rate")) return new Error("GST must be 0 or 9 percent");
    return new Error("This change breaks an accounting rule and was not saved");
  }
  return error instanceof Error ? error : new Error("Something went wrong");
}

async function actorName(tx: sql.Transaction, user: SessionUser): Promise<string> {
  const { recordset } = await new sql.Request(tx)
    .input("id", sql.UniqueIdentifier, user.userId)
    .query<{ name: string }>(
      `SELECT COALESCE(NULLIF(full_name, N''), email) AS name FROM dbo.users WHERE id = @id`,
    );
  return recordset[0]?.name ?? "System";
}

async function addHistory(
  tx: sql.Transaction,
  user: SessionUser,
  invoiceId: string,
  previous: string | null,
  next: string,
  reason: string | null,
) {
  await new sql.Request(tx)
    .input("invoice_id", sql.UniqueIdentifier, invoiceId)
    .input("previous_status", sql.NVarChar(20), previous)
    .input("new_status", sql.NVarChar(20), next)
    .input("actor_id", sql.UniqueIdentifier, user.userId)
    .input("actor_name", sql.NVarChar(320), await actorName(tx, user))
    .input("reason", sql.NVarChar(1000), reason)
    .query(
      `INSERT INTO dbo.approval_history (invoice_id, previous_status, new_status, actor_id, actor_name, reason)
       VALUES (@invoice_id, @previous_status, @new_status, @actor_id, @actor_name, @reason)`,
    );
}

// ------------------------------------------------------------------ suppliers
export async function listSuppliers(): Promise<Supplier[]> {
  const { recordset } = await (
    await request()
  ).query<Supplier & { created_at: Date }>(
    `SELECT id, name, payment_term, contact_numbers, bank_details, uen, gst_registration_number,
            address_line_1, postal_code, country, created_by, created_at
       FROM dbo.suppliers ORDER BY name`,
  );
  return recordset.map((s) => ({
    ...s,
    id: lowerId(s.id),
    created_by: lowerId(s.created_by),
    created_at: s.created_at.toISOString(),
  }));
}

export async function addSupplier(user: SessionUser, s: SupplierInput) {
  await (
    await request()
  )
    .input("name", sql.NVarChar(200), s.name)
    .input("payment_term", sql.NVarChar(200), s.payment_term)
    .input("contact_numbers", sql.NVarChar(300), s.contact_numbers)
    .input("bank_details", sql.NVarChar(1000), s.bank_details)
    .input("uen", sql.NVarChar(50), s.uen)
    .input("gst_registration_number", sql.NVarChar(50), s.gst_registration_number)
    .input("address_line_1", sql.NVarChar(300), s.address_line_1)
    .input("postal_code", sql.NVarChar(20), s.postal_code)
    .input("country", sql.NVarChar(100), s.country)
    .input("created_by", sql.UniqueIdentifier, user.userId)
    .query(
      `INSERT INTO dbo.suppliers (name, payment_term, contact_numbers, bank_details, uen, gst_registration_number,
                                  address_line_1, postal_code, country, created_by)
       VALUES (@name, @payment_term, @contact_numbers, @bank_details, @uen, @gst_registration_number,
               @address_line_1, @postal_code, @country, @created_by)`,
    );
}

/**
 * Only the person who added a supplier, or an admin, may delete it. Invoices keep the supplier
 * name (supplier_id is cleared).
 */
export async function removeSupplier(user: SessionUser, id: string) {
  const { recordset } = await (
    await request()
  )
    .input("id", sql.UniqueIdentifier, id)
    .input("user_id", sql.UniqueIdentifier, user.userId)
    .input("is_admin", sql.Bit, user.isAdmin)
    .query(
      `DELETE FROM dbo.suppliers OUTPUT deleted.id
        WHERE id = @id AND (@is_admin = 1 OR created_by = @user_id)`,
    );
  if (!recordset.length)
    throw new Error("Only the person who added this supplier or an admin can delete it");
}

// ------------------------------------------------------------------ invoice owners
export async function listInvoiceOwners() {
  const { recordset } = await (
    await request()
  ).query<{ id: string; name: string; created_at: Date }>(
    `SELECT id, name, created_at FROM dbo.invoice_owners ORDER BY name`,
  );
  return recordset.map((o) => ({
    id: lowerId(o.id),
    name: o.name,
    created_at: o.created_at.toISOString(),
  }));
}

export async function saveInvoiceOwner(owner: { id?: string | undefined; name: string }) {
  try {
    const req = (await request()).input("name", sql.NVarChar(200), owner.name);
    if (owner.id) {
      const { recordset } = await req
        .input("id", sql.UniqueIdentifier, owner.id)
        .query(`UPDATE dbo.invoice_owners SET name = @name OUTPUT inserted.id WHERE id = @id`);
      if (!recordset.length) throw new Error("Invoice owner not found");
    } else {
      await req.query(`INSERT INTO dbo.invoice_owners (name) VALUES (@name)`);
    }
  } catch (error) {
    throw friendlyError(error);
  }
}

/** Invoices keep their recorded owner name; only the link is cleared. */
export async function removeInvoiceOwner(id: string) {
  await (
    await request()
  )
    .input("id", sql.UniqueIdentifier, id)
    .query(`DELETE FROM dbo.invoice_owners WHERE id = @id`);
}

// ------------------------------------------------------------------ invoices
const INVOICE_COLUMNS = `id, number, owner, owner_id, supplier, supplier_id, supplier_ref, description,
  CONVERT(CHAR(10), invoice_date, 23) AS invoice_date, amount, gst_percent, gst, amount_paid, payment,
  CONVERT(CHAR(10), paid_date, 23) AS paid_date, entered_qb, approval, rejection_reason, pdf_path,
  created_by, created_at`;

export async function listInvoices(): Promise<Invoice[]> {
  const { recordset } = await (
    await request()
  ).query<Invoice & { created_at: Date }>(
    `SELECT ${INVOICE_COLUMNS} FROM dbo.invoices ORDER BY created_at DESC`,
  );
  return recordset.map((i) => ({
    ...i,
    id: lowerId(i.id),
    owner_id: lowerId(i.owner_id ?? null),
    supplier_id: lowerId(i.supplier_id ?? null),
    created_by: lowerId(i.created_by),
    created_at: i.created_at.toISOString(),
  }));
}

/** A newly attached PDF must be one the user uploaded themselves. */
async function assertOwnPdf(tx: sql.Transaction, user: SessionUser, path: string) {
  if (!path.startsWith(`${user.userId}/`)) throw new Error("Invalid invoice PDF path");
  const { recordset } = await new sql.Request(tx)
    .input("path", sql.NVarChar(100), path)
    .query(`SELECT 1 AS ok FROM dbo.invoice_pdfs WHERE path = @path`);
  if (!recordset.length)
    throw new Error("The uploaded PDF could not be found; please attach it again");
}

function invoiceInputs(req: sql.Request, i: InvoiceInput) {
  return req
    .input("number", sql.NVarChar(100), i.number)
    .input("owner", sql.NVarChar(200), i.owner)
    .input("owner_id", sql.UniqueIdentifier, i.owner_id ?? null)
    .input("supplier", sql.NVarChar(200), i.supplier)
    .input("supplier_id", sql.UniqueIdentifier, i.supplier_id ?? null)
    .input("supplier_ref", sql.NVarChar(200), i.supplier_ref)
    .input("description", sql.NVarChar(2000), i.description)
    .input("invoice_date", sql.VarChar(10), i.invoice_date)
    .input("amount", sql.Decimal(12, 2), i.amount)
    .input("gst_percent", sql.Int, i.gst_percent)
    .input("entered_qb", sql.Bit, i.entered_qb)
    .input("pdf_path", sql.NVarChar(100), i.pdf_path ?? null);
}

/**
 * Creates or edits an invoice. Users may edit only their own invoices while they are Pending;
 * admins may edit any invoice. Approval and payment are never changed here.
 */
export async function saveInvoice(
  user: SessionUser,
  id: string | undefined,
  invoice: InvoiceInput,
) {
  try {
    await withTransaction(async (tx) => {
      if (id) {
        const { recordset } = await new sql.Request(tx)
          .input("id", sql.UniqueIdentifier, id)
          .query<{ created_by: string; approval: string; pdf_path: string | null }>(
            `SELECT created_by, approval, pdf_path FROM dbo.invoices WITH (UPDLOCK, ROWLOCK) WHERE id = @id`,
          );
        const current = recordset[0];
        if (!current) throw new Error("Invoice not found");
        if (
          !user.isAdmin &&
          !(lowerId(current.created_by) === user.userId && current.approval === "Pending")
        )
          throw new Error("You can only edit your own invoices while they are pending approval");
        if (invoice.pdf_path && invoice.pdf_path !== current.pdf_path)
          await assertOwnPdf(tx, user, invoice.pdf_path);
        await invoiceInputs(new sql.Request(tx), invoice)
          .input("id", sql.UniqueIdentifier, id)
          .query(
            `UPDATE dbo.invoices SET number = @number, owner = @owner, owner_id = @owner_id, supplier = @supplier,
               supplier_id = @supplier_id, supplier_ref = @supplier_ref, description = @description,
               invoice_date = CONVERT(DATE, @invoice_date, 23), amount = @amount, gst_percent = @gst_percent,
               entered_qb = @entered_qb, pdf_path = @pdf_path
             WHERE id = @id`,
          );
      } else {
        if (invoice.pdf_path) await assertOwnPdf(tx, user, invoice.pdf_path);
        const { recordset } = await invoiceInputs(new sql.Request(tx), invoice)
          .input("created_by", sql.UniqueIdentifier, user.userId)
          .query<{ id: string }>(
            `INSERT INTO dbo.invoices (number, owner, owner_id, supplier, supplier_id, supplier_ref, description,
               invoice_date, amount, gst_percent, entered_qb, pdf_path, approval, created_by)
             OUTPUT inserted.id
             VALUES (@number, @owner, @owner_id, @supplier, @supplier_id, @supplier_ref, @description,
               CONVERT(DATE, @invoice_date, 23), @amount, @gst_percent, @entered_qb, @pdf_path, N'Pending', @created_by)`,
          );
        await addHistory(tx, user, recordset[0]!.id, null, "Pending", null);
      }
    });
  } catch (error) {
    throw friendlyError(error, invoice.number);
  }
}

/** Users may delete only their own pending invoices; admins may delete any invoice. */
export async function deleteInvoice(user: SessionUser, id: string) {
  await withTransaction(async (tx) => {
    const { recordset } = await new sql.Request(tx)
      .input("id", sql.UniqueIdentifier, id)
      .query<{ created_by: string; approval: string; pdf_path: string | null }>(
        `SELECT created_by, approval, pdf_path FROM dbo.invoices WITH (UPDLOCK, ROWLOCK) WHERE id = @id`,
      );
    const current = recordset[0];
    if (!current) throw new Error("Invoice not found");
    if (
      !user.isAdmin &&
      !(lowerId(current.created_by) === user.userId && current.approval === "Pending")
    )
      throw new Error("You can only delete your own invoices while they are pending approval");
    await new sql.Request(tx)
      .input("id", sql.UniqueIdentifier, id)
      .input("pdf_path", sql.NVarChar(100), current.pdf_path)
      .query(
        `DELETE FROM dbo.invoices WHERE id = @id;
         IF @pdf_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM dbo.invoices WHERE pdf_path = @pdf_path)
           DELETE FROM dbo.invoice_pdfs WHERE path = @pdf_path;`,
      );
  });
}

/** Admin only (checked by the caller). Rejecting requires a reason; every change is audited. */
export async function setApproval(
  user: SessionUser,
  id: string,
  approval: "Pending" | "Approved" | "Rejected",
  reason: string | null,
) {
  const trimmed = reason?.trim() || null;
  if (approval === "Rejected" && !trimmed)
    throw new Error("A reason is required to reject an invoice");
  try {
    await withTransaction(async (tx) => {
      const { recordset } = await new sql.Request(tx)
        .input("id", sql.UniqueIdentifier, id)
        .query<{ approval: string; amount_paid: number }>(
          `SELECT approval, amount_paid FROM dbo.invoices WITH (UPDLOCK, ROWLOCK) WHERE id = @id`,
        );
      const current = recordset[0];
      if (!current) throw new Error("Invoice not found");
      if (current.approval === approval) return;
      if (Number(current.amount_paid) > 0 && approval !== "Approved")
        throw new Error(
          "This invoice already has payments recorded; set the paid amount to zero first",
        );
      await new sql.Request(tx)
        .input("id", sql.UniqueIdentifier, id)
        .input("approval", sql.NVarChar(20), approval)
        .input("reason", sql.NVarChar(1000), approval === "Rejected" ? trimmed : null)
        .query(
          `UPDATE dbo.invoices
              SET approval = @approval,
                  rejection_reason = CASE WHEN @approval = N'Rejected' THEN @reason ELSE rejection_reason END
            WHERE id = @id`,
        );
      await addHistory(
        tx,
        user,
        id,
        current.approval,
        approval,
        approval === "Rejected" ? trimmed : null,
      );
    });
  } catch (error) {
    throw friendlyError(error);
  }
}

/** Any signed-in user may record the paid amount and date, but only on approved invoices. */
export async function recordPayment(id: string, amountPaid: number, paidDate: string | null) {
  const amount = Math.round(amountPaid * 100) / 100;
  try {
    await withTransaction(async (tx) => {
      const { recordset } = await new sql.Request(tx)
        .input("id", sql.UniqueIdentifier, id)
        .query<{ approval: string; total: number }>(
          `SELECT approval, amount + gst AS total FROM dbo.invoices WITH (UPDLOCK, ROWLOCK) WHERE id = @id`,
        );
      const current = recordset[0];
      if (!current) throw new Error("Invoice not found");
      if (current.approval !== "Approved") throw new Error("Payments require an approved invoice");
      if (amount > Number(current.total)) throw new Error("Payment exceeds invoice total");
      if (amount > 0 && !paidDate) throw new Error("A paid date is required");
      await new sql.Request(tx)
        .input("id", sql.UniqueIdentifier, id)
        .input("amount_paid", sql.Decimal(14, 2), amount)
        .input("paid_date", sql.VarChar(10), amount === 0 ? null : paidDate)
        .query(
          `UPDATE dbo.invoices SET amount_paid = @amount_paid, paid_date = CONVERT(DATE, @paid_date, 23) WHERE id = @id`,
        );
    });
  } catch (error) {
    throw friendlyError(error);
  }
}

export async function listApprovalHistory(invoiceId: string) {
  const { recordset } = await (
    await request()
  )
    .input("invoice_id", sql.UniqueIdentifier, invoiceId)
    .query<{
      id: string;
      previous_status: string | null;
      new_status: string;
      actor_name: string;
      reason: string | null;
      changed_at: Date;
    }>(
      `SELECT id, previous_status, new_status, actor_name, reason, changed_at
         FROM dbo.approval_history WHERE invoice_id = @invoice_id ORDER BY changed_at DESC`,
    );
  return recordset.map((r) => ({
    ...r,
    id: lowerId(r.id),
    changed_at: r.changed_at.toISOString(),
  }));
}

// ------------------------------------------------------------------ invoice PDFs
export async function readPdfUpload(form: FormData): Promise<{ file: File; bytes: Buffer }> {
  const file = form.get("pdf");
  if (
    !(file instanceof File) ||
    file.type !== "application/pdf" ||
    !file.name.toLowerCase().endsWith(".pdf")
  )
    throw new Error("Select a PDF invoice");
  if (!file.size || file.size > MAX_PDF_BYTES)
    throw new Error("PDF must be between 1 byte and 10 MB");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-")
    throw new Error("This file is not a valid PDF");
  return { file, bytes };
}

/** Stores the PDF under "<user id>/<uuid>.pdf" and returns that path. */
export async function uploadPdf(user: SessionUser, form: FormData): Promise<string> {
  const { file, bytes } = await readPdfUpload(form);
  const path = `${user.userId}/${randomUUID()}.pdf`;
  await (
    await request()
  )
    .input("path", sql.NVarChar(100), path)
    .input("uploaded_by", sql.UniqueIdentifier, user.userId)
    .input("file_name", sql.NVarChar(260), file.name.slice(0, 260))
    .input("size_bytes", sql.Int, bytes.length)
    .input("content", sql.VarBinary(sql.MAX), bytes)
    .query(
      `INSERT INTO dbo.invoice_pdfs (path, uploaded_by, file_name, size_bytes, content)
       VALUES (@path, @uploaded_by, @file_name, @size_bytes, @content)`,
    );
  return path;
}

/** Team members can open any PDF attached to an invoice, plus their own uploads. Returns base64. */
export async function readPdf(user: SessionUser, path: string): Promise<string> {
  const { recordset } = await (
    await request()
  )
    .input("path", sql.NVarChar(100), path)
    .input("own_prefix", sql.NVarChar(100), `${user.userId}/%`)
    .query<{ content: Buffer }>(
      `SELECT p.content FROM dbo.invoice_pdfs p
        WHERE p.path = @path
          AND (p.path LIKE @own_prefix OR EXISTS (SELECT 1 FROM dbo.invoices i WHERE i.pdf_path = p.path))`,
    );
  const row = recordset[0];
  if (!row) throw new Error("Invoice PDF not found");
  return row.content.toString("base64");
}

/** Removes the user's own upload if no invoice uses it (e.g. after a failed save). */
export async function discardPdf(user: SessionUser, path: string) {
  if (!path.startsWith(`${user.userId}/`)) return;
  await (
    await request()
  )
    .input("path", sql.NVarChar(100), path)
    .query(
      `DELETE FROM dbo.invoice_pdfs WHERE path = @path AND NOT EXISTS (SELECT 1 FROM dbo.invoices WHERE pdf_path = @path)`,
    );
}
