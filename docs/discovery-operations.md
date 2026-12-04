# Private-sector discovery operations

## Approved scope

Discovery is limited to global private-sector software, AI, automation, and technology project opportunities. The initial English-language priority markets are the United States, Canada, United Kingdom, Ireland, Australia, and New Zealand. Government work is out of scope and must not be collected, ranked, or surfaced.

Eligible work must be independently deliverable as a fixed-price, milestone-based project. Staffing, staff augmentation, recruitment, contract-to-hire, named-resource assignments, buyer-supervised capacity work, resale, and unsupported services are excluded or held for human review when ambiguous.

The minimum eligible value is the owner-controlled qualification policy threshold, initially $15,000. Discovery should favor $25,000–$250,000 opportunities but may retain higher-value opportunities. A missing budget is an unknown fact, not an estimated value.

## Capability taxonomy

1. AI workflow and business-process automation
2. Custom software and web application development
3. AI agents, assistants, and enterprise chatbots
4. Systems integration and API development
5. Cloud application development and modernization
6. Data engineering, ETL, and database integration
7. Business-intelligence and analytics dashboards
8. Intelligent document processing and automation
9. Legacy software modernization and migration
10. AI implementation consulting and solution architecture

These categories are search inputs, not automatic proof of delivery capability. Qualification must continue to check the approved skills, capacity, and evidence for each opportunity.

## Search profile

Initial searches combine the approved categories with source-specific versions of these concepts:

- Custom software development project; seeking software development partner; enterprise application development RFP; business application modernization; internal software development project.
- AI automation implementation; enterprise AI integration partner; AI agent development project; business workflow automation; intelligent document processing implementation.
- Google Cloud application development; cloud migration implementation project; data engineering consulting project; enterprise data integration; business-intelligence dashboard development.
- Private software development RFP; seeking technology implementation vendor; request for proposal AI solution; fixed-price software project; milestone-based technology development.
- Software implementation delivery partner; technology development subcontract; consulting agency software delivery partner; AI implementation subcontractor.

Queries should favor a publication/update age of 30 days or less and deadlines at least 10 business days away. They must not claim a budget, deadline, client identity, or contact detail that the source does not support.

The owner-only **Settings → Search profile** control seeds these 24 terms as the default profile. The superadmin may add, edit, enable, disable, or remove terms; may explicitly clear the profile; and may restore the original 24-term baseline. Every action creates a new immutable profile version and audit event. An empty profile pauses profile-driven discovery but does not delete historic versions or disable direct manual research. Saving a profile never runs a search, starts a schedule, queries a website, or creates an opportunity.

When separately configured, Abacus.AI may return up to eight structured term suggestions from the active term list and an optional owner-provided focus. The workflow is disabled by default and requires a server-only RouteLLM key plus an explicit enable flag. It sends no contact, opportunity, client, internal-rate, or credential data. Suggestions are schema-validated, deduplicated, retained only as execution metadata, and must be individually added and then explicitly saved by the superadmin before they enter the active profile.

## Source authorization register

No source is enabled merely because it appears in a search result. Before ingestion, record the following for each domain, marketplace, RFP platform, partner network, or company source:

The current shortlist, source status, and manual-pilot limits are maintained in [the private-sector source register](./private-source-register.md).

| Field | Required control |
| --- | --- |
| Source name, domain, and category | Must map to referral, direct-private, private-RFP, marketplace, or subcontract priority. |
| Access method | Official API, approved export, owner-authorized website search, or human manual entry. |
| Terms and access evidence | Link to applicable terms, API permissions, account authorization, and collection restrictions. |
| Cost/quota | Document known charges, rate limits, and a disabled-by-default cost ceiling. |
| Fields and evidence | Identify what is collected, source URL, immutable excerpt, source ID, freshness, and deadline evidence. |
| Review owner and status | `PROPOSED`, `APPROVED`, `DISABLED`, or `REVOKED`; no scheduled run for any state other than approved. |
| Jurisdiction and outreach notes | Preserve applicable privacy and outreach constraints; collection does not authorize outreach. |

## Execution controls

- Manual discovery is available now and writes evidence-backed records through the authenticated API.
- The Opportunity Queue supports an owner-triggered **broader discovery** preview with an expandable checklist of every active profile term. The salesperson may select any number; the client sends them in controlled five-term requests, shows progress, and merges/deduplicates the results. Each selected term is an explicit, on-demand source query. The preview permits missing budgets, scopes, contacts, and delivery facts to remain candidate unknowns; these are not silently rejected or treated as qualified. Before any preview result is returned, the server compares its canonical source URL with the immutable evidence URLs of saved queue records and retained removal records, then suppresses matches. URL fragments and common tracking parameters do not bypass this guard; the UI reports how many existing records were hidden. A superadmin may explicitly choose **Add to opportunity queue** for an allowlisted result: the server records immutable listing evidence, source metadata, source type, and all unavailable facts as unverified, then creates an editable `RESEARCHING` CRM record immediately. It does not schedule, bulk-import, or automatically save a result.

- Only a superadmin may choose **Delete** on an unpursued queue record and confirm the decision in the UI. The server independently enforces the `APP_SUPERADMIN_EMAILS` allowlist (falling back to the V1 owner), so the browser control cannot grant this privilege. This is an audit-preserving removal: the record disappears from operational Queue, CRM, dashboard, and pipeline views, but its captured evidence and removal audit event remain retained. Opportunities with a sales pipeline record cannot be removed; close or withdraw that pursuit through the pipeline instead. Retained removal records continue to prevent the same source listing from being presented as a new discovery candidate.
- Approved manual-review channels are DeveloperBay public listings plus owner-authorized Catalant and Legate account review. Catalant and Legate are never crawled. Legate account use must respect its platform terms, including its prohibition on scraping and collecting platform data. Account-only briefs remain marketplace work by default; classify an agency/consultancy request as a subcontract only where it seeks independently delivered project outcomes.
- LinkedIn is **manual research only**. The server rejects any plan that tries to treat it as Google Agent Search, an official API, an automated browser workflow, or an approved preview source. A user may enter independently verified facts from permitted human research, but the system must not scrape profiles, bulk collect content, export data, send messages, or schedule LinkedIn discovery.
- Upwork is explicitly out of scope. The API rejects its provider name and URLs, including hand-written requests, so it cannot be reintroduced through a browser form or connector configuration.
- Google Workspace is reserved for read-only inbound referral/direct-lead review after separate owner OAuth authorization and encrypted token storage are in place. It cannot send, modify, or delete mail. Companies House and OpenCorporates are optional organization-verification services after a client/lead is recorded, never discovery feeds.
- The initial account-only procurement shortlist is SAP Ariba Discovery, Coupa Supplier Portal, and Anglo American's published Ariba Discovery route. These are purposefully not part of the Google Agent Search data store: each requires a registered, owner-authorized supplier account and its own platform terms. The application may later accept a platform-permitted notification or export after a separate source-specific approval; it must never crawl, automate the browser, bid, or message through those platforms.
- A discovery that passes deterministic qualification is stored with review state `NEW`; it creates no pursuit, task, proposal, outreach, or external change. An owner may record `RESEARCHING`, `NURTURE`, or `REJECTED` (with a required rejection reason), and must explicitly approve it with a first pipeline action before it becomes `QUALIFIED` and receives a pursuit. Every review decision, approval, and initial stage transition is audited.
- Automatic discovery remains disabled until approved sources, credentials, quotas, and cost controls are present. The owner-only **Discovery plan** in Settings records an auditable, versioned source plan, intended twice-daily cadence, and cost ceiling, but is intentionally manual-only: saving a plan cannot activate a scheduler, crawler, or external query.
- The intended schedule is twice daily, with idempotent source cursors, retries, error tracking, duplicate prevention, and last-searched/last-verified timestamps.
- Every result requires human review before active pursuit approval, outreach, proposal, signature, or any external communication. Queue intake itself is an owner-triggered internal save, not an approval to pursue.
- The authoritative record stays in Firestore. AI may extract, summarize, classify, and recommend, but it cannot fabricate facts or initiate external actions.
