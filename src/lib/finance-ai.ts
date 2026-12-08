import { z } from "zod";
import { type Invoice, total, balance, duplicateNumber } from "./invoices";

export type SupplierInfo = { id: string; name: string; payment_term?: string | null; gst_registration_number?: string | null };
export type Flag = { severity: "high" | "medium" | "low"; title: string; detail: string };

const round = (n: number) => Math.round(n * 100) / 100;
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Today's date in Singapore, where the invoices are accounted. */
export const todaySg = (now = Date.now()) => iso(new Date(now + 8 * 3600 * 1000));

/** Due date from the supplier's payment term: COD or no term is due on the invoice date. */
export function dueDate(invoiceDate: string, term: string | null | undefined): string {
  const d = new Date(`${invoiceDate}T00:00:00Z`);
  const t = (term ?? "").trim().toLowerCase();
  const days = t === "7 days" ? 7 : t === "2 weeks" ? 14 : t === "30 days" ? 30 : 0;
  if (t === "2 months") {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 2);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  } else d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
const sameSupplier = (a: Invoice, b: Invoice) => a.supplier_id && b.supplier_id ? a.supplier_id === b.supplier_id : a.supplier.trim().toLowerCase() === b.supplier.trim().toLowerCase();

export type PayItem = { id: string; number: string; supplier: string; term: string; total: number; balance: number; due: string; daysOverdue: number };
/** Only approved invoices with a balance can be paid; earliest due date first, then largest balance. */
export function paymentQueue(list: Invoice[], suppliers: SupplierInfo[], today: string): PayItem[] {
  return list.filter(i => i.approval === "Approved" && balance(i) > 0).map(i => {
    const s = suppliers.find(x => x.id === i.supplier_id) ?? suppliers.find(x => x.name.trim().toLowerCase() === i.supplier.trim().toLowerCase());
    const due = dueDate(i.invoice_date, s?.payment_term);
    return { id: i.id, number: i.number, supplier: i.supplier, term: s?.payment_term || "Not set", total: round(total(i)), balance: balance(i), due, daysOverdue: daysBetween(due, today) };
  }).sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : b.balance - a.balance);
}

/** Rule-based checks shown before approval: missing details, duplicates and unusual amounts. */
export function reviewChecks(inv: Invoice, list: Invoice[], today: string, supplier?: SupplierInfo | null): Flag[] {
  const flags: Flag[] = [];
  const others = list.filter(i => i.id !== inv.id);
  if (duplicateNumber(list, inv.number, inv.id)) flags.push({ severity: "high", title: "Duplicate invoice number", detail: `Another invoice already uses the number ${inv.number}.` });
  const twin = others.find(i => i.approval !== "Rejected" && sameSupplier(i, inv) && Number(i.amount) === Number(inv.amount) && i.invoice_date === inv.invoice_date);
  if (twin) flags.push({ severity: "high", title: "Possible duplicate", detail: `Invoice ${twin.number} has the same supplier, date and amount.` });
  if (!(Number(inv.amount) > 0)) flags.push({ severity: "high", title: "No amount", detail: "The invoice amount is zero." });
  const history = others.filter(i => i.approval !== "Rejected" && sameSupplier(i, inv));
  if (history.length >= 3) {
    const avg = history.reduce((a, i) => a + Number(i.amount), 0) / history.length;
    if (avg > 0 && Number(inv.amount) > 2 * avg) flags.push({ severity: "medium", title: "Unusually high amount", detail: `Amount ${round(Number(inv.amount)).toFixed(2)} is more than double this supplier's usual ${round(avg).toFixed(2)} (average of ${history.length} invoices).` });
  }
  if (inv.invoice_date > today) flags.push({ severity: "medium", title: "Invoice date is in the future", detail: `The invoice is dated ${inv.invoice_date}.` });
  else if (daysBetween(inv.invoice_date, today) > 365) flags.push({ severity: "low", title: "Old invoice", detail: "The invoice is more than a year old." });
  if (!inv.supplier_id) flags.push({ severity: "medium", title: "Supplier not in the supplier list", detail: "This invoice is not linked to a saved supplier." });
  if (!inv.owner?.trim()) flags.push({ severity: "medium", title: "No invoice owner", detail: "Invoice owner in Leads is missing." });
  if (!inv.description?.trim()) flags.push({ severity: "medium", title: "No description", detail: "The description is empty." });
  if (supplier) {
    const registered = !!supplier.gst_registration_number?.trim();
    if (registered && Number(inv.gst_percent ?? 0) === 0) flags.push({ severity: "medium", title: "GST may be missing", detail: "The supplier has a GST registration number but this invoice has 0% GST." });
    if (!registered && Number(inv.gst_percent ?? 0) > 0) flags.push({ severity: "medium", title: "Check GST", detail: "GST is charged but the supplier has no GST registration number on file." });
  }
  if (!inv.pdf_path) flags.push({ severity: "low", title: "No invoice PDF", detail: "No PDF is attached to check against." });
  return flags;
}

export type TrendRow = { period: string; total: number; invoices: number; topSuppliers: { name: string; total: number }[] };
/** Spending (excluding rejected invoices) grouped by month, quarter or year, oldest first. */
export function spendingTrends(list: Invoice[], by: "monthly" | "quarterly" | "yearly"): TrendRow[] {
  const groups = new Map<string, Invoice[]>();
  for (const i of list) {
    if (i.approval === "Rejected") continue;
    const y = i.invoice_date.slice(0, 4);
    const key = by === "yearly" ? y : by === "monthly" ? i.invoice_date.slice(0, 7) : `${y}-Q${Math.ceil(Number(i.invoice_date.slice(5, 7)) / 3)}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return [...groups.entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([period, rows]) => {
    const bySupplier = new Map<string, number>();
    for (const i of rows) bySupplier.set(i.supplier || "Unassigned", (bySupplier.get(i.supplier || "Unassigned") ?? 0) + total(i));
    return { period, invoices: rows.length, total: round(rows.reduce((a, i) => a + total(i), 0)), topSuppliers: [...bySupplier.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, t]) => ({ name, total: round(t) })) };
  });
}

export const reviewResultSchema = z.object({ summary: z.string(), points: z.array(z.object({ severity: z.enum(["high", "medium", "low"]), title: z.string(), detail: z.string() })) });
export type ReviewResult = z.infer<typeof reviewResultSchema>;
export const payResultSchema = z.object({ summary: z.string(), items: z.array(z.object({ number: z.string(), reason: z.string() })) });
export const chatInputSchema = z.object({ messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(4000) })).min(1).max(30) });
export type ChatLine = { type: "delta"; text: string } | { type: "error"; message: string } | { type: "done" };
