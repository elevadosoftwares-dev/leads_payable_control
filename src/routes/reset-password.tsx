import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordForm } from "@/components/password-recovery";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [
    { title: "Reset password — Payable Control" },
    { name: "description", content: "Choose a new password for your Payable Control account." },
    { property: "og:title", content: "Reset password — Payable Control" },
    { property: "og:description", content: "Choose a new password for your Payable Control account." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "robots", content: "noindex" },
  ] }),
  component: ResetPasswordForm,
});