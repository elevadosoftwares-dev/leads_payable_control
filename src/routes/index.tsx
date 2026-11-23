import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "Payable Control — Invoices, approvals & payments" },
    { name: "description", content: "Track invoices, approvals, and payment status in one place." },
    { property: "og:title", content: "Payable Control" },
    { property: "og:description", content: "Track invoices, approvals, and payment status in one place." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Index,
});
function Index() {
  const nav = useNavigate();
  useEffect(() => { supabase.auth.getUser().then(({ data }) => nav({ to: data.user ? "/dashboard" : "/auth", replace: true })); }, []);
  return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading…</div>;
}
