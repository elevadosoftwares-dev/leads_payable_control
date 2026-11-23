export type Approval = "Pending" | "Approved" | "Rejected";
export type Payment = "Unpaid" | "Partially paid" | "Fully paid";
export type Invoice = {
  id: string; number: string; owner: string; supplier: string; supplier_ref: string;
  description: string; invoice_date: string; amount: number; gst: number;
  approval: Approval; payment: Payment; created_by: string;
  supplier_id?: string | null; owner_id?: string | null; paid_date?: string | null; pdf_path?: string | null; gst_percent?: number; entered_qb?: boolean; amount_paid?: number; rejection_reason?: string | null;
};
export const GST_RATE = 0.09;
export const DEFAULT_GST_PERCENT = 9;
export const canRecordPayment = (i: Pick<Invoice, "approval">) => i.approval === "Approved";
export const sortInvoices = (rows: Invoice[], sort: string) => {
 const [key, direction] = sort.split("-");
 const value = (i: Invoice): string | number => key === "date" ? i.invoice_date : key === "number" ? i.number.toLowerCase() : key === "supplier" ? i.supplier.toLowerCase() : key === "owner" ? i.owner.toLowerCase() : total(i);
 return [...rows].sort((a,b) => {const x=value(a),y=value(b);return (x<y?-1:x>y?1:0)*(direction==="asc"?1:-1);});
};
export const gstAmount = (amount: number, rate: number) => Math.round(amount * rate) / 100;
export const balance = (i: Pick<Invoice, "amount" | "gst" | "amount_paid">) => Math.round((total(i) - Number(i.amount_paid ?? 0)) * 100) / 100;
export const paymentStatus = (paid: number, due: number): Payment => paid === 0 ? "Unpaid" : paid === due ? "Fully paid" : "Partially paid";
export const duplicateNumber = (list: Pick<Invoice, "id" | "number">[], number: string, id?: string) => list.some(i => i.id !== id && i.number.trim().toLowerCase() === number.trim().toLowerCase());
export const reportRows = (list: Invoice[], kind: string, period: string) => list.filter(i => kind === "outstanding" ? i.approval !== "Rejected" && balance(i)>0 : kind === "pending" ? i.approval === "Pending" : kind === "gst" ? i.invoice_date.slice(0,4) === period.slice(0,4) && Math.ceil(Number(i.invoice_date.slice(5,7))/3) === Number(period.slice(-1)) : i.invoice_date.startsWith(period));
export const total = (i: Pick<Invoice, "amount" | "gst">) => Number(i.amount) + Number(i.gst);
export const money = (n: number) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
/** Users can edit/delete only their own invoices while Pending; admins can edit anything. */
export const canEdit = (i: Pick<Invoice, "created_by" | "approval">, userId: string, isAdmin: boolean) =>
  isAdmin || (i.created_by === userId && i.approval === "Pending");
/** Non-rejected invoices in the chosen period: all time, a calendar year, or a quarter of that year. */
export const expenseRows = (list: Invoice[], period: "all" | "quarter" | "year", year: string, quarter: string) => list.filter(i => i.approval !== "Rejected" && (period === "all" || (i.invoice_date.slice(0,4) === year && (period === "year" || Math.ceil(Number(i.invoice_date.slice(5,7))/3) === Number(quarter)))));
