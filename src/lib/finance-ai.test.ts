import { describe, expect, it } from "vitest";
import type { Invoice } from "./invoices";
import { dueDate, paymentQueue, reviewChecks, spendingTrends } from "./finance-ai";

const inv = (p: Partial<Invoice>): Invoice => ({ id: "1", number: "INV-1", owner: "Ann", supplier: "Acme", supplier_ref: "", description: "Parts", invoice_date: "2026-01-10", amount: 100, gst: 9, approval: "Approved", payment: "Unpaid", created_by: "u", supplier_id: "s1", gst_percent: 9, amount_paid: 0, pdf_path: "u/a.pdf", ...p });
const acme = { id: "s1", name: "Acme", payment_term: "30 days", gst_registration_number: "M1" };

describe("payment terms", () => {
  it("turns each supplier payment term into a due date", () => {
    expect(dueDate("2026-01-10", "COD")).toBe("2026-01-10");
    expect(dueDate("2026-01-10", "7 Days")).toBe("2026-01-17");
    expect(dueDate("2026-01-10", "2 weeks")).toBe("2026-01-24");
    expect(dueDate("2026-01-10", "30 days")).toBe("2026-02-09");
    expect(dueDate("2026-01-10", "2 months")).toBe("2026-03-10");
    expect(dueDate("2025-12-31", "2 months")).toBe("2026-02-28");
    expect(dueDate("2026-01-10", "")).toBe("2026-01-10");
  });
});

describe("payment suggestions", () => {
  it("lists only approved invoices with a balance, earliest due first", () => {
    const list = [
      inv({ id: "a", number: "A", invoice_date: "2026-02-01" }),
      inv({ id: "b", number: "B", invoice_date: "2026-01-01" }),
      inv({ id: "c", number: "C", approval: "Pending" }),
      inv({ id: "d", number: "D", amount_paid: 109, payment: "Fully paid" }),
      inv({ id: "e", number: "E", approval: "Rejected" }),
    ];
    const queue = paymentQueue(list, [acme], "2026-02-10");
    expect(queue.map(q => q.number)).toEqual(["B", "A"]);
    expect(queue[0]).toMatchObject({ due: "2026-01-31", daysOverdue: 10, balance: 109 });
    expect(queue[1]?.daysOverdue).toBe(-21);
  });
});

describe("invoice review", () => {
  const titles = (i: Invoice, list: Invoice[]) => reviewChecks(i, list, "2026-02-01", acme).map(f => f.title);
  it("raises nothing for a complete, ordinary invoice", () => {
    const i = inv({});
    expect(titles(i, [i])).toEqual([]);
  });
  it("flags missing details", () => {
    const i = inv({ owner: "", description: " ", pdf_path: null, supplier_id: null });
    expect(titles(i, [i])).toEqual(expect.arrayContaining(["No invoice owner", "No description", "No invoice PDF", "Supplier not in the supplier list"]));
  });
  it("flags an amount more than double the supplier's usual", () => {
    const history = ["a", "b", "c"].map(id => inv({ id, number: id, invoice_date: `2025-1${id === "a" ? 0 : 1}-0${id === "c" ? 2 : 1}` }));
    expect(titles(inv({ amount: 201 }), [...history, inv({ amount: 201 })])).toContain("Unusually high amount");
    expect(titles(inv({ amount: 200 }), [...history, inv({ amount: 200 })])).not.toContain("Unusually high amount");
  });
  it("flags duplicates and GST that does not match the supplier", () => {
    const i = inv({ gst_percent: 0, gst: 0 });
    expect(titles(i, [i, inv({ id: "2", number: "inv-1 ", gst_percent: 0, gst: 0 })])).toEqual(expect.arrayContaining(["Duplicate invoice number", "Possible duplicate", "GST may be missing"]));
  });
});

describe("spending trends", () => {
  it("totals spending by period and leaves out rejected invoices", () => {
    const list = [inv({ id: "a" }), inv({ id: "b", invoice_date: "2026-04-02", supplier: "Bolt", amount: 200, gst: 18 }), inv({ id: "c", approval: "Rejected" })];
    expect(spendingTrends(list, "quarterly")).toEqual([
      { period: "2026-Q1", invoices: 1, total: 109, topSuppliers: [{ name: "Acme", total: 109 }] },
      { period: "2026-Q2", invoices: 1, total: 218, topSuppliers: [{ name: "Bolt", total: 218 }] },
    ]);
    expect(spendingTrends(list, "yearly")[0]).toMatchObject({ period: "2026", total: 327, invoices: 2 });
    expect(spendingTrends(list, "monthly").map(r => r.period)).toEqual(["2026-01", "2026-04"]);
  });
});
