import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/lib/auth-middleware";

export const extractInvoicePdf = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: FormData) => {
    if (!(input instanceof FormData)) throw new Error("Select a PDF invoice");
    return input;
  })
  .handler(async ({ data }) => {
    const { extractPdf } = await import("./invoice-ai.server");
    return extractPdf(data);
  });
