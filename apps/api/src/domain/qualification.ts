export type ContractType = 'REFERRAL' | 'DIRECT_PRIVATE' | 'PRIVATE_RFP' | 'MARKETPLACE' | 'SUBCONTRACT' | 'STAFFING'

export type QualificationInput = {
  contractType: ContractType
  valueLowerBound?: number | null
  capabilitySupported: boolean
  milestoneReady: boolean
  duplicateActivePursuit: boolean
  sourceSufficient: boolean
  minimumContractValue?: number
}

export const DEFAULT_MINIMUM_CONTRACT_VALUE = 15_000

export type QualificationCode =
  | 'STAFFING_EXCLUDED'
  | 'VALUE_UNVERIFIED'
  | 'BELOW_MINIMUM_VALUE'
  | 'CAPABILITY_UNSUPPORTED'
  | 'MILESTONE_DELIVERY_UNCLEAR'
  | 'DUPLICATE_ACTIVE_PURSUIT'
  | 'INSUFFICIENT_SOURCE_FACTS'
  | 'QUALIFIED'

export type QualificationResult = {
  eligible: boolean
  code: QualificationCode
  minimumContractValue: number
}

export function qualify(input: QualificationInput): QualificationResult {
  const minimumContractValue = input.minimumContractValue ?? DEFAULT_MINIMUM_CONTRACT_VALUE
  if (!Number.isFinite(minimumContractValue) || minimumContractValue < 0) throw new Error('Minimum contract value must be a non-negative finite number.')

  const result = (eligible: boolean, code: QualificationCode): QualificationResult => ({ eligible, code, minimumContractValue })
  if (input.contractType === 'STAFFING') return result(false, 'STAFFING_EXCLUDED')
  if (input.valueLowerBound === null || input.valueLowerBound === undefined) return result(false, 'VALUE_UNVERIFIED')
  if ((input.valueLowerBound ?? 0) < minimumContractValue) return result(false, 'BELOW_MINIMUM_VALUE')
  if (!input.capabilitySupported) return result(false, 'CAPABILITY_UNSUPPORTED')
  if (!input.milestoneReady) return result(false, 'MILESTONE_DELIVERY_UNCLEAR')
  if (input.duplicateActivePursuit) return result(false, 'DUPLICATE_ACTIVE_PURSUIT')
  if (!input.sourceSufficient) return result(false, 'INSUFFICIENT_SOURCE_FACTS')
  return result(true, 'QUALIFIED')
}
