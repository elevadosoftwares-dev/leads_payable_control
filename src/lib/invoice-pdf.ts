import { discardInvoicePdf, getInvoicePdf, uploadInvoicePdfFile } from "@/lib/finance.functions";
export async function validateInvoicePdf(file: File) {
 if(file.type!=="application/pdf" || !file.name.toLowerCase().endsWith(".pdf"))throw new Error("Select a PDF invoice");
 if(file.size>10*1024*1024)throw new Error("PDF must be 10 MB or smaller");
 if(await file.slice(0,5).text()!=="%PDF-")throw new Error("This file is not a valid PDF");
}
/** Uploads to the database under "<user id>/<uuid>.pdf" and returns that path. */
export async function uploadInvoicePdf(file: File) {
 await validateInvoicePdf(file);
 const form=new FormData();form.set("pdf",file);
 const {path}=await uploadInvoicePdfFile({data:form});return path;
}
/** Removes an upload that never got attached to an invoice (e.g. the save failed). */
export async function discardUploadedPdf(path: string) {
 await discardInvoicePdf({data:{path}}).catch(()=>{});
}
export async function openInvoicePdf(path: string) {
 // Open the tab during the click so popup blockers allow it, then load the PDF into it.
 const tab=window.open("about:blank","_blank");
 try{
  const {base64}=await getInvoicePdf({data:{path}});
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
  if(tab)tab.location.href=url;else window.location.assign(url);
  setTimeout(()=>URL.revokeObjectURL(url),60_000);
 }catch(error){tab?.close();throw error;}
}
