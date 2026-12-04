import { useState, type FormEvent, type ReactNode } from 'react'
import type { OwnerSession } from '../../auth/session.js'
import { createDiscovery, type DiscoveryIntake as DiscoveryPayload } from '../../lib/api.js'
import { PageHeader } from '../../App.js'
import type { DiscoveryDraft } from './discovery-draft.js'
import { FormHelp } from '../../components/ui/FormHelp.js'

type RatingKey = keyof DiscoveryPayload['opportunity']['ratings']

const ratings: Record<RatingKey, string> = {
  economics: 'Economics',
  capabilityFit: 'Capability fit',
  clientAccess: 'Client access',
  scopeQuality: 'Scope quality',
  timing: 'Timing',
  riskConfidence: 'Risk confidence',
}

const contractTypes = [
  ['DIRECT_PRIVATE', 'Direct private'],
  ['PRIVATE_RFP', 'Private RFP'],
  ['MARKETPLACE', 'Marketplace'],
  ['SUBCONTRACT', 'Subcontract'],
  ['STAFFING', 'Staffing (quarantine)'],
] as const

export function DiscoveryIntake({ session, onBack, onCreated, draft = null }: { session: OwnerSession; onBack: () => void; onCreated: (opportunityId: string) => void; draft?: DiscoveryDraft | null }) {
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)
    const form = event.currentTarget
    if (!form.checkValidity()) {
      form.reportValidity()
      return
    }

    const data = new FormData(form)
    const value = (key: string) => String(data.get(key) ?? '').trim()
    const optional = (key: string) => value(key) || null
    const number = (key: string) => {
      const raw = value(key)
      return raw ? Number(raw) : null
    }
    const payload: DiscoveryPayload = {
      source: {
        sourceType: value('sourceType') as DiscoveryPayload['source']['sourceType'],
        providerKey: optional('providerKey'),
        externalId: optional('externalId'),
        sourceUrl: optional('sourceUrl'),
        evidenceExcerpt: value('evidenceExcerpt'),
      },
      client: {
        canonicalName: value('clientName'),
        legalName: optional('legalName'),
        website: optional('website'),
        countryCode: optional('countryCode'),
        industry: optional('industry'),
      },
      opportunity: {
        title: value('title'),
        needSummary: value('needSummary'),
        contractType: value('contractType') as DiscoveryPayload['opportunity']['contractType'],
        estimatedValue: number('estimatedValue'),
        valueLowerBound: number('valueLowerBound'),
        jurisdiction: optional('jurisdiction'),
        capabilitySupported: data.get('capabilitySupported') === 'on',
        milestoneReady: data.get('milestoneReady') === 'on',
        sourceSufficient: data.get('sourceSufficient') === 'on',
        ratings: Object.fromEntries((Object.keys(ratings) as RatingKey[]).map((key) => [key, Number(value(`rating-${key}`))])) as DiscoveryPayload['opportunity']['ratings'],
        nextAction: optional('nextAction'),
      },
    }

    setSaving(true)
    try {
      const { discovery } = await createDiscovery(await session.token(), payload)
      setMessage({
        kind: 'success',
        text: discovery.quarantined
          ? 'Staffing work was saved to the internal quarantine and was not added to active recommendations.'
          : `Opportunity saved for human review: ${discovery.qualification.code.replaceAll('_', ' ').toLowerCase()}. It has not entered the active pipeline.`,
      })
      if (!discovery.quarantined) onCreated(discovery.opportunityId)
    } catch (error) {
      setMessage({ kind: 'danger', text: error instanceof Error ? error.message : 'Unable to save the discovery record.' })
    } finally {
      setSaving(false)
    }
  }

  return <div className="page-container">
    <button className="btn btn-link px-0 mb-2" onClick={onBack}>← Back to opportunity queue</button>
    <PageHeader title="Add discovered opportunity" eyebrow="Discovery · Evidence first">
      <p className="text-secondary mb-0">Record provenance and source facts. This internal workflow never contacts an organization or changes an external source.</p>
    </PageHeader>
    <div className="alert alert-info" role="note">
      <strong>Review gate:</strong> the server deduplicates active work, applies the current qualification policy, and permanently excludes staffing from active recommendations. A qualified discovery remains <strong>New</strong> until you explicitly approve it for the pipeline.
    </div>
    {draft && <div className="alert alert-secondary small" role="note"><strong>Approved-source result loaded.</strong> The source title, URL, and excerpt below were captured from search preview. Confirm or correct every field; organization, budget, deadline, capabilities, milestones, and scores are intentionally not inferred.</div>}
    <form noValidate onSubmit={submit}>
      <FormHelp>Use this internal intake to capture source evidence and verify a discovered opportunity before it enters the queue. Saving creates an editable review record; it never contacts the source or starts recurring discovery.</FormHelp>
          <Section title="Source and evidence" number="01">
            <div className="row g-3">
              <Field label="Source channel" required>
                <select className="form-select" name="sourceType" defaultValue={draft?.source.sourceType ?? 'MANUAL'} required>
                  <option value="MANUAL">Manual research</option><option value="MARKETPLACE">Marketplace</option><option value="RFP">RFP</option><option value="EMAIL">Email</option><option value="FILE_IMPORT">File import</option><option value="CONNECTOR">Approved connector</option>
                </select>
              </Field>
              <Field label="Provider / publisher"><input className="form-control" name="providerKey" list="approved-source-providers" defaultValue={draft?.source.providerKey ?? ''} placeholder="e.g. source site or organization" /><datalist id="approved-source-providers"><option value="DeveloperBay Marketplace" /><option value="Catalant" /><option value="Legate" /><option value="Corporate procurement / RFP page" /><option value="Direct inbound email" /><option value="Owner-approved manual research" /></datalist><span className="form-text">Use an approved source only. Upwork is intentionally unavailable in this workspace.</span></Field>
              <Field label="External reference"><input className="form-control" name="externalId" defaultValue={draft?.source.externalId ?? ''} placeholder="Listing or message ID, if known" /></Field>
              <Field label="Source URL"><input className="form-control" name="sourceUrl" type="url" defaultValue={draft?.source.sourceUrl ?? ''} placeholder="https://" /></Field>
              <Field label="Evidence excerpt" required full><textarea className="form-control" name="evidenceExcerpt" rows={4} required defaultValue={draft?.source.evidenceExcerpt ?? ''} placeholder="Capture the relevant source language or factual notes that support this opportunity." /></Field>
            </div>
          </Section>
          <Section title="Organization and opportunity" number="02">
            <div className="row g-3">
              <Field label="Organization name" required><input className="form-control" name="clientName" required /></Field>
              <Field label="Legal name"><input className="form-control" name="legalName" /></Field>
              <Field label="Website"><input className="form-control" name="website" type="url" placeholder="https://" /></Field>
              <Field label="Country / jurisdiction"><input className="form-control text-uppercase" name="countryCode" maxLength={2} placeholder="US" /></Field>
              <Field label="Industry"><input className="form-control" name="industry" /></Field>
              <Field label="Contract source / type" required>
                <select className="form-select" name="contractType" defaultValue={draft?.opportunity.contractType ?? ''} required>
                  <option value="" disabled>Select type</option>
                  {contractTypes.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
              </Field>
              <Field label="Opportunity title" required full><input className="form-control" name="title" defaultValue={draft?.opportunity.title ?? ''} required /></Field>
              <Field label="Need summary" required full><textarea className="form-control" name="needSummary" rows={4} defaultValue={draft?.opportunity.needSummary ?? ''} required placeholder="Known need, delivery outcome, constraints, and unknowns." /></Field>
              <Field label="Estimated value (USD)"><input className="form-control" name="estimatedValue" type="number" min="0" step="1" /></Field>
              <Field label="Known minimum value (USD)">
                <input className="form-control" name="valueLowerBound" type="number" min="0" step="1" />
                <span className="form-text">Leave blank when the budget is unknown; it will be held for research.</span>
              </Field>
              <Field label="Applicable jurisdiction"><input className="form-control" name="jurisdiction" placeholder="e.g. United States, California" /></Field>
              <Field label="Recommended first action"><input className="form-control" name="nextAction" placeholder="Saved for the approving reviewer" /></Field>
              <div className="col-12">
                <fieldset className="fact-checks">
                  <legend className="form-label">Qualification facts</legend>
                  <p className="form-text mt-0">Do not treat an inference as a verified fact. Incomplete facts remain in review.</p>
                  <Check name="capabilitySupported" label="The work fits my confirmed capabilities." />
                  <Check name="milestoneReady" label="A fixed-price, milestone-based structure appears viable." />
                  <Check name="sourceSufficient" label="The evidence above is sufficient to evaluate the opportunity." />
                </fieldset>
              </div>
            </div>
          </Section>
          <section className="card surface-card mb-4" aria-labelledby="reviewer-inputs-heading">
            <div className="card-body p-4">
              <div className="section-heading"><span>03</span><div><p className="eyebrow mb-1">Reviewer inputs</p><h2 className="h5 mb-1" id="reviewer-inputs-heading">Scoring assessment</h2></div></div>
              <p className="small text-secondary">Scores are reviewer assessments, separate from the captured evidence. Source priority is calculated by the server.</p>
              <div className="row g-3">{(Object.keys(ratings) as RatingKey[]).map((key) => <label key={key} className="col-md-4 form-label mb-0">
                <span className="small fw-medium">{ratings[key]}</span>
                <select className="form-select" name={`rating-${key}`} defaultValue="" required aria-label={`${ratings[key]} rating`}>
                  <option value="" disabled>Choose rating</option><option value="1">1 — weak</option><option value="2">2</option><option value="3">3 — mixed</option><option value="4">4</option><option value="5">5 — strong</option>
                </select>
              </label>)}</div>
              <div className="d-grid gap-2 mt-4">
                <button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save discovery record'}</button>
                <button className="btn btn-outline-secondary" type="button" onClick={onBack} disabled={saving}>Cancel</button>
              </div>
              <p className="form-text text-center mt-3 mb-0">Internal save only. No outreach is sent.</p>
            </div>
          </section>
          {message && <div className={`alert alert-${message.kind} mb-4`} role="status">{message.text}</div>}
    </form>
  </div>
}

function Section({ title, number, children }: { title: string; number: string; children: ReactNode }) {
  return <section className="card surface-card mb-4"><div className="card-body p-4"><div className="section-heading"><span>{number}</span><div><h2 className="h5 mb-4">{title}</h2></div></div>{children}</div></section>
}

function Field({ label, required, full, children }: { label: string; required?: boolean; full?: boolean; children: ReactNode }) {
  return <label className={`col-md-${full ? '12' : '6'} form-label mb-0`}>{label}{required && <span className="text-danger"> *</span>}{children}</label>
}

function Check({ name, label }: { name: string; label: string }) {
  const id = `discovery-${name}`
  return <div className="form-check mb-2"><input className="form-check-input" id={id} name={name} type="checkbox" /><label className="form-check-label" htmlFor={id}>{label}</label></div>
}
