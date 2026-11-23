import { type Invoice } from "./invoices";

export const GST_REPORT_COLUMNS = [
  "Invoice Date",
  "Invoice Number",
  "Name of Customer",
  "Description of Sales",
  "Invoice amount excluding GST (S$)",
  "GST per invoice (S$)",
] as const;

export const gstReportValues = (invoice: Invoice) => [
  invoice.invoice_date,
  invoice.number,
  invoice.supplier,
  invoice.description,
  Number(invoice.amount),
  Number(invoice.gst),
] as const;