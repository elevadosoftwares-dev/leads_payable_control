import { describe, it, expect } from "vitest";
import { expenseRows, canEdit, canRecordPayment, DEFAULT_GST_PERCENT, sortInvoices, gstAmount, balance, paymentStatus, duplicateNumber, reportRows, type Invoice } from "./invoices";
import { invoiceSchema, paymentSchema } from "./finance-schema";
describe("canEdit", () => {
  it("admin can edit any invoice", () => expect(canEdit({ created_by: "x", approval: "Approved" }, "me", true)).toBe(true));
  it("user can edit own pending invoice", () => expect(canEdit({ created_by: "me", approval: "Pending" }, "me", false)).toBe(true));
  it("user cannot edit own approved invoice", () => expect(canEdit({ created_by: "me", approval: "Approved" }, "me", false)).toBe(false));
  it("user cannot edit others' invoices", () => expect(canEdit({ created_by: "x", approval: "Pending" }, "me", false)).toBe(false));
});
const invoice:Invoice={id:"a",number:"INV-1",owner:"Leads",supplier:"Supplier",supplier_ref:"",description:"",invoice_date:"2026-04-01",amount:100,gst:9,gst_percent:9,amount_paid:40,approval:"Pending",payment:"Partially paid",created_by:"me"};
describe("accounting rules",()=>{
 it("9% GST on 100 is 9",()=>expect(gstAmount(100,9)).toBe(9));
 it("0% GST is zero",()=>expect(gstAmount(100,0)).toBe(0));
 it("10% GST is rejected",()=>expect(invoiceSchema.safeParse({...invoice,supplier_id:null,entered_qb:false,gst_percent:10}).success).toBe(false));
 it("partial payment 40 leaves balance 69",()=>expect(balance(invoice)).toBe(69));
 it("zero payment is unpaid",()=>expect(paymentStatus(0,109)).toBe("Unpaid"));
 it("partial payment is partially paid",()=>expect(paymentStatus(40,109)).toBe("Partially paid"));
 it("full payment is fully paid",()=>expect(paymentStatus(109,109)).toBe("Fully paid"));
 it("alerts on duplicate numbers regardless of case or whitespace",()=>expect(duplicateNumber([invoice]," inv-1 ")).toBe(true));
 it("editing the same record is not a duplicate",()=>expect(duplicateNumber([invoice],"INV-1","a")).toBe(false));
 it("quarterly report uses the invoice date quarter",()=>{expect(reportRows([invoice],"gst","2026-Q2")).toHaveLength(1);expect(reportRows([invoice],"gst","2026-Q1")).toHaveLength(0);});
 it("monthly expenses use invoice month",()=>{expect(reportRows([invoice],"monthly","2026-04")).toHaveLength(1);expect(reportRows([invoice],"monthly","2026-05")).toHaveLength(0);});
 it("outstanding excludes fully paid and rejected invoices",()=>expect(reportRows([invoice,{...invoice,id:"b",amount_paid:109},{...invoice,id:"c",approval:"Rejected"}],"outstanding","")).toHaveLength(1));
 it("pending report excludes reviewed invoices",()=>expect(reportRows([invoice,{...invoice,id:"b",approval:"Approved"}],"pending","")).toHaveLength(1));
});
describe("expense periods",()=>{
 it("quarterly uses invoice date quarter",()=>{expect(expenseRows([invoice],"quarter","2026","2")).toHaveLength(1);expect(expenseRows([invoice],"quarter","2026","1")).toHaveLength(0);});
 it("yearly uses invoice year",()=>{expect(expenseRows([invoice],"year","2026","1")).toHaveLength(1);expect(expenseRows([invoice],"year","2025","1")).toHaveLength(0);});
 it("rejected invoices are excluded",()=>expect(expenseRows([{...invoice,approval:"Rejected"}],"all","","")).toHaveLength(0));
});
describe("requested finance updates",()=>{
 it("new invoices default to 9 percent",()=>{const {gst_percent,...input}={...invoice,supplier_id:null,entered_qb:false};expect(DEFAULT_GST_PERCENT).toBe(9);expect(invoiceSchema.parse(input).gst_percent).toBe(9);});
 it("users can record payments only after approval",()=>{expect(canRecordPayment({approval:"Approved"})).toBe(true);expect(canRecordPayment({approval:"Pending"})).toBe(false);expect(canRecordPayment({approval:"Rejected"})).toBe(false);});
 it("positive payment requires a paid date",()=>expect(paymentSchema.safeParse({id:"11111111-1111-4111-8111-111111111111",amount_paid:109,paid_date:null}).success).toBe(false));
 it("paid date can be updated",()=>expect(paymentSchema.parse({id:"11111111-1111-4111-8111-111111111111",amount_paid:109,paid_date:"2026-11-13"}).paid_date).toBe("2026-11-13"));
 it("reports sort by total ascending",()=>expect(sortInvoices([invoice,{...invoice,id:"b",amount:10,gst:0}],"amount-asc").map(i=>i.id)).toEqual(["b","a"]));
 it("reports sort supplier names descending",()=>expect(sortInvoices([invoice,{...invoice,id:"b",supplier:"Zebra"}],"supplier-desc").map(i=>i.id)).toEqual(["b","a"]));
});
