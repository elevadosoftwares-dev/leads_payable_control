import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { LayoutGrid, FileText, CheckCircle2, CreditCard, Plus, Pencil, Trash2, Check, X, Users, LogOut, Shield, Building2, BarChart3, Receipt, History, MessageCircle, KeyRound, Repeat2 } from "lucide-react";
import { type Invoice, type Approval, type Payment, total, money, fmtDate, balance, canEdit, canRecordPayment } from "@/lib/invoices";
import { Button } from "@/components/ui/button";
import { SuppliersView, InvoiceEditor, ApprovalHistory, PaymentEditor, ExpenseCharts, ReportsView, ExportButton, FinanceModal } from "@/components/finance";
import { InvoiceOwnersView } from "@/components/invoice-owners";
import { RecurringInvoicesView } from "@/components/recurring-invoices";
import { recordPayment, listInvoices, setInvoiceApproval, deleteInvoice } from "@/lib/finance.functions";
import { signOut as signOutFn } from "@/lib/auth.functions";
import { openInvoicePdf } from "@/lib/invoice-pdf";
import { FinanceAssistant, InvoiceReview, ReviewButton, PaymentSuggestions } from "@/components/finance-ai";
import { createAppUser, deleteAppUser, setAppUserRole, setAppUserPassword, listUsers, type AppUser } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [
    { title: "Dashboard — Payable Control" }, { name: "description", content: "Invoices, recurring services, approvals, payments and users." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
    { property: "og:title", content: "Dashboard — Payable Control" }, { property: "og:description", content: "Invoices, recurring services, approvals, payments and users." },
  ] }),
  component: App,
});

type View = "overview" | "invoices" | "recurring" | "approvals" | "payments" | "users" | "suppliers" | "expenses" | "gst" | "reports" | "owners" | "assistant";
const statusCls: Record<string, string> = {
  Pending: "bg-warning/15 text-warning", Approved: "bg-success/15 text-success", Rejected: "bg-destructive/15 text-destructive",
  Scheduled: "bg-muted text-muted-foreground", Processing: "bg-info/15 text-info", Paid: "bg-success/15 text-success", "On hold": "bg-warning/15 text-warning",
  Unpaid: "bg-warning/15 text-warning", "Partially paid": "bg-info/15 text-info", "Fully paid": "bg-success/15 text-success",
  Admin: "bg-primary/15 text-primary", User: "bg-muted text-muted-foreground",
};
const Badge = ({ s }: { s: string }) => <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${statusCls[s]}`}>{s}</span>;
const errMsg = (e: unknown) => (e as { message?: string })?.message ?? "Something went wrong";

function useMe() {
  const { user } = Route.useRouteContext();
  return { userId: user.userId, isAdmin: user.isAdmin, name: user.fullName || user.email, loaded: true };
}

function App() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [view, setView] = useState<View>("overview");
  const [editing, setEditing] = useState<Invoice | null | "new">(null);
  const fetchInvoices = useServerFn(listInvoices);
  const approve = useServerFn(setInvoiceApproval);
  const removeInvoice = useServerFn(deleteInvoice);
  const logout = useServerFn(signOutFn);
  const { data: list = [], error: invoiceError, isLoading } = useQuery({ queryKey: ["invoices"], queryFn: () => fetchInvoices() as Promise<Invoice[]> });
  const refresh = () => qc.invalidateQueries({ queryKey: ["invoices"] });
  const update = useMutation({
    mutationFn: async ({ id, p }: { id: string; p: Pick<Invoice, "approval"> & { rejection_reason?: string } }) => { await approve({ data: { id, approval: p.approval, reason: p.rejection_reason ?? null } }); },
    onSuccess: refresh, onError: (e) => toast.error(errMsg(e)),
  });
  const remove = async (id: string) => {
    if (!confirm("Delete this invoice?")) return;
    try { await removeInvoice({ data: { id } }); toast.success("Invoice deleted"); refresh(); } catch (e) { toast.error(errMsg(e)); }
  };
  const signOut = async () => { await qc.cancelQueries(); try { await logout(); } finally { qc.clear(); navigate({ to: "/auth", replace: true }); } };
  const pending = list.filter((i) => i.approval === "Pending").length;

  const nav: [View, string, typeof FileText][] = [["overview", "Overview", LayoutGrid], ["invoices", "Invoices", FileText], ["recurring", "Recurring invoices", Repeat2], ["approvals", "Approvals", CheckCircle2], ["payments", "Payments", CreditCard], ["suppliers", "Suppliers", Building2], ["gst", "GST Management", Receipt], ["expenses", "Expense Tracking", BarChart3], ["reports", "Reports", FileText], ["assistant", "Assistant", MessageCircle], ...(me.isAdmin ? [["owners", "Invoice owners", Users] as [View, string, typeof FileText], ["users", "Users", Users] as [View, string, typeof FileText]] : [])];
  const titles: Record<View, string> = { overview: "Overview", invoices: "Invoices", recurring: "Monthly Recurring Invoices List", approvals: "Approvals", payments: "Payments", users: "Users", suppliers: "Supplier management", gst: "GST Management", expenses: "Expense Tracking", reports: "Reports", owners: "Invoice owners", assistant: "Finance assistant" };
  const rowActions = (i: Invoice) => canEdit(i, me.userId, me.isAdmin) ? <><IconBtn label="Edit" onClick={() => setEditing(i)}><Pencil size={15} /></IconBtn><IconBtn label="Delete" onClick={() => remove(i.id)}><Trash2 size={15} /></IconBtn></> : <span className="text-xs text-muted-foreground">Locked</span>;
  const initials = me.name.split(/[\s@]/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("");

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className="hidden w-60 shrink-0 flex-col border-r bg-sidebar p-4 md:flex">
        <div className="mb-6 flex items-center gap-2 font-semibold"><span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground"><FileText size={16} /></span>Payable Control</div>
        <div className="mb-2 px-2 text-xs uppercase tracking-wider text-muted-foreground">Workspace</div>
        <nav className="flex flex-col gap-1">
          {nav.map(([k, l, I]) => (
            <Button variant="ghost" key={k} onClick={() => setView(k)} className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm ${view === k ? "bg-sidebar-accent font-medium" : "text-muted-foreground hover:bg-sidebar-accent"}`}>
              <I size={16} />{l}{k === "approvals" && pending > 0 && <span className="ml-auto rounded-full bg-warning/15 px-2 text-xs text-warning">{pending}</span>}
            </Button>
          ))}
        </nav>
        <div className="mt-auto space-y-3">
          <div className="flex items-center gap-2 text-sm"><span className="grid h-8 w-8 place-items-center rounded-full bg-accent text-xs font-semibold">{initials}</span>
            <div className="min-w-0"><div className="truncate">{me.name}</div><div className="text-xs text-muted-foreground">{me.isAdmin ? "Admin" : "User"}</div></div></div>
          <Button variant="ghost" onClick={signOut} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-sidebar-accent"><LogOut size={16} />Sign out</Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b px-6 py-3 text-sm">
          <div className="text-muted-foreground">Finance / <span className="text-foreground">{titles[view]}</span></div>
          <div className="flex items-center gap-3 text-muted-foreground">{me.isAdmin && <Badge s="Admin" />}<Button variant="ghost" onClick={signOut} className="md:hidden" aria-label="Sign out"><LogOut size={16} /></Button></div>
        </header>
        <div className="flex gap-1 overflow-x-auto border-b p-2 md:hidden">
          {nav.map(([k, l]) => <Button variant="ghost" key={k} onClick={() => setView(k)} className={`rounded-md px-3 py-1.5 text-sm ${view === k ? "bg-accent font-medium" : ""}`}>{l}</Button>)}
        </div>
        <div className="mx-auto max-w-7xl p-4 sm:p-6">
          {invoiceError && <p role="alert" className="mb-4 text-destructive">{invoiceError.message}</p>}
          {isLoading && <p className="mb-4 text-muted-foreground">Loading invoices…</p>}
          {view === "suppliers" && <SuppliersView/>}
          {view === "gst" && <ReportsView list={list} gstOnly/>}
          {view === "expenses" && <ExpenseCharts list={list}/>}
          {view === "reports" && <ReportsView list={list}/>}
          {view === "overview" && <Overview list={list} onAdd={() => setEditing("new")} onAll={() => setView("invoices")} actions={rowActions} />}
          {view === "invoices" && <Invoices list={list} onAdd={() => setEditing("new")} actions={rowActions} />}
          {view === "recurring" && <RecurringInvoicesView/>}
          {view === "approvals" && <Approvals list={list} isAdmin={me.isAdmin} update={(id, p) => update.mutate({ id, p })} />}
          {view === "payments" && <Payments list={list} />}
          {view === "assistant" && <FinanceAssistant/>}
          {view === "owners" && me.isAdmin && <InvoiceOwnersView/>}
          {view === "users" && me.isAdmin && <UsersView meId={me.userId} />}
        </div>
      </main>
      {editing && <InvoiceEditor list={list} inv={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
    </div>
  );
}

function Heading({ eyebrow, title, sub, action }: { eyebrow: string; title: string; sub: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><div className="text-xs font-medium uppercase tracking-wider text-primary">{eyebrow}</div><h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1><p className="text-muted-foreground">{sub}</p></div>
      {action}
    </div>
  );
}
const PrimaryBtn = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <Button variant="ghost" onClick={onClick} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">{children}</Button>;
const AddBtn = ({ onClick }: { onClick: () => void }) => <PrimaryBtn onClick={onClick}><Plus size={16} />Add invoice</PrimaryBtn>;
const Card = ({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) => (
  <div className="rounded-lg border bg-card"><div className="flex flex-wrap items-center justify-between gap-2 border-b p-4"><div><div className="font-medium">{title}</div>{sub && <div className="text-sm text-muted-foreground">{sub}</div>}</div>{right}</div>{children}</div>
);
function Tabs<T extends string>({ value, opts, onChange }: { value: T; opts: [T, string][]; onChange: (v: T) => void }) {
  return <div className="flex flex-wrap gap-1 rounded-md bg-muted p-1">{opts.map(([v, l]) => <Button variant="ghost" key={v} onClick={() => onChange(v)} className={`rounded px-3 py-1 text-sm ${value === v ? "bg-card font-medium shadow-sm" : "text-muted-foreground"}`}>{l}</Button>)}</div>;
}
const Empty = () => <div className="p-10 text-center"><div className="font-medium">Nothing here yet</div><div className="text-sm text-muted-foreground">No matching invoices.</div></div>;
const AdminOnly = () => <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Shield size={12} />Admin only</span>;

function Table({ rows, showPayment, actions }: { rows: Invoice[]; showPayment?: boolean; actions: (i: Invoice) => ReactNode }) {
  if (!rows.length) return <Empty />;
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead className="text-left text-xs uppercase text-muted-foreground"><tr>{["S.No.", "Invoice Date", "Invoice No.", "Supplier name", "Description", "Amount", "GST %", "GST Amount", "Total Amount", "Invoice owner in Leads", "Entered in QB", "Approval", ...(showPayment ? ["Payment", "Paid Amount", "Balance Amount", "Paid date"] : []), "Actions"].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
      <tbody>{rows.map((i, n) => (
        <tr key={i.id} className="border-t">
          <td className="px-4 py-3">{n+1}</td><td className="whitespace-nowrap px-4 py-3">{fmtDate(i.invoice_date)}</td>
          <td className="px-4 py-3 font-medium">{i.number}</td><td className="px-4 py-3">{i.supplier}</td>
          <td className="min-w-40 px-4 py-3">{i.description||"—"}</td><td className="whitespace-nowrap px-4 py-3">{money(i.amount)}</td>
          <td className="px-4 py-3">{i.gst_percent??0}%</td><td className="whitespace-nowrap px-4 py-3">{money(i.gst)}</td>
          <td className="whitespace-nowrap px-4 py-3 font-medium">{money(total(i))}</td><td className="px-4 py-3">{i.owner||"—"}</td><td className="px-4 py-3">{i.entered_qb?"Yes":"No"}</td>
          <td className="px-4 py-3"><Badge s={i.approval} /></td>
          {showPayment && <><td className="px-4 py-3"><Badge s={i.payment} /></td><td className="whitespace-nowrap px-4 py-3">{money(i.amount_paid??0)}</td><td className="whitespace-nowrap px-4 py-3">{money(balance(i))}</td><td className="whitespace-nowrap px-4 py-3">{i.paid_date?fmtDate(i.paid_date):"—"}</td></>}
          <td className="px-4 py-3"><div className="flex items-center gap-1">{i.pdf_path&&<IconBtn label="View invoice PDF" onClick={()=>openInvoicePdf(i.pdf_path??"").catch(e=>toast.error(errMsg(e)))}><FileText size={15}/></IconBtn>}{actions(i)}</div></td>
        </tr>))}</tbody>
    </table></div>
  );
}
const IconBtn = ({ onClick, label, children }: { onClick: () => void; label: string; children: ReactNode }) => <Button variant="ghost" aria-label={label} title={label} onClick={onClick} className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">{children}</Button>;

function Overview({ list, onAdd, onAll, actions }: { list: Invoice[]; onAdd: () => void; onAll: () => void; actions: (i: Invoice) => ReactNode }) {
  const statColors = ["border-info/25 bg-info/10 text-info", "border-warning/25 bg-warning/10 text-warning", "border-primary/25 bg-primary/10 text-primary", "border-success/25 bg-success/10 text-success"];
  const stats = [["Total invoices", list.length, "In this workspace"], ["Awaiting approval", list.filter((i) => i.approval === "Pending").length, "Needs admin action"],
    ["Payment due", list.filter((i) => i.approval === "Approved" && balance(i) > 0).length, "Approved, not yet paid"], ["Paid", list.filter((i) => i.approval === "Approved" && i.payment === "Fully paid").length, "Payment marked complete"]] as const;
  const h = new Date().getHours();
  return <>
    <Heading eyebrow="Payables workspace" title={h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"} sub="Track invoices, approvals, and payment status in one place." action={<AddBtn onClick={onAdd} />} />
    <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">{stats.map(([l, v, n], index) => <div key={l} className={`rounded-lg border p-4 ${statColors[index]}`}><div className="text-sm font-medium text-foreground">{l}</div><div className="mt-2 text-2xl font-semibold sm:text-3xl">{v}</div><div className="text-xs text-muted-foreground">{n}</div></div>)}</div>
    <Card title="Recent invoices" sub="Latest invoices in your payable list" right={<Button variant="ghost" onClick={onAll} className="text-sm font-medium text-primary">View all</Button>}>
      <Table rows={list.slice(0, 5)} actions={actions} />
    </Card>
  </>;
}
function Invoices({ list, onAdd, actions }: { list: Invoice[]; onAdd: () => void; actions: (i: Invoice) => ReactNode }) {
  const [f, setF] = useState<"all" | Approval>("all");
  const rows = list.filter((i) => f === "all" || i.approval === f);
  return <>
    <Heading eyebrow="Records" title="Invoices" sub="Add, edit, and manage payable records. You can change your own invoices until they're reviewed." action={<div className="flex flex-wrap gap-2"><ExportButton rows={rows}/><AddBtn onClick={onAdd}/></div>} />
    <Card title="All invoices" sub={`${rows.length} records`} right={<Tabs value={f} onChange={setF} opts={[["all", "All records"], ["Pending", "Pending approval"], ["Approved", "Approved"], ["Rejected", "Rejected"]]} />}>
      <Table rows={rows} actions={actions} />
    </Card>
  </>;
}
function Approvals({ list, isAdmin, update }: { list: Invoice[]; isAdmin: boolean; update: (id: string, p: Pick<Invoice, "approval"> & { rejection_reason?: string }) => void }) {
  const [f, setF] = useState<Approval>("Pending");
  const [history,setHistory]=useState<Invoice|null>(null);const [reviewing,setReviewing]=useState<Invoice|null>(null);const [paying,setPaying]=useState<Invoice|null>(null);const pay=useServerFn(recordPayment);const qc=useQueryClient();
  const [sort,setSort]=useState("date-desc");
  const [rejecting,setRejecting]=useState<Invoice|null>(null);const [reason,setReason]=useState("");
  const [k,dir]=sort.split("-");const val=(i:Invoice):string|number=>k==="date"?i.invoice_date:k==="number"?i.number.toLowerCase():k==="supplier"?i.supplier.toLowerCase():total(i);
  const rows = list.filter((i) => i.approval === f).sort((a,b)=>{const x=val(a),y=val(b);return (x<y?-1:x>y?1:0)*(dir==="asc"?1:-1);});
  const n = list.filter((i) => i.approval === "Pending").length;
  return <>
    <Heading eyebrow="Review queue" title="Approvals" sub={isAdmin ? "Review invoices before they move to payment." : "Only admins can approve or reject invoices."} />
    <Card title={f === "Pending" ? "Awaiting review" : f} sub="Confirm invoice details before approval." right={<div className="flex flex-wrap items-center gap-2"><select aria-label="Sort approvals" className="rounded-md border bg-background p-2 text-sm" value={sort} onChange={e=>setSort(e.target.value)}><option value="date-desc">Date: newest first</option><option value="date-asc">Date: oldest first</option><option value="number-asc">Invoice No. A–Z</option><option value="number-desc">Invoice No. Z–A</option><option value="supplier-asc">Supplier A–Z</option><option value="supplier-desc">Supplier Z–A</option><option value="amount-desc">Total: high to low</option><option value="amount-asc">Total: low to high</option></select><Tabs value={f} onChange={setF} opts={[["Pending", `Awaiting review (${n})`], ["Approved", "Approved"], ["Rejected", "Rejected"]]} /></div>}>
      <Table rows={rows} showPayment actions={(i) => <>{canRecordPayment(i)&&<Button size="sm" variant="outline" onClick={()=>setPaying(i)}><CreditCard size={13}/>Paid</Button>}{i.approval==="Pending"&&<ReviewButton onClick={()=>setReviewing(i)}/>}<IconBtn label="Approval history" onClick={()=>setHistory(i)}><History size={15}/></IconBtn>{!isAdmin ? <AdminOnly /> : <>
        {i.approval !== "Approved" && <Button variant="ghost" onClick={() => update(i.id, { approval: "Approved" })} className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"><Check size={13} />Approve</Button>}
        {i.approval !== "Rejected" && <Button variant="ghost" onClick={() => {setReason("");setRejecting(i);}} className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"><X size={13} />Reject</Button>}
      </>}</>} />
      {rejecting&&<FinanceModal title={`Reject invoice · ${rejecting.number}`} onClose={()=>setRejecting(null)} onSubmit={()=>{if(!reason.trim()){toast.error("Please enter a reason");return;}update(rejecting.id,{approval:"Rejected",rejection_reason:reason.trim()});setRejecting(null);}}><label className="block text-sm">Reason for rejection<textarea required maxLength={1000} autoFocus className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm" value={reason} onChange={e=>setReason(e.target.value)}/></label></FinanceModal>}
      {paying&&<PaymentEditor invoice={paying} onClose={()=>setPaying(null)} onSave={async(amount,date)=>{await pay({data:{id:paying.id,amount_paid:amount,paid_date:date}});await qc.invalidateQueries({queryKey:["invoices"]});toast.success("Payment updated");}}/>}
      {reviewing&&<InvoiceReview invoice={reviewing} onClose={()=>setReviewing(null)}/>}
      {history&&<ApprovalHistory invoice={history} onClose={()=>setHistory(null)}/> }
    </Card>
  </>;
}
function Payments({ list }: { list: Invoice[] }) {
  const qc = useQueryClient();
  const pay=useServerFn(recordPayment);
  const [st,setSt]=useState<"all" | Payment>("all");
  const [editing,setEditing]=useState<Invoice|null>(null);
  const rows=list.filter(i=>i.approval==="Approved" && (st==="all" || i.payment===st));
  return <><Heading eyebrow="Disbursement" title="Payment Management" sub="" action={<ExportButton rows={rows} name="payables"/>}/>
    <PaymentSuggestions/>
    <Card title="Approved invoices" right={<Tabs value={st} onChange={setSt} opts={[["all","All"],["Unpaid","Unpaid"],["Partially paid","Partially paid"],["Fully paid","Fully paid"]]}/>}>
      <Table rows={rows} showPayment actions={i=><Button size="sm" variant="outline" onClick={()=>setEditing(i)}><CreditCard size={13}/>{i.payment==="Fully paid"?"Edit payment":"Paid"}</Button>}/>
    </Card>
    {editing&&<PaymentEditor invoice={editing} onClose={()=>setEditing(null)} onSave={async(amount,date)=>{await pay({data:{id:editing.id,amount_paid:amount,paid_date:date}});await qc.invalidateQueries({queryKey:["invoices"]});toast.success("Payment updated");}}/>}
  </>;
}

function UsersView({ meId }: { meId: string }) {
  const qc = useQueryClient();
  const create = useServerFn(createAppUser); const del = useServerFn(deleteAppUser); const setRole = useServerFn(setAppUserRole); const setPwd = useServerFn(setAppUserPassword);
  const fetchUsers = useServerFn(listUsers);
  const [open, setOpen] = useState(false);
  const [pwdFor, setPwdFor] = useState<AppUser | null>(null);
  const { data: users = [] } = useQuery({ queryKey: ["users"], queryFn: (): Promise<AppUser[]> => fetchUsers() });
  const reload = () => qc.invalidateQueries({ queryKey: ["users"] });
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast.success(ok); reload(); } catch (e) { toast.error(errMsg(e)); } };
  return <>
    <Heading eyebrow="Admin" title="Users" sub="Add or remove people who can use this workspace." action={<PrimaryBtn onClick={() => setOpen(true)}><Plus size={16} />Add user</PrimaryBtn>} />
    <Card title="Team members" sub={`${users.length} users`}>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-muted-foreground"><tr>{["Name", "Email", "Role", "Added", "Actions"].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody>{users.map((u) => (
          <tr key={u.id} className="border-t">
            <td className="px-4 py-3 font-medium">{u.full_name || "—"}{u.id === meId && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}</td>
            <td className="px-4 py-3">{u.email}</td>
            <td className="px-4 py-3"><Badge s={u.isAdmin ? "Admin" : "User"} /></td>
            <td className="px-4 py-3">{new Date(u.created_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</td>
            <td className="px-4 py-3">{u.id !== meId && <div className="flex items-center gap-1">
              <Button variant="ghost" onClick={() => run(() => setRole({ data: { userId: u.id, admin: !u.isAdmin } }), "Role updated")} className="rounded-md border px-2.5 py-1 text-xs">{u.isAdmin ? "Make user" : "Make admin"}</Button>
              <IconBtn label="Set password" onClick={() => setPwdFor(u)}><KeyRound size={15} /></IconBtn>
              <IconBtn label="Delete user" onClick={() => confirm(`Delete ${u.email}?`) && run(() => del({ data: { userId: u.id } }), "User deleted")}><Trash2 size={15} /></IconBtn>
            </div>}</td>
          </tr>))}</tbody>
      </table></div>
    </Card>
    {open && <UserForm onClose={() => setOpen(false)} onSubmit={async (d) => { try { await create({ data: d }); toast.success("User added"); setOpen(false); reload(); } catch (e) { toast.error(errMsg(e)); } }} />}
    {pwdFor && <PasswordForm user={pwdFor} onClose={() => setPwdFor(null)} onSubmit={async (password) => { try { await setPwd({ data: { userId: pwdFor.id, password } }); toast.success("Password updated; the user has been signed out"); setPwdFor(null); } catch (e) { toast.error(errMsg(e)); } }} />}
  </>;
}
const field = "w-full rounded-md border bg-background px-3 py-2 text-sm";
function Modal({ title, onClose, onSubmit, children }: { title: string; onClose: () => void; onSubmit: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/40 p-4" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-lg bg-card p-6 shadow-xl">
        <h2 className="text-lg font-semibold">{title}</h2>{children}
        <div className="flex justify-end gap-2 pt-2"><Button variant="ghost" type="button" onClick={onClose} className="rounded-md border px-4 py-2 text-sm">Cancel</Button><Button variant="ghost" className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Save</Button></div>
      </form>
    </div>
  );
}
function UserForm({ onClose, onSubmit }: { onClose: () => void; onSubmit: (d: { email: string; password: string; fullName: string; role: "admin" | "user" }) => void }) {
  const [d, setD] = useState({ email: "", password: "", fullName: "", role: "user" as "admin" | "user" });
  return <Modal title="Add user" onClose={onClose} onSubmit={() => onSubmit(d)}>
    <label className="block text-sm">Full name<input required className={field} value={d.fullName} onChange={(e) => setD({ ...d, fullName: e.target.value })} /></label>
    <label className="block text-sm">Email<input type="email" required className={field} value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></label>
    <label className="block text-sm">Temporary password<input type="text" required minLength={8} className={field} value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} /></label>
    <label className="block text-sm">Role<select className={field} value={d.role} onChange={(e) => setD({ ...d, role: e.target.value as "admin" | "user" })}><option value="user">User — can add records</option><option value="admin">Admin — approves payments, manages users</option></select></label>
  </Modal>;
}
function PasswordForm({ user, onClose, onSubmit }: { user: AppUser; onClose: () => void; onSubmit: (password: string) => void }) {
  const [password, setPassword] = useState("");
  return <Modal title={`Set password · ${user.email}`} onClose={onClose} onSubmit={() => onSubmit(password)}>
    <p className="text-sm text-muted-foreground">Give the user this new password. They will be signed out on all devices.</p>
    <label className="block text-sm">New password<input type="text" required minLength={8} autoComplete="new-password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
  </Modal>;
}
