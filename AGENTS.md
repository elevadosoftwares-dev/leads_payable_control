## Project rules

This is the self-hosted version of Payable Control (Node.js + Microsoft SQL Server). It is no
longer connected to Lovable or Supabase; do not reintroduce Supabase clients, the Lovable AI
gateway or `@lovable.dev/*` packages.

- **Database.** The schema lives in `database/schema.sql` and is applied automatically and
  idempotently at startup. Never edit an existing `CREATE TABLE` for a live database; append a
  guarded `IF COL_LENGTH(...) IS NULL ALTER TABLE ...` (or `IF OBJECT_ID(...) IS NULL`) change at
  the end of the file. Run the SQL Server integration tests against a throwaway database.
- **Server-only code** lives in `src/server/*.server.ts` and is loaded with `await import(...)`
  inside server-function handlers. The build fails if browser code imports `src/server/`.
- **Secrets** (`DATABASE_URL`, `OPENAI_API_KEY`) live in `.env`, which is git-ignored. Keep
  `OPENAI_API_KEY` on the server; never expose it to browser code.
- **Generated files.** Do not edit `src/routeTree.gen.ts` or `.output/`.
- Roles are `dbo.users.is_admin`. Approvals and owner-masterlist changes are admin-only, while
  signed-in users may update only payment amount/date on approved invoices. User create/delete
  uses admin-checked server functions; public signup stays disabled (first admin is created on
  an empty database only).
- Accounting uses database-calculated GST and payment status (computed columns), check
  constraints, a unique invoice-number index and immutable approval-history rows, so every
  writer shares the same rules. Access rules (who may edit/delete/approve) are enforced in
  `src/server/finance.server.ts` inside transactions.
- Finance forms, reports and exports live in focused modules beside the shared invoice helpers;
  Excel exports are generated on demand in the browser to keep server bundles small.
- GST table and Excel export share a browser-safe column/value mapping so the template stays
  consistent without changing invoice records.
- Invoice PDFs are stored in `dbo.invoice_pdfs` with user-prefixed paths; masterlist references
  retain invoice name snapshots so deletion preserves historical records.
- PDF AI extraction uses authenticated server functions calling OpenAI directly; reviewed
  suggestions update only unsaved invoice fields so approval and payment rules remain
  authoritative.
- Finance AI (assistant, invoice review, payment suggestions, spending summaries) is advisory
  only: rule checks and due dates are computed in `src/lib/finance-ai.ts`, and the model only
  comments on data loaded server-side for a signed-in user, so approval/payment controls stay
  authoritative. Model calls go through `src/lib/ai/openai.server.ts`; supplier bank details and
  contacts are never sent to the model.
- Suppliers are deleted only by their creator or an admin (`removeSupplier`).
- Monthly recurring invoices are a shared team list: any signed-in user may add, edit or delete
  entries (`src/server/recurring-invoices.server.ts`).
- Password recovery uses one-time tokens in `dbo.password_resets` (SHA-256 stored, 60 minutes,
  single use) emailed over SMTP to the public `/reset-password` page; the token travels in the URL
  fragment. A reset or an admin "Set password" ends all of that user's sessions. Never treat an
  ordinary signed-in session as permission to reset a password.
