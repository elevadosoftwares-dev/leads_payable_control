import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/lib/auth-middleware";

export const reviewInvoiceAi = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data }) => {
    const { reviewInvoice } = await import("./finance-ai.server");
    return reviewInvoice(data.id);
  });

export const recommendPaymentsAi = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async () => {
    const { recommendPayments } = await import("./finance-ai.server");
    return recommendPayments();
  });

export const summariseSpendingAi = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .validator((input) => z.object({ by: z.enum(["monthly", "quarterly", "yearly"]) }).parse(input))
  .handler(async ({ data }) => {
    const { summariseSpending } = await import("./finance-ai.server");
    return summariseSpending(data.by);
  });
