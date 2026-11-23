CREATE TABLE public.invoice_owners (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200), created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.invoice_owners TO authenticated;
GRANT ALL ON public.invoice_owners TO service_role;
ALTER TABLE public.invoice_owners ENABLE ROW LEVEL SECURITY;
CREATE POLICY "team reads invoice owners" ON public.invoice_owners FOR SELECT TO authenticated USING(true);
CREATE POLICY "admins manage invoice owners" ON public.invoice_owners FOR ALL TO authenticated USING(public.has_role(auth.uid(),'admin')) WITH CHECK(public.has_role(auth.uid(),'admin'));
CREATE UNIQUE INDEX invoice_owners_unique_name ON public.invoice_owners(lower(trim(name)));
ALTER TABLE public.invoices ADD COLUMN owner_id uuid REFERENCES public.invoice_owners(id) ON DELETE SET NULL, ADD COLUMN paid_date date, ADD COLUMN pdf_path text;
ALTER TABLE public.invoices ALTER COLUMN gst_percent SET DEFAULT 9;
CREATE POLICY "team records approved payments" ON public.invoices FOR UPDATE TO authenticated USING(approval='Approved') WITH CHECK(approval='Approved');
CREATE OR REPLACE FUNCTION public.guard_invoice_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN
  IF TG_OP='INSERT' THEN NEW.approval:='Pending'; NEW.amount_paid:=0; NEW.paid_date:=NULL;
  ELSE
   IF NEW.approval IS DISTINCT FROM OLD.approval THEN RAISE EXCEPTION 'Only admins can change approval'; END IF;
   IF OLD.approval='Approved' THEN
    IF (to_jsonb(NEW)-ARRAY['amount_paid','paid_date','payment','owner_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['amount_paid','paid_date','payment','owner_id']) OR (NEW.owner_id IS DISTINCT FROM OLD.owner_id AND NEW.owner_id IS NOT NULL) THEN RAISE EXCEPTION 'Users can only update payment amount and paid date after approval'; END IF;
   ELSIF NEW.amount_paid IS DISTINCT FROM OLD.amount_paid OR NEW.paid_date IS DISTINCT FROM OLD.paid_date OR NEW.payment IS DISTINCT FROM OLD.payment THEN RAISE EXCEPTION 'Payments require an approved invoice'; END IF;
  END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.created_by IS DISTINCT FROM OLD.created_by THEN RAISE EXCEPTION 'Invoice creator cannot be changed'; END IF;
 IF NEW.approval NOT IN ('Pending','Approved','Rejected') THEN RAISE EXCEPTION 'Invalid approval status'; END IF;
 IF NEW.gst_percent NOT IN (0,9) THEN RAISE EXCEPTION 'GST must be 0 or 9 percent'; END IF;
 NEW.gst:=round(NEW.amount*NEW.gst_percent/100,2);
 IF NEW.amount_paid>0 AND NEW.approval<>'Approved' THEN RAISE EXCEPTION 'Payments require an approved invoice'; END IF;
 IF NEW.amount_paid>0 AND NEW.paid_date IS NULL AND (TG_OP='INSERT' OR NEW.amount_paid IS DISTINCT FROM OLD.amount_paid OR NEW.paid_date IS DISTINCT FROM OLD.paid_date) THEN RAISE EXCEPTION 'A paid date is required'; END IF;
 IF NEW.amount_paid=0 THEN NEW.paid_date:=NULL; END IF;
 NEW.payment:=CASE WHEN NEW.amount_paid=0 THEN 'Unpaid' WHEN NEW.amount_paid=NEW.amount+NEW.gst THEN 'Fully paid' ELSE 'Partially paid' END;
 IF NEW.pdf_path IS NOT NULL AND (TG_OP='INSERT' OR NEW.pdf_path IS DISTINCT FROM OLD.pdf_path) THEN
  IF NEW.pdf_path NOT LIKE auth.uid()::text || '/%.pdf' THEN RAISE EXCEPTION 'Invalid invoice PDF path'; END IF;
 END IF;
 IF TG_OP='INSERT' OR NEW.number IS DISTINCT FROM OLD.number THEN
  PERFORM pg_advisory_xact_lock(hashtext(lower(trim(NEW.number))));
  IF EXISTS(SELECT 1 FROM public.invoices WHERE lower(trim(number))=lower(trim(NEW.number)) AND id<>NEW.id) THEN RAISE EXCEPTION 'Duplicate invoice number: %', NEW.number; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE POLICY "team reads attached invoice PDFs" ON storage.objects FOR SELECT TO authenticated USING(bucket_id='invoice-pdfs' AND ((storage.foldername(name))[1]=auth.uid()::text OR EXISTS(SELECT 1 FROM public.invoices WHERE pdf_path=name)));
CREATE POLICY "users upload own invoice PDFs" ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='invoice-pdfs' AND (storage.foldername(name))[1]=auth.uid()::text AND lower(storage.extension(name))='pdf' AND metadata->>'mimetype'='application/pdf');
CREATE POLICY "users clean unattached PDFs" ON storage.objects FOR DELETE TO authenticated USING(bucket_id='invoice-pdfs' AND (storage.foldername(name))[1]=auth.uid()::text AND NOT EXISTS(SELECT 1 FROM public.invoices WHERE pdf_path=name));