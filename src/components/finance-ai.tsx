import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { Lightbulb, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { PromptInput, PromptInputTextarea, PromptInputFooter, PromptInputSubmit } from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { type Invoice, money, fmtDate } from "@/lib/invoices";
import { type ChatLine, type Flag } from "@/lib/finance-ai";
import { reviewInvoiceAi, recommendPaymentsAi, summariseSpendingAi } from "@/lib/finance-ai.functions";

const errText = (e: unknown) => e instanceof Error ? e.message : "Something went wrong. Please try again.";
const sevCls: Record<Flag["severity"], string> = { high: "bg-destructive/15 text-destructive", medium: "bg-warning/15 text-warning", low: "bg-muted text-muted-foreground" };
const sevLabel: Record<Flag["severity"], string> = { high: "Important", medium: "Check", low: "Note" };

/** The assistant's own mark: a ledger page with a tick. */
export function LedgerMark({ size = 32 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0"><rect width="32" height="32" rx="8" fill="var(--primary)"/><path d="M10 9h12M10 14h7M10 19h4" stroke="var(--primary-foreground)" strokeWidth="2" strokeLinecap="round"/><path d="M17 20.5l2.5 2.5 4.5-5" stroke="var(--primary-foreground)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none"/></svg>;
}

type ChatMessage = { id: string; role: "user" | "assistant"; parts: { type: "text"; text: string }[] };
const textOf = (m: ChatMessage) => m.parts.map(p => p.text).join("");
const IDEAS = ["How much do we still owe, and to whom?", "Which invoices are overdue?", "What is the GST total for this quarter?", "Who are our top five suppliers this year?"];

export function FinanceAssistant() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<"ready" | "submitted" | "streaming" | "error">("ready");
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const busy = status === "submitted" || status === "streaming";
  useEffect(() => { if (!busy) box.current?.focus(); }, [busy, messages.length]);
  useEffect(() => () => abort.current?.abort(), []);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const next: ChatMessage[] = [...messages, { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: question }] }];
    const replyId = crypto.randomUUID();
    setMessages(next); setStatus("submitted"); setError("");
    const controller = new AbortController(); abort.current = controller;
    const append = (delta: string) => setMessages(current => current.some(m => m.id === replyId)
      ? current.map(m => m.id === replyId ? { ...m, parts: [{ type: "text", text: textOf(m) + delta }] } : m)
      : [...current, { id: replyId, role: "assistant", parts: [{ type: "text", text: delta }] }]);
    try {
      // The session cookie authenticates the request; no token is handled in the browser.
      const response = await fetch("/api/finance-assistant", { method: "POST", credentials: "same-origin", signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next.slice(-30).map(m => ({ role: m.role, content: textOf(m).slice(0, 4000) })) }) });
      if (!response.ok || !response.body) { const body = await response.json().catch(() => null) as { message?: string } | null; throw new Error(body?.message ?? "The assistant is unavailable right now."); }
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n"); buffer = lines.pop() ?? "";
        for (const raw of lines) {
          if (!raw) continue;
          const line = JSON.parse(raw) as ChatLine;
          if (line.type === "delta") { setStatus("streaming"); append(line.text); }
          else if (line.type === "error") throw new Error(line.message);
        }
      }
      setStatus("ready");
    } catch (e) {
      if (controller.signal.aborted) setStatus("ready");
      else { setError(errText(e)); setStatus("error"); }
    }
  };

  return <>
    <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
      <div className="flex min-w-0 items-center gap-3"><LedgerMark size={36}/><div className="min-w-0"><h1 className="text-2xl font-semibold">Finance assistant</h1><p className="text-sm text-muted-foreground">Ask about invoices, suppliers, balances and GST. It only answers — it never approves or pays.</p></div></div>
      <Button variant="outline" disabled={!messages.length} onClick={() => { abort.current?.abort(); setMessages([]); setError(""); setStatus("ready"); }}><RotateCcw/>Start over</Button>
    </div>
    <div className="flex h-[calc(100dvh-13rem)] min-h-96 flex-col rounded-lg border bg-card">
      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {!messages.length && <ConversationEmptyState>
            <LedgerMark size={44}/>
            <div className="space-y-1"><h2 className="font-medium">What would you like to know?</h2><p className="text-sm text-muted-foreground">Answers come from your saved invoices and suppliers.</p></div>
            <div className="flex max-w-xl flex-wrap justify-center gap-2">{IDEAS.map(q => <Button key={q} variant="outline" size="sm" className="h-auto whitespace-normal py-1.5 text-left" onClick={() => send(q)}>{q}</Button>)}</div>
          </ConversationEmptyState>}
          {messages.map(m => <Message key={m.id} from={m.role}><MessageContent>{m.parts.map((p, n) => m.role === "assistant" ? <MessageResponse key={n}>{p.text}</MessageResponse> : <p key={n} className="whitespace-pre-wrap break-words">{p.text}</p>)}</MessageContent></Message>)}
          {status === "submitted" && <Message from="assistant"><MessageContent><Shimmer>Looking through your invoices…</Shimmer></MessageContent></Message>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </ConversationContent>
        <ConversationScrollButton/>
      </Conversation>
      <div className="border-t p-3">
        <PromptInput onSubmit={message => { void send(message.text); }}>
          <PromptInputTextarea ref={box} autoFocus aria-label="Ask the finance assistant" placeholder="Ask about invoices, suppliers, balances or GST…" maxLength={4000}/>
          <PromptInputFooter className="justify-end"><PromptInputSubmit status={status} onStop={() => abort.current?.abort()} aria-label={busy ? "Stop" : "Send"}/></PromptInputFooter>
        </PromptInput>
      </div>
    </div>
  </>;
}

function Flags({ flags }: { flags: Flag[] }) {
  return <ul className="space-y-2">{flags.map((f, n) => <li key={n} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 text-sm"><span className={`h-fit rounded-full px-2 py-0.5 text-xs font-medium ${sevCls[f.severity]}`}>{sevLabel[f.severity]}</span><div className="min-w-0"><p className="font-medium">{f.title}</p><p className="break-words text-muted-foreground">{f.detail}</p></div></li>)}</ul>;
}

export function InvoiceReview({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const review = useServerFn(reviewInvoiceAi);
  const { mutate, data, error, isPending } = useMutation({ mutationFn: () => review({ data: { id: invoice.id } }) });
  useEffect(() => { mutate(); }, [mutate]);
  return <Dialog open onOpenChange={v => !v && onClose()}><DialogContent aria-describedby={undefined} className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto">
    <DialogTitle>AI review · {invoice.number}</DialogTitle>
    {isPending && <Shimmer>Checking this invoice…</Shimmer>}
    {error && <p role="alert" className="text-sm text-destructive">{errText(error)}</p>}
    {data && <div className="space-y-4">
      <section><h3 className="mb-2 text-sm font-semibold">Checks</h3>{data.flags.length ? <Flags flags={data.flags}/> : <p className="text-sm text-muted-foreground">No missing details, duplicates or unusual amounts found.</p>}</section>
      <section><h3 className="mb-2 text-sm font-semibold">AI comments</h3>{data.ai ? <><p className="mb-2 break-words text-sm">{data.ai.summary}</p><Flags flags={data.ai.points}/></> : <p role="alert" className="text-sm text-destructive">{data.error}</p>}</section>
      <p className="border-t pt-3 text-xs text-muted-foreground">For your review only. Approving or rejecting is still done by an admin.</p>
    </div>}
  </DialogContent></Dialog>;
}
export const ReviewButton = ({ onClick }: { onClick: () => void }) => <Button size="sm" variant="outline" onClick={onClick}><ShieldCheck size={13}/>AI review</Button>;

export function PaymentSuggestions() {
  const recommend = useServerFn(recommendPaymentsAi);
  const { mutate, data, error, isPending } = useMutation({ mutationFn: () => recommend() });
  return <section className="mb-6 rounded-lg border bg-card p-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><div className="min-w-0"><h2 className="font-semibold">What to pay first</h2><p className="text-sm text-muted-foreground">AI suggestions for approved invoices. Nothing is paid automatically.</p></div><Button variant="outline" disabled={isPending} onClick={() => mutate()}><Lightbulb/>{isPending ? "Thinking…" : data ? "Refresh" : "Suggest"}</Button></div>
    {isPending && <div className="mt-3"><Shimmer>Weighing due dates and balances…</Shimmer></div>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{errText(error)}</p>}
    {data && !isPending && <div className="mt-3 space-y-3">
      {data.error && <p role="alert" className="text-sm text-destructive">{data.error} Showing invoices by due date instead.</p>}
      {data.summary && <p className="break-words text-sm">{data.summary}</p>}
      {!!data.queue.length && <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["#", "Invoice No.", "Supplier", "Due", "Balance", "Why"].map(h => <th key={h} className="whitespace-nowrap p-2 text-xs font-medium text-muted-foreground">{h}</th>)}</tr></thead><tbody>{data.queue.map((q, n) => <tr key={q.id} className="border-t align-top"><td className="p-2">{n + 1}</td><td className="whitespace-nowrap p-2 font-medium">{q.number}</td><td className="p-2">{q.supplier}</td><td className={`whitespace-nowrap p-2 ${q.daysOverdue > 0 ? "text-destructive" : ""}`}>{fmtDate(q.due)}</td><td className="whitespace-nowrap p-2 tabular-nums">{money(q.balance)}</td><td className="min-w-48 p-2 text-muted-foreground">{q.reason}</td></tr>)}</tbody></table></div>}
    </div>}
  </section>;
}

export function SpendingSummary() {
  const summarise = useServerFn(summariseSpendingAi);
  const [by, setBy] = useState<"monthly" | "quarterly" | "yearly">("monthly");
  const { mutate, data, error, isPending, reset } = useMutation({ mutationFn: (period: typeof by) => summarise({ data: { by: period } }) });
  return <section className="mb-6 rounded-lg border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h2 className="font-semibold">Spending trends explained</h2><p className="text-sm text-muted-foreground">A plain-English AI summary of your spending.</p></div>
      <div className="flex flex-wrap gap-2"><select aria-label="Summary period" className="rounded-md border bg-background p-2 text-sm" value={by} onChange={e => { setBy(e.target.value as typeof by); reset(); }}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select><Button variant="outline" disabled={isPending} onClick={() => mutate(by)}><Lightbulb/>{isPending ? "Writing…" : "Explain"}</Button></div></div>
    {isPending && <div className="mt-3"><Shimmer>Reading your spending history…</Shimmer></div>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{errText(error)}</p>}
    {data && !isPending && (data.error ? <p role="alert" className="mt-3 text-sm text-destructive">{data.error}</p> : <div className="mt-3 text-sm"><MessageResponse>{data.text}</MessageResponse></div>)}
  </section>;
}
