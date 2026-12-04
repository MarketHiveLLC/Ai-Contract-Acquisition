export type OrganizationVerificationReadiness = {
  companiesHouse: { status: 'NOT_CONFIGURED' | 'API_KEY_CONFIGURED'; coverage: 'UNITED_KINGDOM'; message: string }
  openCorporates: { status: 'NOT_CONFIGURED' | 'API_KEY_CONFIGURED'; coverage: 'GLOBAL'; message: string }
}

function readiness<Coverage extends 'UNITED_KINGDOM' | 'GLOBAL'>(configured: boolean, coverage: Coverage, provider: string): { status: 'NOT_CONFIGURED' | 'API_KEY_CONFIGURED'; coverage: Coverage; message: string } {
  return {
    status: configured ? 'API_KEY_CONFIGURED' as const : 'NOT_CONFIGURED' as const,
    coverage,
    message: configured
      ? `${provider} server credentials are configured. Verification remains review-only until the provider connector is activated and tested.`
      : `${provider} is not configured. It is optional organization verification only, never an opportunity-discovery feed.`,
  }
}

/**
 * Keys are read only to establish configuration readiness. They are never
 * returned from the API, sent to the browser, or used until a reviewed,
 * server-side verification connector is activated.
 */
export function getOrganizationVerificationReadiness(environment = process.env): OrganizationVerificationReadiness {
  return {
    companiesHouse: readiness(Boolean(environment.COMPANIES_HOUSE_API_KEY?.trim()), 'UNITED_KINGDOM', 'Companies House'),
    openCorporates: readiness(Boolean(environment.OPENCORPORATES_API_KEY?.trim()), 'GLOBAL', 'OpenCorporates'),
  }
}
