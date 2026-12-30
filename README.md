# Payable Control

Supplier invoices, approvals, payments, GST and expense reporting for the Leads finance team.
Self-hosted: one Node.js process and a Microsoft SQL Server database. No cloud services are
needed, except OpenAI for the optional AI features and an SMTP server for optional
password-reset emails.

**Version 4** adds, on top of v3 (`payable_v3`), using the **same database**:

- **Recurring invoices** (sidebar): a shared list of service providers billed every month, with
  notes. Any signed-in user can add, edit or delete entries.
- **Spending trends explained** is now also on the Expense Tracking page.

Upgrading from v3 needs no manual database work: on first start v4 adds one new table,
`dbo.monthly_recurring_invoices`. Nothing existing is changed, so v3 can keep running against the
same database. To run both on one server, give them different ports (`PORT` in `.env`).

**Version 3** added, on top of v2 (`payable_hub_v2`), using the **same database**:

- **Finance assistant** (sidebar → Assistant): ask questions about invoices, suppliers, balances
  and GST; answers stream in and are not saved.
- **AI review** button on pending invoices in Approvals: rule checks (duplicates, unusual
  amounts, missing details, GST mismatch) plus AI comments, before an admin approves.
- **What to pay first** on the Payments page: approved invoices ordered by due date (from the
  supplier's payment term) with AI reasons. Nothing is paid automatically.
- **Spending trends explained** on the Reports page: plain-English monthly/quarterly/yearly summary.
- **Forgot password?** on the sign-in page (emailed one-time link), and **Set password** for
  admins on the Users page.
- Suppliers can be deleted only by the person who added them or an admin.
- Refreshed theme (green GST heading row, tinted overview tiles).

Upgrading from v2 needs no manual database work: on first start v3 adds one new table,
`dbo.password_resets`. Nothing existing is changed, so v2 can keep running against the same
database.

## Stack

| Layer     | Technology                                                                    |
| --------- | ----------------------------------------------------------------------------- |
| Framework | TanStack Start — React 19 with server-side rendering and **server functions** |
| UI        | TypeScript, Tailwind CSS v4, shadcn/ui (Radix), lucide icons, recharts, sonner |
| Data (UI) | TanStack Query (caching), TanStack Router (file-based routes)                 |
| Database  | Microsoft SQL Server via the `mssql` driver                                   |
| Auth      | Own login: scrypt-hashed passwords + HTTP-only session cookie                 |
| AI        | OpenAI Responses API (optional) via the Vercel AI SDK; chat UI with streamdown |
| Email     | nodemailer over your SMTP server (optional, for password resets)              |
| Build     | Vite 8; Nitro packages the production build as a standalone Node.js server    |

## How it works

```
Browser (React pages)                         Node.js server
─────────────────────                         ──────────────────────────────────────────
src/routes/*.tsx  ── calls ──►  src/lib/*.functions.ts  ──►  src/server/*.server.ts ──► SQL Server
src/components/*                (server functions: run on      (DB pool, sessions, finance
                                 the server; the browser gets   rules — never sent to the
                                 only a tiny fetch stub)        browser)
```

- **Login:** `signIn` checks the scrypt hash, stores a random token's SHA-256 in `dbo.sessions`
  and sets it in an HTTP-only cookie (`pc_session`, 30 days, renewed on use). Public sign-up is
  disabled: on an empty database the sign-in page asks you to create the first administrator;
  after that, admins add users on the **Users** page.
- **Database setup is automatic:** on the first request the server connects to `DATABASE_URL`,
  creates the database if it does not exist, and applies `database/schema.sql` (idempotent).

### Business rules

| Rule | Where it is enforced |
| ---- | -------------------- |
| GST = amount × 0% or 9% (default 9%), rounded to cents | `gst` computed column + `ck_invoices_gst_rate` |
| Payment status Unpaid / Partially paid / Fully paid | `payment` computed column |
| Invoice numbers unique, ignoring case and spaces | `uq_invoices_number` unique index |
| Payments only on approved invoices, never above the total, paid date required | check constraints + `recordPayment` |
| Users edit/delete only their own **pending** invoices; admins edit any | `saveInvoice` / `deleteInvoice` in `src/server/finance.server.ts` |
| Only admins approve/reject; rejection needs a reason; an approved invoice with payments cannot be un-approved | `setInvoiceApproval` (admin middleware) + `setApproval` |
| Every status change is recorded; history rows cannot be edited or deleted | `dbo.approval_history` + `tr_approval_history_immutable` |
| Invoice-owner masterlist is admin-only, names unique; deleting an owner or supplier keeps the name on invoices | `requireAdmin`, `uq_invoice_owners_name`, `ON DELETE SET NULL` |
| Invoice PDFs: ≤ 10 MB, real PDFs, stored as `<user id>/<uuid>.pdf`; anyone signed in can open a PDF attached to an invoice | `dbo.invoice_pdfs` + `src/server/finance.server.ts` |
| AI autofill only suggests values for the unsaved form; the user reviews them first | `src/lib/invoice-ai.ts` |
| Suppliers are deleted only by their creator or an admin | `removeSupplier` in `src/server/finance.server.ts` |
| Recurring invoices are a shared list: any signed-in user can add, edit or delete entries | `requireAuth` + `src/server/recurring-invoices.server.ts` |
| Finance AI is advisory only: rule checks and due dates are computed in code; the model only comments on data loaded on the server for a signed-in user; supplier bank details and contacts are never sent | `src/lib/finance-ai.ts`, `src/lib/finance-ai.server.ts` |
| Reset links: random token (only its SHA-256 is stored), 60 minutes, single use, at most one email per account per minute, same response for unknown emails; a reset or admin "Set password" signs the user out everywhere | `dbo.password_resets` + `src/server/password-reset.server.ts` |

## Files

| Path | Purpose |
| ---- | ------- |
| `database/schema.sql` | SQL Server tables, constraints and trigger; applied automatically at startup |
| `src/server/db.server.ts` | Parses `DATABASE_URL`, connection pool, auto-creates the DB and applies the schema |
| `src/server/auth.server.ts`, `crypto.server.ts` | Sessions (cookie + `dbo.sessions`), password hashing |
| `src/server/finance.server.ts` | Suppliers, invoices, approvals, payments, owners, PDFs (SQL + access rules) |
| `src/server/recurring-invoices.server.ts`, `src/lib/recurring-invoices.functions.ts`, `src/components/recurring-invoices.tsx` | Monthly recurring invoices list |
| `src/lib/auth-middleware.ts` | `requireAuth` / `requireAdmin` guards for server functions |
| `src/lib/auth.functions.ts` | `signIn`, `signOut`, `getSession`, `needsSetup`, `createFirstAdmin` |
| `src/lib/admin.functions.ts` | Users: list, create, delete, change role, set password (admin only) |
| `src/lib/finance.functions.ts` | Server functions the pages call for all finance data |
| `src/lib/invoice-ai.*`, `src/lib/ai/` | PDF autofill through OpenAI; `ai/openai.server.ts` holds the OpenAI setup |
| `src/lib/finance-ai.*`, `src/components/finance-ai.tsx` | Assistant, invoice review, payment suggestions, spending summaries |
| `src/routes/api/finance-assistant.ts` | Streaming endpoint for the assistant chat (session cookie required) |
| `src/server/password-reset.server.ts`, `src/lib/password-reset.functions.ts` | Reset tokens and SMTP email |
| `src/components/password-recovery.tsx`, `src/routes/reset-password.tsx` | Forgot-password and reset pages |
| `src/lib/invoices.ts`, `gst-report.ts`, `finance-export.ts`, `finance-schema.ts` | Shared rules, report columns, Excel export, input validation |
| `src/routes/auth.tsx` | Sign-in page and first-administrator setup |
| `src/routes/_authenticated/dashboard.tsx` | The workspace (overview, invoices, approvals, payments, users, …) |
| `src/components/finance.tsx` etc. | Suppliers, invoice editor, reports, charts, owners |
| `.output/` | **Generated** by `npm run build` — the deployable server |

## Configuration (`.env`)

Copy `.env.example` to `.env` and fill it in.

| Variable | Purpose |
| -------- | ------- |
| `DATABASE_URL` | `sqlserver://HOST[\INSTANCE][:PORT];database=NAME;user=...;password=...;encrypt=true;trustServerCertificate=true` |
| `SESSION_COOKIE_SECURE` | `true` when the site is served over HTTPS |
| `PORT` (optional) | Port to listen on (default 3000) |
| `APP_URL` (recommended in production) | Public address of the site, e.g. `https://payables.example.com`; used for links in reset emails |
| `OPENAI_API_KEY` (optional) | Enables all AI features ("Read PDF with AI", assistant, review, payment suggestions, summaries) |
| `OPENAI_MODEL` (optional) | Model for PDF reading (default `gpt-4.1-mini`; must accept PDF input) |
| `OPENAI_CHAT_MODEL` (optional) | Model for the other AI features (default: `OPENAI_MODEL`) |
| `SMTP_HOST`, `SMTP_FROM` (optional) | Enable password-reset emails. Also `SMTP_PORT` (587), `SMTP_SECURE` (`true` for port 465), `SMTP_USER`, `SMTP_PASSWORD`. Without them, "Forgot password?" tells users to ask an admin |

## Run locally

Requires Node.js 22.9 or newer and a reachable SQL Server.

```sh
npm install        # once, or after package.json changes
npm run dev        # http://localhost:3000, reloads on code changes
```

## Build and host

```sh
npm run build      # creates .output/ (the complete server)
npm start          # runs .output/server/index.mjs with .env, on PORT (default 3000)
```

To deploy, copy **`.output/`, `.env` and `package.json`** to the server (it needs Node.js but
not `node_modules` or the source) and run `npm start` there — or directly
`node --env-file=.env .output/server/index.mjs`.

Keep it running with pm2 (`pm2 start npm --name payable-control -- start`) or as a Windows
service (e.g. NSSM), and put IIS (URL Rewrite + ARR) or nginx in front for HTTPS; then set
`SESSION_COOKIE_SECURE=true`.

**Backups:** everything — users, invoices, history and the invoice PDFs — is in the one SQL
Server database, so a normal database backup is a complete backup.

## Changing the database later

Do not edit the `CREATE TABLE` statements for a database that already holds data — they only
run when a table is missing. Append a guarded change at the end of `database/schema.sql`:

```sql
IF COL_LENGTH(N'dbo.suppliers', N'website') IS NULL
  ALTER TABLE dbo.suppliers ADD website NVARCHAR(300) NULL;
```

Restart the app and it is applied once. Then run the tests below against a throwaway database.

## Tests

```sh
npm test           # unit tests (accounting rules, GST report, AI suggestions, routing)
```

The SQL Server integration tests (`src/server/finance.integration.test.ts`) check every rule
above against a real database. They create, use and **drop** the database you name, so point
them at a throwaway one:

```powershell
$env:TEST_DATABASE_URL="sqlserver://HOST;database=payable_hub_selftest;user=sa;password=...;trustServerCertificate=true"
npm test
```

On Windows, run tests from a path with an upper-case drive letter (`D:\...`); a lower-case
`d:\` working directory makes Vitest load itself twice and every suite fails with
`Cannot read properties of undefined (reading 'config')`.

## Other scripts

| Command | What it does |
| ------- | ------------ |
| `npm run lint` | Check code with ESLint |
| `npm run format` | Auto-format all code with Prettier |
