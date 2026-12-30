// Monthly recurring invoices: a shared list of service providers billed every month.
// Any signed-in user may add, edit or delete entries (checked by requireAuth in the callers).
import type { SessionUser } from "./auth.server";
import { lowerId, request, sql } from "./db.server";

export async function listRecurringInvoices() {
  const { recordset } = await (
    await request()
  ).query<{
    id: string;
    service_provider: string;
    note: string;
    created_by: string;
    created_at: Date;
  }>(
    `SELECT id, service_provider, note, created_by, created_at
       FROM dbo.monthly_recurring_invoices ORDER BY service_provider, created_at`,
  );
  return recordset.map((r) => ({
    ...r,
    id: lowerId(r.id),
    created_by: lowerId(r.created_by),
    created_at: r.created_at.toISOString(),
  }));
}

export async function saveRecurringInvoice(
  user: SessionUser,
  entry: { id?: string | undefined; service_provider: string; note: string },
) {
  const req = (await request())
    .input("service_provider", sql.NVarChar(200), entry.service_provider)
    .input("note", sql.NVarChar(2000), entry.note);
  if (entry.id) {
    const { recordset } = await req.input("id", sql.UniqueIdentifier, entry.id).query(
      `UPDATE dbo.monthly_recurring_invoices
            SET service_provider = @service_provider, note = @note
         OUTPUT inserted.id WHERE id = @id`,
    );
    if (!recordset.length) throw new Error("This recurring invoice no longer exists");
  } else {
    await req.input("created_by", sql.UniqueIdentifier, user.userId).query(
      `INSERT INTO dbo.monthly_recurring_invoices (service_provider, note, created_by)
         VALUES (@service_provider, @note, @created_by)`,
    );
  }
}

export async function removeRecurringInvoice(id: string) {
  const { recordset } = await (
    await request()
  )
    .input("id", sql.UniqueIdentifier, id)
    .query(`DELETE FROM dbo.monthly_recurring_invoices OUTPUT deleted.id WHERE id = @id`);
  if (!recordset.length) throw new Error("This recurring invoice could not be deleted");
}
