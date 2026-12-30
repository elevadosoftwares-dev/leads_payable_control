import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";

const recurringInvoiceSchema = z.object({
  id: z.string().uuid().optional(),
  service_provider: z.string().trim().min(1, "Enter a recurring service provider").max(200),
  note: z.string().trim().max(2000),
});

const recurring = () => import("@/server/recurring-invoices.server");

// A shared team list: any signed-in user may add, edit or delete entries.
export const listRecurringInvoices = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => (await recurring()).listRecurringInvoices());

export const saveRecurringInvoice = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((input) => recurringInvoiceSchema.parse(input))
  .handler(async ({ data, context }) => {
    await (await recurring()).saveRecurringInvoice(context.user, data);
    return { ok: true };
  });

export const deleteRecurringInvoice = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    await (await recurring()).removeRecurringInvoice(data.id);
    return { ok: true };
  });
