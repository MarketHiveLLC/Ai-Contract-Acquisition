import type { DiscoverySourcePlan } from '../settings/discovery-policy.js'
import type { DiscoveryIntakeInput } from './create-discovery.js'

/**
 * A search result is untrusted evidence, not a qualified lead. This mapper
 * creates the complete internal record needed to place it in the queue while
 * keeping every fact that is absent from the result explicitly unverified.
 */
export type GoogleAgentSearchCandidate = {
  id: string
  title: string
  url: string
  snippet?: string | null
  matchedTerms?: string[]
}

type ApprovedSource = Pick<DiscoverySourcePlan, 'id' | 'name' | 'category'>

function sourceTypeFor(category: ApprovedSource['category']): DiscoveryIntakeInput['source']['sourceType'] {
  if (category === 'PRIVATE_RFP') return 'RFP'
  if (category === 'MARKETPLACE') return 'MARKETPLACE'
  return 'CONNECTOR'
}

function sourceHostname(url: string) {
  return new URL(url).hostname.replace(/^www\./i, '').toLocaleLowerCase()
}

function lines(values: Array<string | null | undefined>) {
  return values.filter((value): value is string => Boolean(value?.trim())).join('\n')
}

/**
 * Does not extract or invent commercial facts. The zero ratings mean
 * "unassessed" (the score therefore remains explicitly provisional) and the
 * record is routed to RESEARCHING by the deterministic qualification gate.
 */
export function discoveryFromGoogleAgentSearchCandidate(candidate: GoogleAgentSearchCandidate, source: ApprovedSource): DiscoveryIntakeInput {
  const hostname = sourceHostname(candidate.url)
  const excerpt = candidate.snippet?.trim() || 'No excerpt was returned by the approved search source.'
  const matchedTerms = candidate.matchedTerms?.map((term) => term.trim()).filter(Boolean).slice(0, 24) ?? []
  const unknowns = 'Unverified: client organization, budget and currency, deadline, fixed-price or milestone terms, delivery scope, jurisdiction, decision-maker, and capability fit. Verify these facts from the source before pursuing.'

  return {
    source: {
      sourceType: sourceTypeFor(source.category),
      providerKey: source.name,
      externalId: `google-agent-search:${source.id}:${candidate.id}`,
      sourceUrl: candidate.url,
      evidenceExcerpt: lines([
        'Google Agent Search candidate — untrusted source evidence.',
        `Listing title: ${candidate.title.trim()}`,
        `Source excerpt: ${excerpt}`,
        matchedTerms.length ? `Matched search terms: ${matchedTerms.join('; ')}` : null,
      ]),
    },
    client: {
      // The URL identifies the source host, not the buyer. Make that lack of
      // attribution visible rather than assigning the opportunity to a made-up client.
      canonicalName: `Unverified organization (${hostname}; result ${candidate.id.trim().slice(0, 48)})`,
    },
    opportunity: {
      title: candidate.title.trim(),
      needSummary: lines([
        `Captured candidate from ${source.name}.`,
        excerpt,
        unknowns,
      ]),
      contractType: source.category,
      estimatedValue: null,
      valueLowerBound: null,
      jurisdiction: null,
      capabilitySupported: false,
      milestoneReady: false,
      sourceSufficient: false,
      ratings: { economics: 0, capabilityFit: 0, clientAccess: 0, scopeQuality: 0, timing: 0, riskConfidence: 0 },
      nextAction: 'Verify the buyer, commercial value, fixed-price or milestone structure, scope, and decision-maker from source evidence.',
    },
  }
}
