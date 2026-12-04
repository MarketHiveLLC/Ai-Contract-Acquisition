# AI Contract Acquisition Agent

Production V1 implementation for an independent salesperson to discover, qualify, pursue, propose, and close fixed-price software and AI contracts.

## Architecture

- Client: React, Vite, TypeScript, Bootstrap
- API: Node.js and Fastify
- Data: Cloud Firestore Native in production (server-only); PostgreSQL with versioned migrations during the staged local migration
- Local runtime: Docker Compose

## Delivery guardrails

- No external communication, signed document action, or material record change occurs without explicit human confirmation.
- The internal $200/hour estimate is server-side and is excluded from client-facing views and documents.
- Abacus.AI search-term suggestions are configured for explicit superadmin requests only; they cannot alter terms without an individual add and save, and no scheduled or automatic AI call exists. Google Workspace remains disabled until server-side credentials and authorization are supplied. Curated Google Agent Search requires its search app, source patterns, server identity, and budget authorization; an explicitly selected allowlisted result may be saved directly as an editable `RESEARCHING` queue record, but never as an active pursuit or external action. See `docs/google-agent-search-setup.md`.

The SRS and embedded approved designs are the product and visual authority. See `docs/` for the implementation baseline.

## Local development

1. Copy `.env.example` to `.env` for Docker Compose, `apps/api/.env.example` to `apps/api/.env` for the API, and `apps/web/.env.example` to `apps/web/.env` for browser configuration.
2. Start PostgreSQL with `docker compose up -d postgres`. The project maps it to local port `15432` to avoid a host PostgreSQL conflict.
3. Run `pnpm --filter @contract-acquisition/api migrate`, then `pnpm --filter @contract-acquisition/api dev` and `pnpm --filter @contract-acquisition/web dev` in separate terminals.
4. Open `http://127.0.0.1:5173`.

The interface is safe to inspect without Firebase settings. To enable real sign-in and writes, configure Firebase email/password authentication, supply the browser identifiers in `apps/web/.env`, set `FIREBASE_PROJECT_ID` and `APP_OWNER_EMAIL` in `apps/api/.env`, and provide the API process authorized Firebase Admin credentials. The API only permits the configured owner email to change records. On that address’s first verified Firebase sign-in, it is provisioned as the V1 `SUPERADMIN`; no other account receives write access. Queue deletion is independently checked against the server-only `APP_SUPERADMIN_EMAILS` allowlist, which defaults to `APP_OWNER_EMAIL` when omitted.

Production persistence is moving to the existing Firestore Native database. The browser does not read or write Firestore directly: `firebase/firestore.rules` denies all client traffic, while the authenticated API will migrate each workflow through server-side repositories. See [Firestore migration](docs/firestore-migration.md).

For the controlled Cloud Run activation, use the dedicated no-key runtime identity and the Firestore backend environment described in [Cloud Run Firestore activation](docs/cloud-run-firestore-activation.md). The service is deliberately separate from the web application deployment.

## Deployed application

The production web application is available at [contract-acquisition-agent.web.app](https://contract-acquisition-agent.web.app). It calls the Firestore-backed Cloud Run API only from an explicit origin allowlist. Sign in with the configured Firebase owner account to access persisted workflows.

### Portfolio demo account

The designated Firebase account in `VITE_DEMO_ACCOUNT_EMAIL` opens an isolated portfolio demo instead of the production workspace. Its data is explicitly synthetic and is held only in `sessionStorage` for up to four hours within the current browser session. It never calls protected business APIs, writes Firestore, triggers discovery, spends an integration quota, calls Abacus.AI, or sends external communications. The account is not an owner, superadmin, or application role; direct API calls remain subject to the server-side owner and superadmin guards.

## Access model

Firebase authenticates identities; application authorization remains separate from identity storage. During migration it is retained in PostgreSQL; Firestore will store the same server-only authorization documents with append-only audit data. V1 assigns the configured owner the `SUPERADMIN` role, which includes every permission. `SALES_OWNER` and `READ_ONLY` are defined for a future multi-user release but cannot bypass the server-side owner allowlist.

For an administrator created before their first sign-in, `account_provisioning` stores only the requested email and role in `PENDING_VERIFICATION`. It binds to the actual Firebase UID only after a verified sign-in; the system never invents or guesses an identity subject.
