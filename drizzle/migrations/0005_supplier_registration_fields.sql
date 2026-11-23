ALTER TABLE public.suppliers
  ADD COLUMN uen TEXT,
  ADD COLUMN gst_registration_number TEXT,
  ADD COLUMN address_line_1 TEXT,
  ADD COLUMN postal_code TEXT,
  ADD COLUMN country TEXT;