# Freelancer discovery connector — prepared, disabled

Status: **prepared but disabled**. This document is an activation runbook, not permission to activate the provider.

## What is implemented

- A server-only, read-only client for the official active-project and single-project endpoints.
- Normalization of source facts: title, exact source URL, listing status, currency, budget range, publication/update timestamps, fixed-vs-hourly type, technology relevance, and staffing risk.
- A future owner-only preview route pair:
  - `GET /v1/discovery/freelancer/listings`
  - `GET /v1/discovery/freelancer/listings/:projectId`
- No route creates a CRM record. A human must use the existing evidence-first discovery intake before an opportunity exists in the queue.
- Each future response includes a non-persisted review draft with the exact source URL and evidence excerpt. It deliberately leaves client identity and contact details unknown and cannot create an opportunity by itself.
- The future listing endpoint exposes only candidates that are active, updated within 30 days, fixed-price, target-service related, non-staffing, and not demonstrably below the current contract-value threshold. It reports evaluated/excluded counts, never creates a record, and still requires human review. Foreign currency values, client identity, scope, milestones, capability fit, and decision-maker access remain explicit review items.

## Disabled controls

The route-registration call in `apps/api/src/app.ts` remains commented out. The connector also fails closed unless both of the following server-only flags are deliberately set to `true` after approval:

```text
FREELANCER_PLATFORM_APPROVED=true
FREELANCER_DISCOVERY_ENABLED=true
```

No deployment currently sets either flag or binds either Freelancer secret. As a result, the production API cannot read a credential, call Freelancer, expose a discovery route, create an opportunity, bid, post a project, alter milestones, or send a message.

## Required activation checklist

1. Confirm the Freelancer app is approved and its permitted API use and pricing are documented.
2. Confirm that use of the active-project and detail endpoints is permitted by the platform terms and account plan.
3. Record Freelancer in the discovery plan with an explicit monthly cost ceiling and terms reference.
4. Grant only the Cloud Run runtime service account `roles/secretmanager.secretAccessor` on the two Freelancer secrets; do not copy secret values into environment files or browser configuration.
5. Bind the current secret versions to `FREELANCER_CLIENT_SECRET` and `FREELANCER_ACCESS_TOKEN` on Cloud Run.
6. Review the OAuth redirect URI and activate a server-side callback before token renewal is needed.
7. Uncomment the route registrar in `apps/api/src/app.ts`, set both activation flags, deploy, and execute a one-page manual preview smoke test.
8. Verify that the preview returns no hourly or staffing work, imports nothing automatically, and preserves a source URL and evidence before any human-created queue record.
9. Add monitoring for failures and quotas. Scheduling remains a separate, explicit authorization.

## Secret inventory

The project currently has these user-created Secret Manager resources:

- `projects/1015077809565/secrets/Freelancer_Secret_Key`
- `projects/1015077809565/secrets/Freelancer_Access_Token`

The source code refers only to neutral server environment names; it contains no secret value or Secret Manager resource path.
