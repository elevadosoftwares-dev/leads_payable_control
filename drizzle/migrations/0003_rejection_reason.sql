ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS rejection_reason text;
ALTER TABLE public.approval_history ADD COLUMN IF NOT EXISTS reason text;
CREATE OR REPLACE FUNCTION public.record_invoice_approval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO public.approval_history(invoice_id,previous_status,new_status,actor_id,actor_name) VALUES(NEW.id,NULL,NEW.approval,auth.uid(),coalesce((SELECT full_name FROM public.profiles WHERE id=auth.uid()),'System'));
 ELSIF NEW.approval IS DISTINCT FROM OLD.approval THEN
  IF NEW.approval='Rejected' AND coalesce(trim(NEW.rejection_reason),'')='' THEN RAISE EXCEPTION 'A reason is required to reject an invoice'; END IF;
  INSERT INTO public.approval_history(invoice_id,previous_status,new_status,actor_id,actor_name,reason) VALUES(NEW.id,OLD.approval,NEW.approval,auth.uid(),coalesce((SELECT full_name FROM public.profiles WHERE id=auth.uid()),'System'),CASE WHEN NEW.approval='Rejected' THEN NEW.rejection_reason END);
 END IF; RETURN NEW;
END $$;