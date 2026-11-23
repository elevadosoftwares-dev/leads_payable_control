# Payable Control

Supplier invoices, approvals, payments, GST and expense reporting for the Leads finance team.
Self-hosted: one Node.js process and a Microsoft SQL Server database. No cloud services are
needed, except OpenAI if you use the optional "Read PDF with AI" autofill.

## Stack

| Layer     | Technology                                                                    |
| --------- | ----------------------------------------------------------------------------- |
| Framework | TanStack Start — React 19 with server-side rendering and **server functions** |
| UI        | TypeScript, Tailwind CSS v4, shadcn/ui (Radix), lucide icons, recharts, sonner |
| Data (UI) | TanStack Query (caching), TanStack Router (file-based routes)                 |
| Database  | Microsoft SQL Server via the `mssql` driver                                   |
| Auth      | Own login: scrypt-hashed passwords + HTTP-only session cookie                 |
| AI        | OpenAI Responses API (optional) via the Vercel AI SDK                         |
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

## Files

| Path | Purpose |
| ---- | ------- |
| `database/schema.sql` | SQL Server tables, constraints and trigger; applied automatically at startup |
| `src/server/db.server.ts` | Parses `DATABASE_URL`, connection pool, auto-creates the DB and applies the schema |
| `src/server/auth.server.ts`, `crypto.server.ts` | Sessions (cookie + `dbo.sessions`), password hashing |
| `src/server/finance.server.ts` | Suppliers, invoices, approvals, payments, owners, PDFs (SQL + access rules) |
| `src/lib/auth-middleware.ts` | `requireAuth` / `requireAdmin` guards for server functions |
| `src/lib/auth.functions.ts` | `signIn`, `signOut`, `getSession`, `needsSetup`, `createFirstAdmin` |
| `src/lib/admin.functions.ts` | Users: list, create, delete, change role (admin only) |
| `src/lib/finance.functions.ts` | Server functions the pages call for all finance data |
| `src/lib/invoice-ai.*`, `src/lib/ai/` | PDF autofill through OpenAI |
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
| `OPENAI_API_KEY` (optional) | Enables "Read PDF with AI" |
| `OPENAI_MODEL` (optional) | Model for PDF reading (default `gpt-4.1-mini`; must accept PDF input) |

## Run locally

Requires Node.js 22 or newer and a reachable SQL Server.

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
