import { createFileRoute, redirect } from "@tanstack/react-router";
import { sessionQuery } from "@/lib/session";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Payable Control — Invoices, approvals & payments" },
      {
        name: "description",
        content: "Track invoices, approvals, and payment status in one place.",
      },
      { property: "og:title", content: "Payable Control" },
      {
        property: "og:description",
        content: "Track invoices, approvals, and payment status in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  ssr: false,
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.fetchQuery(sessionQuery);
    throw redirect({ to: user ? "/dashboard" : "/auth", replace: true });
  },
  component: () => (
    <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">
      Loading…
    </div>
  ),
});
