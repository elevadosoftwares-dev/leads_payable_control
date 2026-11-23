import { type Invoice, balance } from "./invoices";
import { GST_REPORT_COLUMNS, gstReportValues } from "./gst-report";
export async function exportExcel(rows: Invoice[], name: string, format: "invoices" | "gst" = "invoices") {
 const { Workbook } = await import("exceljs");
 const book = new Workbook(); const sheet = book.addWorksheet(format === "gst" ? "GST Report" : "Invoices");
 if (format === "gst") {
 sheet.addRow([...GST_REPORT_COLUMNS]);
 rows.forEach(i => sheet.addRow([...gstReportValues(i)]));
 sheet.columns.forEach((column, index) => { column.width = [18,22,30,48,28,24][index] ?? 22; });
 sheet.getRow(1).font = { bold: true };
 sheet.getRow(1).height = 60;
 sheet.getRow(1).alignment = { vertical: "middle", horizontal: "center", wrapText: true };
 sheet.views = [{ state: "frozen", ySplit: 1 }];
 sheet.autoFilter = { from: "A1", to: "F1" };
 [5,6].forEach(c => { sheet.getColumn(c).numFmt = '#,##0.00'; });
 sheet.getColumn(4).alignment = { wrapText: true, vertical: "top" };
 } else {
 sheet.addRow(["S.No.","Invoice Date","Invoice No.","Supplier name","Description","Amount","GST %","GST Amount","Total Amount","Invoice owner in Leads","Entered in QB","Approval","Payment","Paid Amount","Balance Amount","Paid date"]);
 rows.forEach((i,n)=>{const r=n+2;sheet.addRow([n+1,i.invoice_date,i.number,i.supplier,i.description,Number(i.amount),Number(i.gst_percent??0),{formula:`ROUND(F${r}*G${r}/100,2)`,result:Number(i.gst)},{formula:`F${r}+H${r}`,result:Number(i.amount)+Number(i.gst)},i.owner,i.entered_qb?"Yes":"No",i.approval,i.payment,Number(i.amount_paid??0),{formula:`I${r}-N${r}`,result:balance(i)},i.paid_date??""]);});
 sheet.getRow(1).font={bold:true};sheet.getRow(1).height=28;sheet.views=[{state:"frozen",ySplit:1}];sheet.autoFilter={from:"A1",to:"P1"};sheet.columns.forEach(c=>{c.width=22;});[6,8,9,14,15].forEach(c=>sheet.getColumn(c).numFmt='#,##0.00');
 }
 const bytes=await book.xlsx.writeBuffer();const blob=new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
 return {blob,name:`${name}.xlsx`};
}
export function downloadExcel(file:{blob:Blob;name:string}) {const url=URL.createObjectURL(file.blob);const a=document.createElement("a");a.href=url;a.download=file.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}