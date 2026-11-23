import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { saveInvoiceOwner, deleteInvoiceOwner } from "@/lib/finance.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
export function useInvoiceOwners(){return useQuery({queryKey:["invoice-owners"],queryFn:async()=>{const {data,error}=await supabase.from("invoice_owners").select("*").order("name");if(error)throw error;return data??[];}});}
export function InvoiceOwnersView(){
 const {data:owners=[],error}=useInvoiceOwners();const qc=useQueryClient();const save=useServerFn(saveInvoiceOwner);const del=useServerFn(deleteInvoiceOwner);
 const [editing,setEditing]=useState<{id?:string;name:string}|null>(null);const [busy,setBusy]=useState(false);
 const refresh=()=>qc.invalidateQueries({queryKey:["invoice-owners"]});const fail=(e:unknown)=>toast.error(e instanceof Error?e.message:"Unable to save");
 return <><div className="mb-6 flex flex-wrap justify-between gap-3"><h1 className="text-3xl font-semibold">Invoice owners' in Leads</h1><Button onClick={()=>setEditing({name:""})}><Plus/>Add owner</Button></div>
 {error&&<p role="alert" className="text-destructive">{error.message}</p>}
 <div className="divide-y">{owners.map(o=><div key={o.id} className="flex items-center justify-between gap-3 py-3"><span className="break-words">{o.name}</span><div className="flex shrink-0 gap-2"><Button variant="ghost" size="icon" aria-label={`Edit owner ${o.name}`} title="Edit owner" onClick={()=>setEditing(o)}><Pencil/></Button><Button variant="ghost" size="icon" aria-label={`Delete owner ${o.name}`} title="Delete owner" onClick={async()=>{if(!confirm(`Delete ${o.name}? Existing invoices keep their recorded owner name.`))return;try{await del({data:{id:o.id}});await refresh();toast.success("Owner deleted");}catch(e){fail(e);}}}><Trash2/></Button></div></div>)}</div>
 {!owners.length&&<p className="py-10 text-muted-foreground">No invoice owners yet</p>}
 {editing&&<Dialog open onOpenChange={v=>!v&&setEditing(null)}><DialogContent aria-describedby={undefined}><DialogTitle>{editing.id?"Edit invoice owner":"Add invoice owner"}</DialogTitle><form className="space-y-4" onSubmit={async e=>{e.preventDefault();setBusy(true);try{await save({data:editing});await refresh();setEditing(null);toast.success("Owner saved");}catch(e){fail(e);}finally{setBusy(false);}}}><label className="block text-sm">Owner name<input required maxLength={200} className="w-full rounded-md border bg-background px-3 py-2" value={editing.name} onChange={e=>setEditing({...editing,name:e.target.value})}/></label><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={()=>setEditing(null)}>Cancel</Button><Button disabled={busy}>{busy?"Saving…":"Save"}</Button></div></form></DialogContent></Dialog>}</>;
}