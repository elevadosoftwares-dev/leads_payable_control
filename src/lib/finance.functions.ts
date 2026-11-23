import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { supplierSchema, invoiceSchema, paymentSchema, ownerSchema } from "./finance-schema";
export const saveSupplier = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(input=>supplierSchema.parse(input)).handler(async({data,context})=>{const {error}=await context.supabase.from("suppliers").insert({...data,created_by:context.userId});if(error)throw new Error(error.message);return {ok:true};});
export const deleteSupplier = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(input=>z.object({id:z.string().uuid()}).parse(input)).handler(async({data,context})=>{const {error}=await context.supabase.from("suppliers").delete().eq("id",data.id);if(error)throw new Error(error.message);return {ok:true};});
export const saveInvoice = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(input=>z.object({id:z.string().uuid().optional(),invoice:invoiceSchema}).parse(input)).handler(async({data,context})=>{const invoice={...data.invoice,owner_id:data.invoice.owner_id??null,pdf_path:data.invoice.pdf_path??null};const {error}=data.id?await context.supabase.from("invoices").update(invoice).eq("id",data.id):await context.supabase.from("invoices").insert({...invoice,created_by:context.userId});if(error)throw new Error(error.message);return {ok:true};});
export const recordPayment = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(input=>paymentSchema.parse(input)).handler(async({data,context})=>{
 const {data:invoice,error:readError}=await context.supabase.from("invoices").select("amount,gst,approval").eq("id",data.id).single();
 if(readError)throw new Error(readError.message);
 if(invoice.approval!=="Approved")throw new Error("Payments require an approved invoice");
 if(data.amount_paid>Number(invoice.amount)+Number(invoice.gst))throw new Error("Payment exceeds invoice total");
 const {error}=await context.supabase.from("invoices").update({amount_paid:data.amount_paid,paid_date:data.amount_paid===0?null:data.paid_date}).eq("id",data.id).select("id").single();
 if(error)throw new Error(error.message);return {ok:true};
});
export const saveInvoiceOwner = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(input=>ownerSchema.parse(input)).handler(async({data,context})=>{
 const {data:admin}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});if(!admin)throw new Error("Admin only");
 const {error}=data.id?await context.supabase.from("invoice_owners").update({name:data.name}).eq("id",data.id):await context.supabase.from("invoice_owners").insert({name:data.name});if(error)throw new Error(error.message);return {ok:true};
});
export const deleteInvoiceOwner = createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(input=>z.object({id:z.string().uuid()}).parse(input)).handler(async({data,context})=>{
 const {data:admin}=await context.supabase.rpc("has_role",{_user_id:context.userId,_role:"admin"});if(!admin)throw new Error("Admin only");
 const {error}=await context.supabase.from("invoice_owners").delete().eq("id",data.id);if(error)throw new Error(error.message);return {ok:true};
});