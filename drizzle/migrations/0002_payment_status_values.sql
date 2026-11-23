ALTER TABLE public.invoices DROP CONSTRAINT invoices_payment_check;
ALTER TABLE public.invoices ADD CONSTRAINT invoices_payment_check CHECK(payment IN ('Scheduled','Processing','Paid','On hold','Unpaid','Partially paid','Fully paid'));
ALTER TABLE public.invoices ALTER COLUMN payment SET DEFAULT 'Unpaid';