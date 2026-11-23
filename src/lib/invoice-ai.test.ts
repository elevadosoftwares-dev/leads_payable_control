import { describe, expect, it } from "vitest";
import { invoiceSuggestions, type InvoiceExtraction } from "./invoice-ai";

const extracted: InvoiceExtraction = { number: "INV-100", invoice_date: "2026-11-15", supplier: "Acme", description: "Office supplies", amount: 100, gst_percent: 9, currency: "SGD", warnings: [] };
describe("PDF suggestions", () => {
  it("produces only unsaved invoice fields, never approval or payment changes", () => {
    expect(invoiceSuggestions(extracted, [{ id: "supplier-1", name: "Acme" }]).patch).toEqual({ number: "INV-100", invoice_date: "2026-11-15", description: "Office supplies", amount: "100.00", gst_percent: 9, supplier: "Acme", supplier_id: "supplier-1" });
  });
  it("accepts only 0% or 9% GST", () => {
    expect(invoiceSuggestions({ ...extracted, gst_percent: 0 }, []).patch.gst_percent).toBe(0);
    expect(invoiceSuggestions({ ...extracted, gst_percent: 10 }, []).patch.gst_percent).toBeUndefined();
  });
  it("does not create suppliers or use unmatched names", () => { expect(invoiceSuggestions(extracted, []).patch.supplier).toBeUndefined(); });
  it("does not silently convert foreign-currency amounts", () => { expect(invoiceSuggestions({ ...extracted, currency: "USD" }, []).patch.amount).toBeUndefined(); });
  it("does not invent missing amounts or accept impossible dates", () => {
    const { patch } = invoiceSuggestions({ ...extracted, amount: null, invoice_date: "2026-02-30" }, []);
    expect(patch.amount).toBeUndefined(); expect(patch.invoice_date).toBeUndefined();
  });
});