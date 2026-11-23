import { GST_REPORT_COLUMNS, gstReportValues } from "@/lib/gst-report";
import { type Invoice, fmtDate } from "@/lib/invoices";

const amount = (value: number) => value.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function GstReportTable({ rows }: { rows: Invoice[] }) {
  return <div className="overflow-x-auto">
    <table aria-label="GST invoice report" className="w-full min-w-[1000px] border-collapse text-sm">
      <thead className="bg-gst-header text-foreground">
        <tr>{GST_REPORT_COLUMNS.map((heading, index) => <th key={heading} scope="col" className={`border border-gst-grid px-4 py-4 font-semibold ${index === 3 ? "w-[28%] text-left" : "text-center"} ${index > 3 ? "w-[18%]" : ""}`}>{heading}</th>)}</tr>
      </thead>
      <tbody>{rows.map(invoice => {
        const values = gstReportValues(invoice);
        return <tr key={invoice.id} className="bg-background">
          <td className="whitespace-nowrap border border-gst-grid px-4 py-3">{fmtDate(values[0])}</td>
          <td className="break-words border border-gst-grid px-4 py-3">{values[1]}</td>
          <td className="break-words border border-gst-grid px-4 py-3">{values[2]}</td>
          <td className="whitespace-pre-wrap break-words border border-gst-grid px-4 py-3">{values[3] || "—"}</td>
          <td className="whitespace-nowrap border border-gst-grid px-4 py-3 text-right tabular-nums">{amount(values[4])}</td>
          <td className="whitespace-nowrap border border-gst-grid px-4 py-3 text-right tabular-nums">{amount(values[5])}</td>
        </tr>;
      })}</tbody>
      {rows.length > 0 && <tfoot><tr className="bg-muted font-semibold">
        <th scope="row" colSpan={4} className="border border-gst-grid px-4 py-3 text-left">Total (S$)</th>
        <td className="border border-gst-grid px-4 py-3 text-right tabular-nums">{amount(rows.reduce((sum, i) => sum + Number(i.amount), 0))}</td>
        <td className="border border-gst-grid px-4 py-3 text-right tabular-nums">{amount(rows.reduce((sum, i) => sum + Number(i.gst), 0))}</td>
      </tr></tfoot>}
    </table>
  </div>;
}