import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { extractInvoicePdf } from "@/lib/invoice-ai.functions";
import { invoiceSuggestions, type InvoiceExtraction } from "@/lib/invoice-ai";

export function InvoiceAiAutofill({ file, suppliers, onApply, onBusy }: {
  file: File | null;
  suppliers: { id: string; name: string }[];
  onApply: (patch: ReturnType<typeof invoiceSuggestions>["patch"]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const extract = useServerFn(extractInvoicePdf);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InvoiceExtraction | null>(null);
  const [error, setError] = useState("");
  const suggestions = result ? invoiceSuggestions(result, suppliers) : null;
  return <div className="space-y-3">
    <Button type="button" variant="outline" disabled={!file || busy} onClick={async () => {
      if (!file) return;
      setBusy(true); onBusy(true); setError(""); setResult(null);
      try { const form = new FormData(); form.set("pdf", file); setResult(await extract({ data: form })); }
      catch (e) { setError(e instanceof Error ? e.message : "Unable to read this invoice."); }
      finally { setBusy(false); onBusy(false); }
    }}><Sparkles />{busy ? "Reading invoice…" : "Read PDF with AI"}</Button>
    {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    {result && suggestions && <div className="space-y-3 border-t pt-3">
      <h3 className="text-sm font-semibold">Review extracted details</h3>
      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        {[["Invoice No.", result.number], ["Invoice date", result.invoice_date], ["Supplier", result.supplier], ["Amount excluding GST", result.amount], ["GST %", result.gst_percent], ["Currency", result.currency], ["Description", result.description]].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words">{value ?? "Not found"}</dd></div>)}
      </dl>
      {suggestions.warnings.map((warning, index) => <p key={index} className="break-words text-sm text-warning">{warning}</p>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!Object.keys(suggestions.patch).length} onClick={() => { onApply(suggestions.patch); setResult(null); }}>Use reviewed details</Button>
        <Button type="button" variant="ghost" onClick={() => setResult(null)}>Discard</Button>
      </div>
    </div>}
  </div>;
}