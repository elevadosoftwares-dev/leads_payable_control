CREATE TABLE public.suppliers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200), payment_term text NOT NULL DEFAULT '' CHECK(length(payment_term)<=200), contact_numbers text NOT NULL DEFAULT '' CHECK(length(contact_numbers)<=300), bank_details text NOT NULL DEFAULT '' CHECK(length(bank_details)<=1000), created_by uuid NOT NULL DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.suppliers TO authenticated;
GRANT ALL ON public.suppliers TO service_role;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "team reads suppliers" ON public.suppliers FOR SELECT TO authenticated USING(true);
CREATE POLICY "team adds suppliers" ON public.suppliers FOR INSERT TO authenticated WITH CHECK(created_by=auth.uid());
CREATE POLICY "team edits suppliers" ON public.suppliers FOR UPDATE TO authenticated USING(true) WITH CHECK(true);
CREATE POLICY "team deletes suppliers" ON public.suppliers FOR DELETE TO authenticated USING(true);
ALTER TABLE public.invoices ADD COLUMN supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL, ADD COLUMN gst_percent numeric NOT NULL DEFAULT 0, ADD COLUMN entered_qb boolean NOT NULL DEFAULT false, ADD COLUMN amount_paid numeric NOT NULL DEFAULT 0;
UPDATE public.invoices SET gst_percent=CASE WHEN gst=0 THEN 0 ELSE 9 END, gst=round(amount * CASE WHEN gst=0 THEN 0 ELSE 0.09 END,2), amount_paid=CASE WHEN payment='Paid' THEN round(amount * CASE WHEN gst=0 THEN 1 ELSE 1.09 END,2) ELSE 0 END;
ALTER TABLE public.invoices ADD CONSTRAINT invoice_gst_rate CHECK(gst_percent IN (0,9)), ADD CONSTRAINT invoice_amounts CHECK(amount>=0 AND gst>=0 AND amount_paid>=0 AND amount_paid<=amount+gst), ADD CONSTRAINT invoice_text_limits CHECK(length(trim(number)) BETWEEN 1 AND 100 AND length(supplier) BETWEEN 1 AND 200 AND length(owner)<=200 AND length(description)<=2000 AND length(supplier_ref)<=200);
CREATE TABLE public.approval_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE, previous_status text, new_status text NOT NULL, actor_id uuid, actor_name text NOT NULL DEFAULT '', changed_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.approval_history TO authenticated;
GRANT ALL ON public.approval_history TO service_role;
ALTER TABLE public.approval_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "team reads approval history" ON public.approval_history FOR SELECT TO authenticated USING(true);
CREATE OR REPLACE FUNCTION public.guard_invoice_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN
  IF TG_OP='INSERT' THEN NEW.approval:='Pending'; NEW.amount_paid:=0;
  ELSIF NEW.approval IS DISTINCT FROM OLD.approval OR NEW.amount_paid IS DISTINCT FROM OLD.amount_paid OR NEW.payment IS DISTINCT FROM OLD.payment THEN RAISE EXCEPTION 'Only admins can change approval or payment'; END IF;
 END IF;
 IF NEW.approval NOT IN ('Pending','Approved','Rejected') THEN RAISE EXCEPTION 'Invalid approval status'; END IF;
 IF NEW.gst_percent NOT IN (0,9) THEN RAISE EXCEPTION 'GST must be 0 or 9 percent'; END IF;
 NEW.gst:=round(NEW.amount*NEW.gst_percent/100,2);
 IF NEW.amount_paid>0 AND NEW.approval<>'Approved' THEN RAISE EXCEPTION 'Payments require an approved invoice'; END IF;
 NEW.payment:=CASE WHEN NEW.amount_paid=0 THEN 'Unpaid' WHEN NEW.amount_paid=NEW.amount+NEW.gst THEN 'Fully paid' ELSE 'Partially paid' END;
 IF TG_OP='INSERT' OR NEW.number IS DISTINCT FROM OLD.number THEN
  PERFORM pg_advisory_xact_lock(hashtext(lower(trim(NEW.number))));
  IF EXISTS(SELECT 1 FROM public.invoices WHERE lower(trim(number))=lower(trim(NEW.number)) AND id<>NEW.id) THEN RAISE EXCEPTION 'Duplicate invoice number: %', NEW.number; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.record_invoice_approval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO public.approval_history(invoice_id,previous_status,new_status,actor_id,actor_name) VALUES(NEW.id,NULL,NEW.approval,auth.uid(),coalesce((SELECT full_name FROM public.profiles WHERE id=auth.uid()),'System'));
 ELSIF NEW.approval IS DISTINCT FROM OLD.approval THEN
  INSERT INTO public.approval_history(invoice_id,previous_status,new_status,actor_id,actor_name) VALUES(NEW.id,OLD.approval,NEW.approval,auth.uid(),coalesce((SELECT full_name FROM public.profiles WHERE id=auth.uid()),'System'));
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER invoice_approval_audit AFTER INSERT OR UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.record_invoice_approval();