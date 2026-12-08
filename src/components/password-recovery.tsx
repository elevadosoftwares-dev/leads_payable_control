import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { FileText } from "lucide-react";
import {
  getRecoveryOptions,
  requestPasswordReset,
  checkResetToken,
  resetPassword,
} from "@/lib/password-reset.functions";

const field = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";
const button = "w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60";
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function RecoveryCard({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-screen place-items-center bg-background p-4">
    <div className="w-full max-w-sm space-y-4 rounded-lg border bg-card p-6">
      <div className="flex items-center gap-2 font-semibold"><span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground"><FileText size={16} /></span>Payable Control</div>
      {children}
    </div>
  </div>;
}

export function ForgotPasswordForm({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [emailEnabled, setEmailEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    getRecoveryOptions().then(o => { if (active) setEmailEnabled(o.email); }).catch(() => { if (active) setEmailEnabled(false); });
    return () => { active = false; };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await requestPasswordReset({ data: { email: email.trim() } });
      setSent(true);
    } catch (e) { setError(errText(e, "Unable to send a reset link. Please try again later.")); }
    finally { setBusy(false); }
  }
  return <RecoveryCard>
    <h1 className="text-xl font-semibold">Forgot password?</h1>
    {emailEnabled === null && <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
    {emailEnabled === false && <p role="status" className="text-sm text-muted-foreground">Ask an administrator to set a new password for you. Admins can do this on the Users page.</p>}
    {emailEnabled && (sent ? <p role="status" className="text-sm text-muted-foreground">If an account exists for this email, a password reset link has been sent. Check your inbox and spam folder.</p> : <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">Enter your account email to receive a password reset link.</p>
      <label className="block text-sm">Email<input type="email" autoComplete="email" className={field} value={email} onChange={e => setEmail(e.target.value)} required /></label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <button className={button} disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
    </form>)}
    <button type="button" onClick={onBack} className="w-full text-sm text-primary underline underline-offset-4">Back to sign in</button>
  </RecoveryCard>;
}

/** Reads the one-time token from the link's #token=… fragment. */
function tokenFromUrl(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
}

export function ResetPasswordForm() {
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const t = tokenFromUrl();
    if (!t) { setState("invalid"); return; }
    setToken(t);
    // Keep the token out of the address bar and browser history once it has been read.
    window.history.replaceState(null, "", window.location.pathname);
    checkResetToken({ data: { token: t } })
      .then(r => { if (active) setState(r.valid ? "ready" : "invalid"); })
      .catch(() => { if (active) setState("invalid"); });
    return () => { active = false; };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (state !== "ready") return;
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== confirm) { setError("Passwords do not match."); return; }
    setBusy(true);
    try {
      await resetPassword({ data: { token, password } });
      setPassword(""); setConfirm("");
      setState("done");
    } catch (e) { setError(errText(e, "Unable to reset your password. Please request a new link and try again.")); }
    finally { setBusy(false); }
  }
  return <RecoveryCard>
    <h1 className="text-xl font-semibold">Reset password</h1>
    {state === "checking" && <p role="status" className="text-sm text-muted-foreground">Checking your reset link…</p>}
    {state === "invalid" && <p role="alert" className="text-sm text-destructive">This reset link is invalid or has expired. Return to sign in and request a new link.</p>}
    {state === "done" && <p role="status" className="text-sm text-muted-foreground">Your password has been reset. Sign in with your new password.</p>}
    {state === "ready" && <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">Choose a new password with at least 8 characters.</p>
      <label className="block text-sm">New password<input type="password" autoComplete="new-password" minLength={8} className={field} value={password} onChange={e => setPassword(e.target.value)} required /></label>
      <label className="block text-sm">Confirm new password<input type="password" autoComplete="new-password" minLength={8} className={field} value={confirm} onChange={e => setConfirm(e.target.value)} required /></label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <button disabled={busy} className={button}>{busy ? "Saving…" : "Reset password"}</button>
    </form>}
    {state !== "checking" && <Link to="/auth" className="block text-center text-sm text-primary underline underline-offset-4">Back to sign in</Link>}
  </RecoveryCard>;
}
