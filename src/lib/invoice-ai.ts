import { z } from "zod";

export const extractionSchema = z.object({
  number: z.string().nullable(),
  invoice_date: z.string().nullable(),
  supplier: z.string().nullable(),
  description: z.string().nullable(),
  amount: z.number().nullable(),
  gst_percent: z.number().nullable(),
  currency: z.string().nullable(),
  warnings: z.array(z.string()),
}).strict();
export type InvoiceExtraction = z.infer<typeof extractionSchema>;

export function invoiceSuggestions(data: InvoiceExtraction, suppliers: { id: string; name: string }[]) {
  const patch: { number?: string; invoice_date?: string; description?: string; amount?: string; gst_percent?: 0 | 9; supplier?: string; supplier_id?: string } = {};
  const warnings = [...data.warnings];
  if (data.number?.trim()) patch.number = data.number.trim().slice(0, 100);
  if (data.description?.trim()) patch.description = data.description.trim().slice(0, 2000);
  if (data.invoice_date && /^\d{4}-\d{2}-\d{2}$/.test(data.invoice_date)) {
    const date = new Date(`${data.invoice_date}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === data.invoice_date) patch.invoice_date = data.invoice_date;
    else warnings.push("Check the invoice date.");
  }
  const foreignCurrency = data.currency !== null && !["SGD", "S$"].includes(data.currency.toUpperCase().trim());
  if (foreignCurrency) warnings.push(`Currency is ${data.currency}; enter the Singapore-dollar amount manually.`);
  if (!foreignCurrency && data.amount !== null && Number.isFinite(data.amount) && data.amount >= 0 && data.amount <= 999999999) patch.amount = data.amount.toFixed(2);
  if (data.gst_percent === 0 || data.gst_percent === 9) patch.gst_percent = data.gst_percent;
  else if (data.gst_percent !== null) warnings.push(`GST of ${data.gst_percent}% is not supported; choose 0% or 9%.`);
  const supplier = suppliers.find(s => s.name.trim().toLowerCase() === data.supplier?.trim().toLowerCase());
  if (supplier) { patch.supplier = supplier.name; patch.supplier_id = supplier.id; }
  else if (data.supplier) warnings.push(`Supplier “${data.supplier}” was not matched; select an existing supplier or add it separately.`);
  return { patch, warnings };
}