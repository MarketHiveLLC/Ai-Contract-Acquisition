# Google Agent Search: private-source discovery setup

Google's Custom Search JSON API cannot be used as a new integration: Google has closed it to new customers and plans to end it for existing customers on January 1, 2027. This application therefore uses **Google Agent Search** (also shown as *AI Applications* and formerly *Vertex AI Search*) for a curated, private-sector source set.

The connector is intentionally owner-triggered and source-constrained. A query returns untrusted source material. A superadmin may explicitly select one allowlisted result to create an editable `RESEARCHING` CRM record with source evidence retained and unavailable facts marked unverified. It does not bulk-import, send outreach, or modify an external resource.

## Owner decisions before activation

1. Select the existing `contract-acquisition-agent` Google Cloud project, unless a separate project is explicitly preferred.
2. Supply the initial private-sector website patterns. Start with 10–20 permitted RFP, marketplace, subcontractor, and industry-association sources. Government and staffing sources are prohibited by this application.
3. Approve the expected search and indexing budget. Do not enable advanced website indexing for third-party sources: it requires domain ownership verification and can incur additional cost.
4. Decide whether results may be refreshed on a schedule. The initial recommendation is manual preview only, followed by a small, explicitly approved schedule after quality and costs are observed.

## Google Cloud console procedure

1. In the selected Google Cloud project, enable the **Discovery Engine API** (`discoveryengine.googleapis.com`).
2. Open **AI Applications** / **Agent Search** and create a website data store using **Basic website search**.
3. Add only approved URL patterns under *Sites to include*. Use exclusion patterns for dynamic search pages, member-only paths, government sites, and staffing pages. Basic website search supports up to 50 included and 50 excluded patterns.
4. Create a search app attached to that data store. Record the generated search app/engine ID.
5. Create or select a dedicated server service account. Grant only the minimum Agent Search/Discovery Engine role necessary to query that search app. Do not place its key in the repository or browser configuration.
6. For local development, provide the service-account file only through `GOOGLE_APPLICATION_CREDENTIALS`. For Cloud Run, use a workload identity and set `GOOGLE_AGENT_SEARCH_USE_APPLICATION_DEFAULT_CREDENTIALS=true`; no key file is needed.
7. Set these API-server environment variables and restart the API:

```dotenv
GOOGLE_AGENT_SEARCH_PROJECT_ID=contract-acquisition-agent
GOOGLE_AGENT_SEARCH_LOCATION=global
GOOGLE_AGENT_SEARCH_APP_ID=your-search-app-id
GOOGLE_AGENT_SEARCH_USE_APPLICATION_DEFAULT_CREDENTIALS=true
```

The Settings screen will report **READY FOR PREVIEW** only after the project, app ID, and one server credential source are present. It never exposes the credential value or path. In addition, record at least one HTTPS source plan as **Approved for preview** with a terms URL and per-source cost ceiling. The API filters preview URLs against those approved patterns as a defense-in-depth control.

## Application behavior

- `POST /v1/discovery/google-agent-search/preview` is owner-authenticated, validates query length and page size, times out after 10 seconds, and returns at most 25 sanitized HTTP(S) results.
- `POST /v1/discovery/google-agent-search/save` is owner-authenticated and accepts only a currently allowlisted result. It derives the approved source from the URL, retains the title/snippet/URL as immutable evidence, marks missing client and commercial facts as unverified, deduplicates the record, and creates an editable `RESEARCHING` record. It cannot create a pursuit.
- Results are not trusted instructions. An active pursuit, outreach, proposal, signature, or external communication still requires the applicable human approval and evidence controls.
- Provider outages, missing credentials, and authorization failures return clear errors and never block manual CRM work.
- The browser never receives a Google service-account credential, access token, or search API secret.

## Activation checklist

- [ ] Approved source patterns and exclusions recorded in Settings → Discovery plan, including terms and cost ceilings.
- [ ] Search app created in the approved project.
- [x] Discovery Engine API enabled in `contract-acquisition-agent`.
- [x] Least-privilege server identity configured with the Discovery Engine Viewer role and no downloadable key.
- [ ] Budget and refresh frequency approved.
- [ ] One manual preview query verified.
- [ ] Confirm that a saved result appears as an editable `RESEARCHING` record and that absent facts remain unverified.

## Current verified status — 2026-11-03

The `contract-acquisition-agent` Google Cloud project now has a Basic website
data store named `approved-private-opportunities`, restricted to the
`developerbay.com/marketplace` landing page and its listing paths, and the
`private-opportunity-search` search engine. Discovery Engine API is enabled. Cloud Run uses its workload identity
(`ca-agent-runtime@contract-acquisition-agent.iam.gserviceaccount.com`) with
the read-only Discovery Engine Viewer role; no downloadable credential exists.

The deployed API reports Google Agent Search as `READY_FOR_PREVIEW`, and an
owner-authenticated preview request completed successfully. The initial index
returned no results immediately after the site was added; website indexing is
asynchronous. This is not treated as evidence of an empty marketplace. A
record is created only when a superadmin explicitly saves a returned,
allowlisted listing to the queue; the record remains `RESEARCHING`.

The service remains manual-only: no scheduler, bulk CRM import, external
outreach, bid, or message is enabled. The Settings policy sets a $10 overall
and DeveloperBay-source monthly ceiling. Add future corporate RFP paths only
after recording each specific path, terms/access evidence, and cost ceiling.
