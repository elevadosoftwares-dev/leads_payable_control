import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const extractInvoicePdf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: FormData) => {
    if (!(input instanceof FormData)) throw new Error("Select a PDF invoice");
    return input;
  })
  .handler(async ({ data }) => {
    const { extractPdf } = await import("./invoice-ai.server");
    return extractPdf(data);
  });