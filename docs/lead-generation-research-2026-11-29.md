# Lead generation research — 2026-11-29

## Current limitation

The existing Google Agent Search basic website data store was configured for DeveloperBay marketplace paths. The application also restricts results to source paths approved in its discovery policy. Adding a term or an application source alone will not index another site. Google documents that basic website search can include up to 50 URL patterns, and uses Google's existing search index rather than promising complete or current listings:

- https://docs.cloud.google.com/generative-ai-app-builder/docs/prepare-data
- https://docs.cloud.google.com/generative-ai-app-builder/docs/create-datastore-ingest

Verify the current cloud data-store configuration before modifying it. Adding an included path and recording a source policy are separate actions; neither establishes that the data is genuine, current, or authorized for collection. Review source-specific terms and Google indexing coverage; retain the existing overall and per-source cost ceilings. The existing application ceiling is a policy setting, not independently verified billing enforcement. Evaluate actual Google billing and implement usage enforcement before introducing recurring search or claiming a hard spend cap.

## Sources for manual review

| Source | Value | Limitations and collection |
| --- | --- | --- |
| https://wantbuilt.com/en/requests | Public requests for software, AI and related work. | Real posts are mixed with clearly labeled example briefs that have no real requester. Many requests may not meet the value floor. Applications require an account. The terms at https://wantbuilt.com/en/terms prohibit scraping restricted data; verify what automated collection is permitted before enabling it. |
| https://www.rightfirms.co/find-work | Public descriptions of agency project opportunities. | Full details require a company account and the feed contains government work. Review issuer, scope and eligibility manually. Its https://www.rightfirms.co/terms-and-conditions restrict certain automated activity; establish permission and applicable usage rules before any automated collection. |
| https://developerbay.com/marketplace | Existing public software project source. | Verify whether each opportunity remains open and whether its value and scope meet qualification. |
| https://catalant.com/for-independent-consultants/ | Higher-value consulting and implementation partner channel. | Account and relevant permissions required. Treat staffing or named-resource engagements as excluded. |
| https://www.sap.com/products/spend-management/ariba-login.html | Private buyer supplier network. | Authorized supplier account and buyer opportunities required. Exclude government solicitations; verify account access and source terms. |

The Work Free page found in research showed numerous listings describing themselves as staging with dates in the past. It was not added as a usable source: do not treat those listings as genuine current contracts without independent verification.

## Other lead generation channels

1. Approved partner and agency networks: manually record referrals and subcontract requests from consulting firms, software integrators, accountants and managed-service providers. Validate project ownership and fixed-price deliverables.
2. Existing clients and referral partners: review inbound Gmail messages through an authorized, read-only integration when connected, and convert relevant referrals with attribution. Do not send outreach automatically.
3. Local chambers of commerce, industry associations, and private-business procurement notices: research public notices and event directories. A business listing or expression of interest is a prospect, not a verified open contract. Verify the specific organization and opportunity before intake.
4. Community forums: research software requests and small-business communities manually. LinkedIn prohibits scraping under its user agreement (https://www.linkedin.com/legal/user-agreement). Reddit's data API terms (https://redditinc.com/policies/data-api-terms) require registration and state that commercial use requires a separate agreement. Do not automate these sources without the necessary rights and approved access.

## Next implementation slice

1. Verify the live Google website data-store patterns and current discovery policy without mutating either.
2. Identify specific private-sector source paths that permit the intended automated use and contain genuine project listings. Confirm source costs and any account permissions.
3. Add eligible paths to the existing Google data store and matching application policy; keep public and restricted data separate. Test a small on-demand search and report actual returned domains and evidence.
4. If an authorized site offers no suitable feed, implement a dedicated bounded connector that honors access rules and robots directives, rate limits requests, prevents SSRF and redirects to unapproved hosts, validates freshness and provenance, detects duplicates, rejects synthetic listings and government/staffing work, and clearly marks unknown budgets.
5. Keep prospects distinct from verified open opportunities. Send no messages and do not approve pursuits without a human decision.

## Local implementation in progress

The local API now has a source-specific WantBuilt verifier and a Firestore transactional reservation ledger for Google Search query costs. The verifier checks an exact HTTPS request-detail path, obtains the source page without following redirects, bounds response size and time, and requires visible `Open for applications`, `Community post`, and a nonempty requester. It rejects unrecognized or unavailable source pages. This establishes a displayed requester and source status, not identity verification or commercial qualification. The request intake path is fail-closed for sources without an implemented verifier. Automated access to WantBuilt's public request pages was checked against its robots.txt on 2026-11-29; access rules and terms must be revisited as they change.

The query ledger reserves $0.004 per query against a maximum $10 allowance, without assuming free credits. Each Pacific-time month requires a verified starting baseline, and searches are blocked when it is absent. This is **not** a hard cap on total Google charges: index storage, other applications, taxes, direct Google requests, price changes, and billing adjustments are outside its observation. Google budgets are alerts and do not themselves stop charges. Before release, determine the billing scope and reliable baseline, test concurrent reservations with the Firestore emulator, implement source-specific verification for existing DeveloperBay results, and test the actual source policies and live queue without fabricated opportunities. The current local code has not been deployed; deploying it now would block existing DeveloperBay saves and search until a budget baseline is provisioned.
