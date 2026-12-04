# Private-sector source register — constrained preview pilot

Status date: 2026-11-13

This register governs discovery sources. It does not authorize scraping, scheduled ingestion, account creation, bidding, outreach, or any external communication. The owner's approval on 2026-11-03 authorizes one constrained, owner-authenticated Google Agent Search source with explicit one-result-at-a-time queue intake below; source-specific terms and access controls still govern any automated use.

## Approved private-sector sources

| Source | Category | Approved access method | Evidence and data handling | Automation and cost state |
| --- | --- | --- | --- | --- |
| [DeveloperBay Marketplace](https://developerbay.com/marketplace) | Marketplace | Owner-authenticated Google Agent Search preview, limited to `https://developerbay.com/marketplace` and its listing paths, plus manual evidence capture. | Store the listing URL, source title, a short factual evidence excerpt, capture time, and only the facts the listing discloses. Treat client identity, budget, deadline, and contact details as unknown unless stated by the source. The API rejects returned URLs outside the recorded path. | **Owner-triggered queue intake.** A Basic website-search data store and search app are configured with a $10 monthly application/source ceiling. A superadmin may explicitly save one allowlisted result as an editable `RESEARCHING` record; no scheduler, bulk import, bid, or message is enabled. |
| [Catalant](https://catalant.com/for-independent-consultants/) | Marketplace | An owner-authorized consultant account may be reviewed manually; use a platform-permitted notification or export only when available. | Capture the authorized account/source reference and factual brief evidence. Missing client, budget, deadline, and contact facts remain unknown. | **Account-only manual review.** No crawler, credential storage, bid, or message is enabled. Record terms, account authority, and any export permission before adding it to Settings. |
| [Legate](https://www.asklegate.co/for-consultants) | Marketplace by default; subcontract only where a firm requests independently delivered work | An owner-authorized consultant account may be reviewed manually; use a permitted export only after confirmation. | Retain the brief URL or account reference and factual evidence. Accept only independently delivered, outcome-based scopes; keep ambiguous work in review. | **Account-only manual review.** Its [terms](https://www.asklegate.co/terms) prohibit scraping and collection of platform data. No crawler, bid, message, or automated export is enabled. |
| [LinkedIn](https://www.linkedin.com/) | Manual prospect and company research | A salesperson may conduct human-led research in an authorized account, then manually record factual, permitted evidence in this application. | Do not collect profiles in bulk, automate the browser, export platform data, or treat a LinkedIn post as verified contract availability. A manually recorded lead remains in review until independent source evidence supports it. | **Manual-only by enforced application policy.** LinkedIn cannot be configured as Google Agent Search, an API connector, a crawler, or a scheduled source. No message, connection request, or other outreach is performed by the application. |
| [SAP Ariba Discovery](https://www.sap.com/products/spend-management/ariba-login.html) | Private RFP and supplier-network opportunities | Register and accept the applicable network terms, then review matched leads and buyer opportunities from an authorized supplier account. SAP describes Discovery as a buyer-supplier matchmaking service; it is not a public website crawl target. | Store only a platform-permitted account reference or export plus factual brief evidence. Confirm the buyer, scope, contract model, deadline, budget, and jurisdiction individually. | **Account-only manual review.** No credential storage, browser automation, scraping, API access, bid, or message is enabled. Add it to Settings only after the supplier account is authorized. |
| [Coupa Supplier Portal](https://supplier.coupahost.com/) | Direct-private buyer invitation / supplier relationship | An owner-authorized supplier account may receive and review buyer-authorized invitations and supplier relationship information. It is not an open opportunity index. | Preserve the invitation or platform reference and factual scope evidence. Do not infer contract availability or buyer approval from a portal registration alone. | **Account-only manual review.** No automated account access, crawler, export, bid, or message is enabled. |
| [Anglo American Ariba Discovery path](https://www.angloamerican.com/suppliers/tools-for-suppliers/ariba-discovery) | Direct-private, private RFP | Anglo American publishes SAP Ariba Discovery as its supplier opportunity route. Use it only through an authorized Ariba supplier account. | Verify the specific event or matched lead inside the authorized platform before creating a review record. The public information page itself is not proof of an open technology opportunity. | **Account-only manual review.** No crawler or scheduled search; the source currently advertises no upcoming public events. |

Manual records from this source must be marked as marketplace opportunities. They remain in `RESEARCHING` if the budget, milestone structure, capability fit, source adequacy, or other qualification facts are unresolved. They cannot enter the pipeline without an explicit human approval action.

## Candidate sources — not enabled

| Source | Category | Proposed access method | Current block | Status |
| --- | --- | --- | --- | --- |
| [Freelancer Developer](https://developer.freelancer.com/) | Marketplace | Official API only, subject to platform approval and terms. | Server-side, **read-only** listing and listing-detail code is prepared behind a non-registered route and two deliberate activation flags. It never bids, creates or manages projects, milestones, contests, or messages. The client secret and access token are stored in Google Secret Manager but are not bound to Cloud Run. | `PREPARED_DISABLED` — app approval, source-specific cost ceiling, Cloud Run secret binding, and explicit owner authorization are still required. |
| Workana | Marketplace | Manual account-based review only after source terms are recorded. | No authorized API or collection method has been verified for this application. | `PROPOSED` |
| Contra | Marketplace | Manual review only after source terms are recorded. | No authorized API or collection method has been verified for this application. | `PROPOSED` |
| Direct company procurement pages | Direct private / private RFP | Curated, owner-approved domain list, Google Agent Search preview, and human evidence capture. | Add a **specific** public HTTPS path, terms/access evidence, and source-specific cost ceiling in **Settings → Discovery plan**. Only a Google Agent Search source may be marked `APPROVED_FOR_PREVIEW`; a superadmin may then explicitly save one allowlisted result as an editable researching record. No generic corporate-RFP domain is treated as approval. | `PROPOSED` — no eligible, public corporate RFP path has yet been supplied or verified. |

## Explicitly excluded marketplace

| Source | Decision | Enforcement |
| --- | --- | --- |
| Upwork | Not part of this application's discovery strategy. | Upwork does not appear in source templates or candidate plans. The API rejects an Upwork provider name or URL for both discovery intake and discovery-plan configuration. |

## Organization verification — not an opportunity source

| Source | Coverage | Permitted future use | Current state |
| --- | --- | --- | --- |
| [Companies House](https://developer.company-information.service.gov.uk/get-started) | United Kingdom | Reviewable organization/legal-entity verification after a lead or client exists. | Disabled until a server-side API key, retention policy, and connector tests are approved. |
| [OpenCorporates](https://api.opencorporates.com/documentation/API-Reference) | Global | Reviewable organization verification and provenance after a lead or client exists. | Disabled until a server-side API key, permitted plan, retention policy, and connector tests are approved. |

## Excluded sources and work

Do not enable platforms or listings whose primary model is staffing, staff augmentation, recruitment, contract-to-hire, named-resource placement, or buyer-supervised capacity work. A listing that is ambiguous must be held for human review, never presumed eligible.

## Enabling an automated source

Before a source moves to `APPROVED` for scheduled discovery, record the approved domain/application, terms link and permissions, connection owner, minimal fields, retention, quota, monthly cost ceiling, error/retry behavior, deduplication key, and revocation procedure. The app must remain manual-only until those controls are in place. An authorized account or API source cannot be marked `APPROVED_FOR_PREVIEW`; that state is reserved for a controlled Google Agent Search website source.
