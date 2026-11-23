<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- Roles live in public.user_roles; approvals and owner-masterlist changes are admin-only, while authenticated users may update only payment amount/date on approved invoices, enforced by RLS and a database trigger. User create/delete uses admin-checked server functions; public signup stays disabled.
- Accounting uses database-calculated GST and payment status, immutable approval audit rows, and authenticated validated supplier/invoice writes to preserve shared accounting rules.
- Finance forms, reports and exports live in focused modules beside the shared invoice helpers; Excel exports are generated on demand in the browser to keep server bundles small.
- GST table and Excel export share a browser-safe column/value mapping so the template stays consistent without changing invoice records.
- Store invoice PDFs in private storage with user-prefixed paths and short-lived signed links; masterlist references retain invoice name snapshots so deletion preserves historical records.
- PDF AI extraction uses authenticated server functions and request-local gateway helpers; reviewed suggestions update only unsaved invoice fields so existing approval and payment rules remain authoritative.
