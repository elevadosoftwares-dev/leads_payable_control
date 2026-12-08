import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FileText } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { needsSetup, createFirstAdmin, signIn, getSession } from "@/lib/auth.functions";
import { sessionQueryKey } from "@/lib/session";
import { ForgotPasswordForm } from "@/components/password-recovery";

export const Route = createFileRoute("/auth")({
  head: () => ({ meta: [
    { title: "Sign in — Payable Control" }, { name: "description", content: "Sign in to your payables workspace." },
    { property: "og:title", content: "Sign in — Payable Control" }, { property: "og:description", content: "Sign in to your payables workspace." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: AuthPage,
});

function AuthPage() {
  const nav = useNavigate();
  const checkSetup = useServerFn(needsSetup);
  const setupAdmin = useServerFn(createFirstAdmin);
  const login = useServerFn(signIn);
  const qc = useQueryClient();
  const [setup, setSetup] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [name, setName] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    getSession().then((user) => user && nav({ to: "/dashboard", replace: true })).catch(() => {});
    checkSetup().then((r) => setSetup(r.needsSetup)).catch(() => {});
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      if (setup) await setupAdmin({ data: { email, password, fullName: name } });
      await login({ data: { email, password } });
      qc.removeQueries({ queryKey: sessionQueryKey });
      nav({ to: "/dashboard", replace: true });
    } catch (e: any) { setErr(e.message ?? "Something went wrong"); } finally { setBusy(false); }
  };
  const field = "w-full rounded-md border bg-background px-3 py-2 text-sm";
  if (forgot) return <ForgotPasswordForm initialEmail={email} onBack={() => setForgot(false)} />;
  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg border bg-card p-6">
        <div className="flex items-center gap-2 font-semibold"><span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground"><FileText size={16} /></span>Payable Control</div>
        <div><h1 className="text-xl font-semibold">{setup ? "Create the admin account" : "Sign in"}</h1>
          <p className="text-sm text-muted-foreground">{setup ? "First-time setup. This account can approve payments and manage users." : "Accounts are created by your admin."}</p></div>
        {setup && <label className="block text-sm">Full name<input className={field} value={name} onChange={(e) => setName(e.target.value)} required /></label>}
        <label className="block text-sm">Email<input type="email" className={field} value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="block text-sm">Password<input type="password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={setup ? 8 : undefined} /></label>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button disabled={busy} className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60">{busy ? "Please wait…" : setup ? "Create admin & sign in" : "Sign in"}</button>
        {!setup && <button type="button" onClick={() => setForgot(true)} className="w-full text-sm text-primary underline underline-offset-4">Forgot password?</button>}
      </form>
    </div>
  );
}
