import { supabase } from "@/integrations/supabase/client";
export async function validateInvoicePdf(file: File) {
 if(file.type!=="application/pdf" || !file.name.toLowerCase().endsWith(".pdf"))throw new Error("Select a PDF invoice");
 if(file.size>10*1024*1024)throw new Error("PDF must be 10 MB or smaller");
 if(await file.slice(0,5).text()!=="%PDF-")throw new Error("This file is not a valid PDF");
}
export async function uploadInvoicePdf(file: File) {
 await validateInvoicePdf(file);
 const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error("Please sign in");
 const path=`${user.id}/${crypto.randomUUID()}.pdf`;
 const {error}=await supabase.storage.from("invoice-pdfs").upload(path,file,{contentType:"application/pdf"});if(error)throw new Error(error.message);return path;
}
export async function openInvoicePdf(path: string) {
 const {data,error}=await supabase.storage.from("invoice-pdfs").createSignedUrl(path,60);
 if(error)throw new Error(error.message);
 const a=document.createElement("a");a.href=data.signedUrl;a.target="_blank";a.rel="noopener noreferrer";a.click();
}