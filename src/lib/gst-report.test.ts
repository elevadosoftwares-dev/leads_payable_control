import { describe, it, expect } from "vitest";
import { gstReportValues } from "./gst-report";
import { exportExcel } from "./finance-export";
import { type Invoice } from "./invoices";

const invoice: Invoice = { id: "gst-test", number: "INV-9", supplier: "Customer A", description: "Sales", owner: "Owner", supplier_ref: "", invoice_date: "2026-11-14", amount: 100, gst: 9, gst_percent: 9, approval: "Approved", payment: "Unpaid", created_by: "user" };

describe("GST template data", () => {
  it("reports invoice amount excluding GST, not the GST-inclusive total", () => {
    expect(gstReportValues(invoice).slice(4)).toEqual([100, 9]);
  });
  it("exports the same six data values as the GST report", async () => {
    const file = await exportExcel([invoice], "gst-test", "gst");
    const { Workbook } = await import("exceljs");
    const workbook = new Workbook();
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error("Expected workbook bytes"));
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file.blob);
    });
    await workbook.xlsx.load(bytes);
    const sheet = workbook.getWorksheet("GST Report");
    expect(sheet?.getRow(2).values).toEqual([undefined, "2026-11-14", "INV-9", "Customer A", "Sales", 100, 9]);
  });
});