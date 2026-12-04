# Local UI redesign safety

This redesign is intentionally local-only. The ignored `apps/web/.env.local`
file overrides the browser API endpoint to `http://127.0.0.1:3000`, taking
precedence over the deployed Cloud Run URL in the developer's existing `.env`.

The local API defaults to PostgreSQL and its configured database host is local
Docker (`127.0.0.1:15432`). `PERSISTENCE_BACKEND=firestore` must not be set for
local UI work. Do not run Firebase deployment commands, Cloud Run deployments,
or production migrations from this branch.

The Knowledge Base local prototype uses browser `localStorage` only. The
optional `VITE_LOCAL_SUPERADMIN_EMAIL` setting gates its local article editor;
it grants no Firebase or API permission. The prototype does not make API,
Firestore, AI, or integration calls.
