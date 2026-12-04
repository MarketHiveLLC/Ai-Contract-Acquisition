import type { DiscoverySourcePlan } from '../../lib/api.js'

export type SourcePlanTemplate = {
  label: string
  detail: string
  create: () => DiscoverySourcePlan
}

/**
 * These are safe starting points, not activation buttons. A user must still
 * save the versioned plan, and the API keeps every plan manual-only.
 */
export const sourceTemplates: SourcePlanTemplate[] = [
  {
    label: 'DeveloperBay', detail: 'Public listing — manual evidence capture only.',
    create: () => ({ id: crypto.randomUUID(), name: 'DeveloperBay Marketplace', urlPattern: 'https://developerbay.com/marketplace', category: 'MARKETPLACE', accessMethod: 'MANUAL_REVIEW', termsUrl: null, notes: 'Public listings may be captured manually with factual evidence only. Do not crawl, bid, or message from the application.', monthlyCostCeilingUsd: 0, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'WantBuilt', detail: 'Public software requests — review live listings manually; examples are not leads.',
    create: () => ({ id: crypto.randomUUID(), name: 'WantBuilt software requests', urlPattern: 'https://wantbuilt.com/en/requests', category: 'MARKETPLACE', accessMethod: 'MANUAL_REVIEW', termsUrl: 'https://wantbuilt.com/en/terms', notes: 'Review public live requests manually. The page also contains example briefs: never import examples as opportunities. Confirm independent project deliverables, budget, client, deadline and availability from the source. Automated collection and Google indexing require verification of site terms and access rules.', monthlyCostCeilingUsd: 0, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'RightFirms', detail: 'Public project leads — full details may require an authorized agency account.',
    create: () => ({ id: crypto.randomUUID(), name: 'RightFirms project marketplace', urlPattern: 'https://www.rightfirms.co/find-work', category: 'MARKETPLACE', accessMethod: 'MANUAL_REVIEW', termsUrl: 'https://www.rightfirms.co/terms-and-conditions', notes: 'Review public listings manually and use an authorized account for restricted details. The feed includes public-sector projects; exclude those and staffing. Verify scope, budget and deadline before pursuit. Automated access requires separate verification of terms and permissions.', monthlyCostCeilingUsd: 0, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'Catalant', detail: 'Consultant account — review authorized account notices or exports only.',
    create: () => ({ id: crypto.randomUUID(), name: 'Catalant', urlPattern: 'https://catalant.com/for-independent-consultants', category: 'MARKETPLACE', accessMethod: 'AUTHORIZED_ACCOUNT', termsUrl: 'https://catalant.com/for-independent-consultants/', notes: 'Use only an owner-authorized consultant account, notification, or permitted export. No crawling or outreach.', monthlyCostCeilingUsd: 0, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'Legate', detail: 'Consulting network — account-only and outcome-based engagements.',
    create: () => ({ id: crypto.randomUUID(), name: 'Legate', urlPattern: 'https://www.asklegate.co/for-consultants', category: 'MARKETPLACE', accessMethod: 'AUTHORIZED_ACCOUNT', termsUrl: 'https://www.asklegate.co/terms', notes: 'Use only an owner-authorized account or permitted export. Reject named-resource and staffing engagements; do not scrape platform data.', monthlyCostCeilingUsd: 0, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'Freelancer (pending)', detail: 'Official, read-only API is prepared but remains disabled until platform approval and owner activation.',
    create: () => ({ id: crypto.randomUUID(), name: 'Freelancer', urlPattern: 'https://developer.freelancer.com/', category: 'MARKETPLACE', accessMethod: 'OFFICIAL_API', termsUrl: 'https://www.freelancer.com/legal/terms', notes: 'Use only the official read-only project-listing and detail API after the platform approves the app, Cloud Run receives its secrets, a cost ceiling is confirmed, and the owner explicitly activates it. Never bid, message, or manage projects.', monthlyCostCeilingUsd: null, state: 'DISABLED' }),
  },
  {
    label: 'LinkedIn (manual only)', detail: 'Human-led prospect and company research only — no scrape, automation, or connector.',
    create: () => ({ id: crypto.randomUUID(), name: 'LinkedIn manual research', urlPattern: 'https://www.linkedin.com/', category: 'DIRECT_PRIVATE', accessMethod: 'MANUAL_REVIEW', termsUrl: 'https://www.linkedin.com/legal/user-agreement', notes: 'Record only human-reviewed, permitted research notes. Do not crawl, use browser automation, access an API, collect profiles, export platform data, send messages, or create a scheduled search.', monthlyCostCeilingUsd: 0, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'SAP Ariba Discovery', detail: 'Supplier-network opportunity matching — authorized supplier account only.',
    create: () => ({ id: crypto.randomUUID(), name: 'SAP Ariba Discovery', urlPattern: 'https://service.ariba.com/Discovery.aw', category: 'PRIVATE_RFP', accessMethod: 'AUTHORIZED_ACCOUNT', termsUrl: 'https://www.sap.com/about/legal/terms-of-use.html', notes: 'Register and accept the applicable SAP Business Network terms before reviewing matched leads or buyer opportunities in the supplier account. Use only a platform-permitted notification or export. No crawler, browser automation, API access, bid, or message is enabled by this application.', monthlyCostCeilingUsd: null, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'Coupa Supplier Portal', detail: 'Buyer invitation and supplier relationship channel — account-only, not a public opportunity feed.',
    create: () => ({ id: crypto.randomUUID(), name: 'Coupa Supplier Portal', urlPattern: 'https://supplier.coupahost.com/', category: 'DIRECT_PRIVATE', accessMethod: 'AUTHORIZED_ACCOUNT', termsUrl: 'https://www.coupa.com/wp-content/uploads/2025/01/Coupa_Supplier_Offerings_Terms_of_Use_Jan_30_2025.pdf', notes: 'Use only an owner-authorized Coupa Supplier Portal account and buyer-authorized invitations. It is not a public crawl target. Review permitted notifications or exports manually; do not automate access, scrape, send messages, or alter buyer records.', monthlyCostCeilingUsd: null, state: 'MANUAL_ONLY' }),
  },
  {
    label: 'Anglo American via Ariba', detail: 'Direct private-buyer path through an authorized SAP Ariba Discovery account.',
    create: () => ({ id: crypto.randomUUID(), name: 'Anglo American Ariba Discovery', urlPattern: 'https://www.angloamerican.com/suppliers/tools-for-suppliers/ariba-discovery', category: 'PRIVATE_RFP', accessMethod: 'AUTHORIZED_ACCOUNT', termsUrl: 'https://www.angloamerican.com/suppliers/terms-and-conditions', notes: 'Anglo American publishes its supplier opportunity route through SAP Ariba Discovery. Record this as an account-only source after supplier registration; do not crawl the site. Verify an individual lead’s status, scope, deadline, and eligibility inside the authorized platform before creating a review record.', monthlyCostCeilingUsd: null, state: 'MANUAL_ONLY' }),
  },
]
