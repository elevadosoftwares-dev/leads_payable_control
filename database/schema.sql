-- Payable Control - SQL Server schema.
-- Applied automatically when the app first connects (src/server/db.server.ts), after creating
-- the database if needed. Safe to re-run: every object is created only if it does not exist.
-- Separate batches with a line containing only GO. To apply by hand:
--   sqlcmd -S <server> -U <user> -P <password> -d payable_hub -i database/schema.sql
--
-- CHANGING THE SCHEMA LATER: never edit a CREATE TABLE below for a database that already has
-- data - it will not run again. Append a guarded change at the end of this file instead, e.g.
--   IF COL_LENGTH(N'dbo.suppliers', N'website') IS NULL
--     ALTER TABLE dbo.suppliers ADD website NVARCHAR(300) NULL;
-- and restart the app; it is applied once on the next start.
--
-- The accounting rules live here so every writer gets them:
--   * gst      = ROUND(amount * gst_percent / 100, 2)                       (computed column)
--   * payment  = Unpaid / Partially paid / Fully paid from amount_paid    (computed column)
--   * invoice numbers are unique ignoring case and surrounding spaces     (unique index)
--   * payments need an approved invoice and a paid date                   (check constraints)
--   * approval history rows cannot be edited or deleted                   (trigger)

SET NOCOUNT ON;

-- ---------------------------------------------------------------- users & sessions
IF OBJECT_ID(N'dbo.users', N'U') IS NULL
CREATE TABLE dbo.users (
  id            UNIQUEIDENTIFIER NOT NULL CONSTRAINT pk_users PRIMARY KEY DEFAULT NEWID(),
  email         NVARCHAR(320)    NOT NULL CONSTRAINT uq_users_email UNIQUE,
  full_name     NVARCHAR(100)    NOT NULL CONSTRAINT df_users_full_name DEFAULT N'',
  password_hash NVARCHAR(256)    NOT NULL,
  is_admin      BIT              NOT NULL CONSTRAINT df_users_is_admin DEFAULT 0,
  created_at    DATETIME2(3)     NOT NULL CONSTRAINT df_users_created_at DEFAULT SYSUTCDATETIME()
);

-- Login sessions. token_hash is the SHA-256 of the random token kept in the browser cookie.
IF OBJECT_ID(N'dbo.sessions', N'U') IS NULL
CREATE TABLE dbo.sessions (
  token_hash CHAR(64)         NOT NULL CONSTRAINT pk_sessions PRIMARY KEY,
  user_id    UNIQUEIDENTIFIER NOT NULL
    CONSTRAINT fk_sessions_user REFERENCES dbo.users(id) ON DELETE CASCADE,
  expires_at DATETIME2(3)     NOT NULL,
  created_at DATETIME2(3)     NOT NULL CONSTRAINT df_sessions_created_at DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_sessions_user_id')
  CREATE INDEX ix_sessions_user_id ON dbo.sessions(user_id);

-- ---------------------------------------------------------------- suppliers
-- created_by is not a foreign key: deleting a user keeps the suppliers they added.
IF OBJECT_ID(N'dbo.suppliers', N'U') IS NULL
CREATE TABLE dbo.suppliers (
  id                      UNIQUEIDENTIFIER NOT NULL CONSTRAINT pk_suppliers PRIMARY KEY DEFAULT NEWID(),
  name                    NVARCHAR(200)    NOT NULL
    CONSTRAINT ck_suppliers_name CHECK (LEN(LTRIM(RTRIM(name))) BETWEEN 1 AND 200),
  payment_term            NVARCHAR(200)    NOT NULL CONSTRAINT df_suppliers_payment_term DEFAULT N'',
  contact_numbers         NVARCHAR(300)    NOT NULL CONSTRAINT df_suppliers_contact_numbers DEFAULT N'',
  bank_details            NVARCHAR(1000)   NOT NULL CONSTRAINT df_suppliers_bank_details DEFAULT N'',
  uen                     NVARCHAR(50)     NULL,
  gst_registration_number NVARCHAR(50)     NULL,
  address_line_1          NVARCHAR(300)    NULL,
  postal_code             NVARCHAR(20)     NULL,
  country                 NVARCHAR(100)    NULL,
  created_by              UNIQUEIDENTIFIER NOT NULL,
  created_at              DATETIME2(3)     NOT NULL CONSTRAINT df_suppliers_created_at DEFAULT SYSUTCDATETIME()
);

-- ---------------------------------------------------------------- invoice owners (masterlist)
IF OBJECT_ID(N'dbo.invoice_owners', N'U') IS NULL
CREATE TABLE dbo.invoice_owners (
  id         UNIQUEIDENTIFIER NOT NULL CONSTRAINT pk_invoice_owners PRIMARY KEY DEFAULT NEWID(),
  name       NVARCHAR(200)    NOT NULL
    CONSTRAINT ck_invoice_owners_name CHECK (LEN(LTRIM(RTRIM(name))) BETWEEN 1 AND 200),
  name_key   AS CAST(LOWER(LTRIM(RTRIM(name))) AS NVARCHAR(200)) PERSISTED,
  created_at DATETIME2(3)     NOT NULL CONSTRAINT df_invoice_owners_created_at DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'uq_invoice_owners_name')
  CREATE UNIQUE INDEX uq_invoice_owners_name ON dbo.invoice_owners(name_key);

-- ---------------------------------------------------------------- invoices
-- owner / supplier keep a snapshot of the name, so deleting a supplier or owner from the
-- masterlists only clears the link (SET NULL) and the invoice keeps its recorded name.
IF OBJECT_ID(N'dbo.invoices', N'U') IS NULL
CREATE TABLE dbo.invoices (
  id               UNIQUEIDENTIFIER NOT NULL CONSTRAINT pk_invoices PRIMARY KEY DEFAULT NEWID(),
  number           NVARCHAR(100)    NOT NULL,
  number_key       AS CAST(LOWER(LTRIM(RTRIM(number))) AS NVARCHAR(100)) PERSISTED,
  owner            NVARCHAR(200)    NOT NULL CONSTRAINT df_invoices_owner DEFAULT N'',
  owner_id         UNIQUEIDENTIFIER NULL
    CONSTRAINT fk_invoices_owner REFERENCES dbo.invoice_owners(id) ON DELETE SET NULL,
  supplier         NVARCHAR(200)    NOT NULL,
  supplier_id      UNIQUEIDENTIFIER NULL
    CONSTRAINT fk_invoices_supplier REFERENCES dbo.suppliers(id) ON DELETE SET NULL,
  supplier_ref     NVARCHAR(200)    NOT NULL CONSTRAINT df_invoices_supplier_ref DEFAULT N'',
  description      NVARCHAR(2000)   NOT NULL CONSTRAINT df_invoices_description DEFAULT N'',
  invoice_date     DATE             NOT NULL CONSTRAINT df_invoices_invoice_date DEFAULT CAST(SYSDATETIME() AS DATE),
  amount           DECIMAL(12,2)    NOT NULL CONSTRAINT df_invoices_amount DEFAULT 0,
  gst_percent      INT              NOT NULL CONSTRAINT df_invoices_gst_percent DEFAULT 9,
  gst              AS CAST(ROUND(amount * gst_percent / 100.0, 2) AS DECIMAL(12,2)) PERSISTED,
  amount_paid      DECIMAL(14,2)    NOT NULL CONSTRAINT df_invoices_amount_paid DEFAULT 0,
  payment          AS CAST(CASE
                       WHEN amount_paid = 0 THEN N'Unpaid'
                       WHEN amount_paid = amount + ROUND(amount * gst_percent / 100.0, 2) THEN N'Fully paid'
                       ELSE N'Partially paid' END AS NVARCHAR(20)) PERSISTED,
  paid_date        DATE             NULL,
  entered_qb       BIT              NOT NULL CONSTRAINT df_invoices_entered_qb DEFAULT 0,
  approval         NVARCHAR(20)     NOT NULL CONSTRAINT df_invoices_approval DEFAULT N'Pending',
  rejection_reason NVARCHAR(1000)   NULL,
  pdf_path         NVARCHAR(100)    NULL,
  created_by       UNIQUEIDENTIFIER NOT NULL,
  created_at       DATETIME2(3)     NOT NULL CONSTRAINT df_invoices_created_at DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ck_invoices_approval CHECK (approval IN (N'Pending', N'Approved', N'Rejected')),
  CONSTRAINT ck_invoices_gst_rate CHECK (gst_percent IN (0, 9)),
  CONSTRAINT ck_invoices_amounts CHECK (
    amount >= 0 AND amount_paid >= 0
    AND amount_paid <= amount + ROUND(amount * gst_percent / 100.0, 2)),
  CONSTRAINT ck_invoices_payment_needs_approval CHECK (amount_paid = 0 OR approval = N'Approved'),
  CONSTRAINT ck_invoices_paid_date CHECK (
    (amount_paid = 0 AND paid_date IS NULL) OR (amount_paid > 0 AND paid_date IS NOT NULL)),
  CONSTRAINT ck_invoices_text_limits CHECK (
    LEN(LTRIM(RTRIM(number))) BETWEEN 1 AND 100 AND LEN(supplier) BETWEEN 1 AND 200)
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'uq_invoices_number')
  CREATE UNIQUE INDEX uq_invoices_number ON dbo.invoices(number_key);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_invoices_created_at')
  CREATE INDEX ix_invoices_created_at ON dbo.invoices(created_at DESC);

-- ---------------------------------------------------------------- approval history (audit)
IF OBJECT_ID(N'dbo.approval_history', N'U') IS NULL
CREATE TABLE dbo.approval_history (
  id              UNIQUEIDENTIFIER NOT NULL CONSTRAINT pk_approval_history PRIMARY KEY DEFAULT NEWID(),
  invoice_id      UNIQUEIDENTIFIER NOT NULL
    CONSTRAINT fk_approval_history_invoice REFERENCES dbo.invoices(id) ON DELETE CASCADE,
  previous_status NVARCHAR(20)     NULL,
  new_status      NVARCHAR(20)     NOT NULL,
  actor_id        UNIQUEIDENTIFIER NULL,
  actor_name      NVARCHAR(320)    NOT NULL CONSTRAINT df_approval_history_actor_name DEFAULT N'',
  reason          NVARCHAR(1000)   NULL,
  changed_at      DATETIME2(3)     NOT NULL CONSTRAINT df_approval_history_changed_at DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_approval_history_invoice')
  CREATE INDEX ix_approval_history_invoice ON dbo.approval_history(invoice_id, changed_at DESC);
GO

-- Audit rows are immutable: no edits, and no deletes except when their invoice is deleted.
CREATE OR ALTER TRIGGER dbo.tr_approval_history_immutable
ON dbo.approval_history AFTER UPDATE, DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted)
     OR EXISTS (SELECT 1 FROM deleted d JOIN dbo.invoices i ON i.id = d.invoice_id)
    THROW 50001, N'Approval history cannot be changed.', 1;
END
GO

-- ---------------------------------------------------------------- invoice PDFs
-- path is "<uploader user id>/<random uuid>.pdf"; the bytes live in the database so a backup
-- of this database is a complete backup of the app.
IF OBJECT_ID(N'dbo.invoice_pdfs', N'U') IS NULL
CREATE TABLE dbo.invoice_pdfs (
  path        NVARCHAR(100)    NOT NULL CONSTRAINT pk_invoice_pdfs PRIMARY KEY,
  uploaded_by UNIQUEIDENTIFIER NOT NULL,
  file_name   NVARCHAR(260)    NOT NULL CONSTRAINT df_invoice_pdfs_file_name DEFAULT N'',
  size_bytes  INT              NOT NULL,
  content     VARBINARY(MAX)   NOT NULL,
  uploaded_at DATETIME2(3)     NOT NULL CONSTRAINT df_invoice_pdfs_uploaded_at DEFAULT SYSUTCDATETIME(),
  CONSTRAINT ck_invoice_pdfs_size CHECK (size_bytes BETWEEN 1 AND 10485760)
);

-- ---------------------------------------------------------------- later changes
-- Append guarded ALTER statements here (see the note at the top of this file).

-- v3: password recovery. One-time reset links: token_hash is the SHA-256 of the random token in
-- the emailed link; a token expires after 60 minutes and is marked used once it resets a password.
IF OBJECT_ID(N'dbo.password_resets', N'U') IS NULL
CREATE TABLE dbo.password_resets (
  token_hash CHAR(64)         NOT NULL CONSTRAINT pk_password_resets PRIMARY KEY,
  user_id    UNIQUEIDENTIFIER NOT NULL
    CONSTRAINT fk_password_resets_user REFERENCES dbo.users(id) ON DELETE CASCADE,
  expires_at DATETIME2(3)     NOT NULL,
  used_at    DATETIME2(3)     NULL,
  created_at DATETIME2(3)     NOT NULL CONSTRAINT df_password_resets_created_at DEFAULT SYSUTCDATETIME()
);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_password_resets_user')
  CREATE INDEX ix_password_resets_user ON dbo.password_resets(user_id, created_at DESC);

-- v4: monthly recurring invoices - a shared list of service providers billed every month.
-- created_by is not a foreign key: deleting a user keeps the entries they added.
IF OBJECT_ID(N'dbo.monthly_recurring_invoices', N'U') IS NULL
CREATE TABLE dbo.monthly_recurring_invoices (
  id               UNIQUEIDENTIFIER NOT NULL
    CONSTRAINT pk_monthly_recurring_invoices PRIMARY KEY DEFAULT NEWID(),
  service_provider NVARCHAR(200)    NOT NULL
    CONSTRAINT ck_monthly_recurring_provider CHECK (LEN(LTRIM(RTRIM(service_provider))) BETWEEN 1 AND 200),
  note             NVARCHAR(2000)   NOT NULL CONSTRAINT df_monthly_recurring_note DEFAULT N'',
  created_by       UNIQUEIDENTIFIER NOT NULL,
  created_at       DATETIME2(3)     NOT NULL CONSTRAINT df_monthly_recurring_created_at DEFAULT SYSUTCDATETIME()
);
