import type { DiscoveryIntake } from '../../lib/api.js'

/**
 * Source facts carried from an approved search preview into the existing,
 * human-reviewed discovery form. It intentionally contains no inferred budget,
 * client, qualification, or score data.
 */
export type DiscoveryDraft = {
  source: Pick<DiscoveryIntake['source'], 'sourceType' | 'providerKey' | 'externalId' | 'sourceUrl' | 'evidenceExcerpt'>
  opportunity: Pick<DiscoveryIntake['opportunity'], 'title' | 'needSummary' | 'contractType'>
}
