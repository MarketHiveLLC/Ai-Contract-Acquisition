# Firestore migration plan

## Decision

The production system of record will move from the SRS-prescribed PostgreSQL-compatible relational database to the existing **Cloud Firestore Native** database in the `contract-acquisition-agent` project. This is a user-approved cost-control exception to SRS sections 1.5 and 2.1.

The existing database is `default`, Native mode, in the `nam5` US multi-region. Its location is already fixed, so the earlier `us-west1` proposal is superseded. A second database will not be created solely to change locations.

Firestore is not exposed to the browser. The Fastify API remains the authority for authentication, authorization, validation, qualification, score calculation, controlled transitions, audit history, and integration credentials. `firebase/firestore.rules` denies all direct client reads and writes; those rules were published to the `contract-acquisition-agent` project on 2026-11-03.

## Phased migration

1. **Foundation (complete):** establish the server-only Firebase Admin boundary, configuration readiness, and deny-by-default Firestore rules. The rules are published to the existing `default` Native Firestore database in `nam5` and continue to reject all direct browser reads and writes.
2. **Shared model:** add Firestore repositories and deterministic document serializers for `appUsers`, `configuration`, `clients`, `contacts`, `sourceRecords`, `opportunities`, `qualifications`, `scorecards`, `pursuits`, `tasks`, `activities`, and `auditEvents`.
3. **Write paths (repository layer complete):** referral intake and manual discovery now have Firestore transaction repositories. Each creation workflow writes source evidence, business records, score/qualification results, and audit history together. A qualified discovery remains a `NEW` review record; only a separate, explicit owner approval transaction creates its pursuit and first stage transition. The API can select these repositories only when `PERSISTENCE_BACKEND=firestore`; it otherwise preserves the PostgreSQL default.
4. **Read paths (projection layer complete):** Today, opportunity queue/detail, client profile, and pipeline now have Firestore projection repositories. The initial V1 queries use bounded collection reads and only direct document joins, avoiding speculative composite indexes while data volume is small. Before raising collection bounds or enabling scheduled ingestion, replace those projections with documented cursor queries and deploy only the required composite indexes.
5. **Operational writes (repository layer complete):** contacts, internal notes, tasks, controlled stage transitions, proposals, versions, and signed-contract records now have Firestore transaction repositories. Proposal list projections intentionally omit `internalHours` and all internal estimating values. Integration cursors, retries, and AI execution review records remain in the next migration slice.
6. **Controlled API cutover (repository support complete; live activation pending):** all current V1 API reads and operational writes can use Firestore when `PERSISTENCE_BACKEND=firestore`. An absent or invalid Firestore server credential fails closed with a 503 response. PostgreSQL remains the default. Before enabling the switch in any deployed environment, grant the deployment identity narrowly scoped Firestore access, validate authenticated end-to-end flows, then run an idempotent server-side migration with counts and checksums and a short read-only verification window. Remove PostgreSQL only after workflows, backups, and recovery drills pass.

No production records are copied by browser code. No PostgreSQL data is deleted during this work.

## Document layout and integrity

Top-level collections retain stable UUID document IDs and UTC ISO-8601 timestamps. Collections are deliberately denormalized only for immutable display snapshots; the canonical IDs remain on every relationship.

| Collection | Canonical relationship fields | Notes |
| --- | --- | --- |
| `appUsers`, `configuration` | `firebaseUid`, `ownerEmail`, `policyVersion` | One V1 owner; policy versions are append-only. |
| `clients`, `contacts`, `referrals` | `clientId`, `contactId`, `referrerId` | Preserve referral attribution and relationship history. |
| `sourceRecords`, `opportunities` | `sourceRecordId`, `clientId`, `dedupeKey` | Evidence is retained before an opportunity can progress. |
| `qualifications`, `scorecards` | `opportunityId`, `policyVersion`, `scoringVersion` | Facts, derived values, inferences, and overrides remain distinct. |
| `pursuits`, `tasks`, `activities` | `opportunityId`, `pursuitId` | Stage changes and task completion write audit events atomically. |
| `proposals`, `proposalVersions`, `contracts` | `pursuitId`, `proposalId` | Client views/exports omit internal estimating fields. |
| `integrationConnections`, `syncRuns`, `aiExecutions`, `auditEvents` | `provider`, `externalId`, `actorId` | Secrets stay outside Firestore; idempotency keys prevent duplicate work. |

## Operational controls

- Use Firebase Admin Application Default Credentials on Cloud Run. The dedicated runtime identity is `ca-agent-runtime@contract-acquisition-agent.iam.gserviceaccount.com`; it has `roles/datastore.user`, `roles/firebaseauth.viewer`, and the read-only `roles/discoveryengine.viewer` required for the owner-authenticated Agent Search preview. It has no user-managed key.
- Keep `PERSISTENCE_BACKEND=postgres` until the deployment identity can authenticate to Firestore. Set `PERSISTENCE_BACKEND=firestore` and `FIREBASE_ADMIN_USE_APPLICATION_DEFAULT_CREDENTIALS=true` only on a server runtime with that identity; never place an Admin credential in the web bundle or a checked-in environment file.
- Contact-point idempotency documents use SHA-256 identifiers, so email addresses and phone numbers are not placed in Firestore document paths.
- Use Firestore transactions for read-then-write integrity checks and batched writes for bounded, independent record sets.
- Maintain idempotency documents keyed by provider and external event ID before processing a sync event.
- The deny-by-default rules are deployed. Do not deploy a permissive browser rule as a workaround: Firebase Admin requests from the API intentionally bypass these rules, while the browser must remain denied.
- Enable scheduled backups only after confirming the Firestore edition/location pricing and recovery-point objective. Export or backup cost is not assumed to be free.
