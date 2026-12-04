# Local UI redesign report

## Scope and isolation

This work was performed on the local `ui-redesign-local` branch. The ignored
`apps/web/.env.local` override points the UI at `http://127.0.0.1:3000`; it
does not use the deployed Cloud Run API. The local Knowledge Base prototype
uses browser `localStorage` only. No Firebase deployment, hosting deployment,
Cloud Run deployment, rules update, production migration, external AI request,
or production data write was performed. Existing migrations `010` through
`013` were applied only to the isolated local Docker PostgreSQL database to
restore its missing schema.

## Implemented local UI changes

- Applied the supplied official AI Contract Acquisition Agent logo and a navy,
  teal, cyan design system to the global navigation and header.
- Improved responsive navigation, card, table, form, focus, tooltip, loading,
  empty, error, confirmation, and local-only status patterns.
- Added reusable accessible `InfoTooltip` and `CollapsibleSection` components.
- Reworked Opportunity Detail into dedicated overview, research/evidence,
  qualification/scoring, next-action, and activity/history sections.
- Moved Referral Intake, discovered-opportunity, and Proposal Workspace editing
  tools out of narrow side panels into full-width sections.
- Added Knowledge Base navigation, searchable category/lifecycle library,
  article reader, manual Markdown editor, local revision history, and the
  `Draft → In Review → Published → Archived` lifecycle. Publication and
  archival require an explicit local-superadmin confirmation.

## Deliberate local-only limits

- Knowledge Base articles are browser-local, not server-persisted. The local
  superadmin gate is a UI safety gate and is not a substitute for server-side
  authorization.
- The Abacus.AI writer is shown as unavailable. No request is made and no
  successful AI result is simulated.
- Existing Opportunity Detail research still uses the established combined
  server requalification operation. Splitting it into separately persisted
  **Save Evidence** and **Run Qualification** API operations requires a
  follow-up backend migration and server-side authorization review before any
  production release.
- The supplied mockups remain the visual comparison baseline. Authenticated
  full-data screenshots were not captured because this safe local preview did
  not sign into Firebase or production data.
- Google Agent Search remains disabled locally. The queue now presents missing
  approved-source, cost-ceiling, or credential prerequisites as an unavailable
  setup state rather than attempting a billable external query.

## Verification

- `pnpm test`: 72 API tests passed; 6 web tests passed; 3 API integration tests
  intentionally skipped.
- `pnpm build`: API TypeScript build and web production Vite build passed.
- `pnpm lint`: API and web TypeScript lint checks passed.
- Local browser smoke check ran at `http://127.0.0.1:5174/` using the isolated
  browser override. It confirmed sidebar navigation, the new logo, Knowledge
  Base route, Referral Intake structure, form labels, and information-tooltip
  keyboard controls. The server was stopped after the check.
