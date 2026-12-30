import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteRecurringInvoice, listRecurringInvoices, saveRecurringInvoice } from "@/lib/recurring-invoices.functions";
import { Button } from "@/components/ui/button";
import { FinanceModal } from "@/components/finance";

type RecurringInvoiceForm = { id?: string; service_provider: string; note: string };
const field = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Unable to save the recurring invoice");

export function RecurringInvoicesView() {
  const queryClient = useQueryClient();
  const fetchRows = useServerFn(listRecurringInvoices);
  const save = useServerFn(saveRecurringInvoice);
  const remove = useServerFn(deleteRecurringInvoice);
  const [editing, setEditing] = useState<RecurringInvoiceForm | null>(null);
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["monthly-recurring-invoices"],
    queryFn: () => fetchRows(),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["monthly-recurring-invoices"] });
  const saveMutation = useMutation({
    mutationFn: save,
    onSuccess: async () => {
      await refresh();
      setEditing(null);
      toast.success("Recurring invoice saved");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const deleteMutation = useMutation({
    mutationFn: remove,
    onSuccess: async () => {
      await refresh();
      toast.success("Recurring invoice deleted");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return <>
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="text-xs font-medium uppercase tracking-wider text-primary">Recurring payables</div>
        <h1 className="text-2xl font-semibold sm:text-3xl">Monthly Recurring Invoices List</h1>
        <p className="text-muted-foreground">Keep a shared list of service providers billed every month.</p>
      </div>
      <Button onClick={() => setEditing({ service_provider: "", note: "" })}><Plus />Add recurring invoice</Button>
    </div>
    {error && <p role="alert" className="mb-4 text-destructive">{error.message}</p>}
    <div className="rounded-lg border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-primary/10 text-xs uppercase text-primary">
            <tr><th className="w-12 px-2 py-3 font-medium sm:px-4">S.No.</th><th className="px-2 py-3 font-medium sm:px-4">Recurring Service Provider</th><th className="px-2 py-3 font-medium sm:px-4">Note</th><th className="w-24 px-2 py-3 text-right font-medium sm:px-4">Actions</th></tr>
          </thead>
          <tbody>
            {rows.map((row, index) => <tr key={row.id} className="border-t">
              <td className="px-2 py-3 text-muted-foreground sm:px-4">{index + 1}</td>
              <td className="break-words px-2 py-3 font-medium sm:px-4">{row.service_provider}</td>
              <td className="whitespace-pre-wrap break-words px-2 py-3 text-muted-foreground sm:px-4">{row.note || "—"}</td>
              <td className="whitespace-nowrap px-2 py-3 sm:px-4"><div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon" aria-label={`Edit ${row.service_provider}`} title="Edit" onClick={() => setEditing({ id: row.id, service_provider: row.service_provider, note: row.note })}><Pencil /></Button>
                <Button variant="ghost" size="icon" aria-label={`Delete ${row.service_provider}`} title="Delete" disabled={deleteMutation.isPending} onClick={() => { if (confirm(`Delete ${row.service_provider}?`)) deleteMutation.mutate({ data: { id: row.id } }); }}><Trash2 /></Button>
              </div></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="py-10 text-center text-muted-foreground">{isLoading ? "Loading recurring invoices…" : "No recurring invoices yet"}</p>}
    </div>
    {editing && <FinanceModal title={editing.id ? "Edit recurring invoice" : "Add recurring invoice"} busy={saveMutation.isPending} onClose={() => setEditing(null)} onSubmit={() => {
      const input = editing.id
        ? { id: editing.id, service_provider: editing.service_provider, note: editing.note }
        : { service_provider: editing.service_provider, note: editing.note };
      saveMutation.mutate({ data: input });
    }}>
      <label className="block text-sm">Recurring Service Provider<input required autoFocus maxLength={200} className={field} value={editing.service_provider} onChange={(event) => setEditing({ ...editing, service_provider: event.target.value })} /></label>
      <label className="block text-sm">Note<textarea maxLength={2000} rows={4} className={field} value={editing.note} onChange={(event) => setEditing({ ...editing, note: event.target.value })} placeholder="Add a note about this monthly service" /></label>
    </FinanceModal>}
  </>;
}
