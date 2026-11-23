import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdmin, requireAuth } from "@/lib/auth-middleware";
import { supplierSchema, invoiceSchema, paymentSchema, ownerSchema } from "./finance-schema";

const idSchema = z.object({ id: z.string().uuid() });
const pdfPathSchema = z.object({ path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/) });
const finance = () => import("@/server/finance.server");

// ------------------------------------------------------------------ suppliers
export const listSuppliers = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => (await finance()).listSuppliers());
export const saveSupplier = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) => supplierSchema.parse(input))
  .handler(async ({ data, context }) => {
    await (await finance()).addSupplier(context.user, data);
    return { ok: true };
  });
export const deleteSupplier = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) => idSchema.parse(input))
  .handler(async ({ data }) => {
    await (await finance()).removeSupplier(data.id);
    return { ok: true };
  });

// ------------------------------------------------------------------ invoices
export const listInvoices = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => (await finance()).listInvoices());
export const saveInvoice = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) =>
    z.object({ id: z.string().uuid().optional(), invoice: invoiceSchema }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await (await finance()).saveInvoice(context.user, data.id, data.invoice);
    return { ok: true };
  });
export const deleteInvoice = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) => idSchema.parse(input))
  .handler(async ({ data, context }) => {
    await (await finance()).deleteInvoice(context.user, data.id);
    return { ok: true };
  });
export const setInvoiceApproval = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((input) =>
    z
      .object({
        id: z.string().uuid(),
        approval: z.enum(["Pending", "Approved", "Rejected"]),
        reason: z.string().max(1000).nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await (await finance()).setApproval(context.user, data.id, data.approval, data.reason ?? null);
    return { ok: true };
  });
export const recordPayment = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) => paymentSchema.parse(input))
  .handler(async ({ data }) => {
    await (await finance()).recordPayment(data.id, data.amount_paid, data.paid_date);
    return { ok: true };
  });
export const listApprovalHistory = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator((input) => idSchema.parse(input))
  .handler(async ({ data }) => (await finance()).listApprovalHistory(data.id));

// ------------------------------------------------------------------ invoice owners (admin-managed masterlist)
export const listInvoiceOwners = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => (await finance()).listInvoiceOwners());
export const saveInvoiceOwner = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((input) => ownerSchema.parse(input))
  .handler(async ({ data }) => {
    await (await finance()).saveInvoiceOwner(data);
    return { ok: true };
  });
export const deleteInvoiceOwner = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((input) => idSchema.parse(input))
  .handler(async ({ data }) => {
    await (await finance()).removeInvoiceOwner(data.id);
    return { ok: true };
  });

// ------------------------------------------------------------------ invoice PDFs
export const uploadInvoicePdfFile = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: FormData) => {
    if (!(input instanceof FormData)) throw new Error("Select a PDF invoice");
    return input;
  })
  .handler(async ({ data, context }) => ({
    path: await (await finance()).uploadPdf(context.user, data),
  }));
export const getInvoicePdf = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) => pdfPathSchema.parse(input))
  .handler(async ({ data, context }) => ({
    base64: await (await finance()).readPdf(context.user, data.path),
  }));
export const discardInvoicePdf = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input) => pdfPathSchema.parse(input))
  .handler(async ({ data, context }) => {
    await (await finance()).discardPdf(context.user, data.path);
    return { ok: true };
  });
