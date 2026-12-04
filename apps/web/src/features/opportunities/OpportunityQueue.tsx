import { useEffect, useState, type FormEvent } from 'react'
import type { OwnerSession } from '../../auth/session.js'
import { getDiscoveryPolicy, getIntegrationStatus, getOpportunities, getSearchProfile, previewGoogleAgentSearchProfile, removeOpportunityFromQueue, saveGoogleAgentSearchCandidate, type DiscoveryPolicy, type GoogleAgentSearchProfilePreview, type IntegrationStatus, type OpportunitySummary, type SearchProfile } from '../../lib/api.js'
import { PageHeader } from '../../App.js'
import { DiscoveryIntake } from '../discovery/DiscoveryIntake.js'
import type { DiscoveryDraft } from '../discovery/discovery-draft.js'
import { FormHelp } from '../../components/ui/FormHelp.js'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const sourceLabel: Record<OpportunitySummary['contractType'], string> = { REFERRAL: 'Referral', DIRECT_PRIVATE: 'Direct private', PRIVATE_RFP: 'Private RFP', MARKETPLACE: 'Marketplace', SUBCONTRACT: 'Subcontract' }

export function OpportunityQueue({ session, requestSignIn, onOpen, discoveryDraft, onDiscardDiscoveryDraft }: { session: OwnerSession | null; requestSignIn: () => void; onOpen: (id: string) => void; discoveryDraft?: DiscoveryDraft | null; onDiscardDiscoveryDraft?: () => void }) {
  const [filters, setFilters] = useState({ status: '', contractType: '', minimumValue: '', query: '' })
  const [opportunities, setOpportunities] = useState<OpportunitySummary[]>([])
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [addingDiscovery, setAddingDiscovery] = useState(false)
  const [profileDiscoveryDraft, setProfileDiscoveryDraft] = useState<DiscoveryDraft | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<OpportunitySummary | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  async function load(next = filters) { if (!session) return; setState('loading'); setMessage(null); try { const response = await getOpportunities(await session.token(), next); setOpportunities(response.opportunities); setState('idle') } catch (error) { setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to load opportunities.') } }
  useEffect(() => { if (session) void load() }, [session])
  function filter(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void load() }
  async function confirmQueueRemoval() {
    if (!session || !deleteTarget) return
    setDeleting(true); setDeleteError(null)
    try {
      await removeOpportunityFromQueue(await session.token(), deleteTarget.id)
      setOpportunities((current) => current.filter((opportunity) => opportunity.id !== deleteTarget.id))
      setDeleteTarget(null)
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Unable to remove this opportunity from the queue.')
    } finally {
      setDeleting(false)
    }
  }
  const showingDiscoveryIntake = Boolean(session && (addingDiscovery || discoveryDraft || profileDiscoveryDraft))
  return <>
    {showingDiscoveryIntake && session ? <DiscoveryIntake session={session} draft={profileDiscoveryDraft ?? discoveryDraft} onBack={() => { setAddingDiscovery(false); setProfileDiscoveryDraft(null); onDiscardDiscoveryDraft?.() }} onCreated={(id) => { setAddingDiscovery(false); setProfileDiscoveryDraft(null); onDiscardDiscoveryDraft?.(); onOpen(id) }} /> : null}
    <div hidden={showingDiscoveryIntake}>
      <div className="page-container">
        <PageHeader title="Opportunity queue" eyebrow="Discovery · Queue intake">
          <div className="d-sm-flex justify-content-between align-items-end gap-3">
            <p className="text-secondary mb-0">Saved opportunities are ordered by source priority. Staffing work is never displayed here.</p>
            {session && <button className="btn btn-primary mt-3 mt-sm-0" type="button" onClick={() => setAddingDiscovery(true)}>Add discovered opportunity</button>}
          </div>
        </PageHeader>
        {!session ? <section className="card surface-card"><div className="card-body p-5 text-center"><h2 className="h5">Sign in to view opportunities</h2><p className="text-secondary">The queue contains internal client and opportunity data.</p><button className="btn btn-primary" type="button" onClick={requestSignIn}>Sign in</button></div></section> : <>
          <ProfileDiscoverySearch session={session} onReview={(draft) => setProfileDiscoveryDraft(draft)} onSaved={() => void load()} />
          <form className="card surface-card mb-4" onSubmit={filter}><div className="card-body p-3"><div className="row g-2 align-items-end"><div className="col-md-4"><label className="form-label mb-1">Search saved client or title<input className="form-control" value={filters.query} onChange={(event) => setFilters({ ...filters, query: event.target.value })} /></label></div><div className="col-sm-4 col-md-2"><label className="form-label mb-1">Source<select className="form-select" value={filters.contractType} onChange={(event) => setFilters({ ...filters, contractType: event.target.value })}><option value="">All sources</option>{Object.entries(sourceLabel).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label></div><div className="col-sm-4 col-md-2"><label className="form-label mb-1">Status<select className="form-select" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All statuses</option><option>QUALIFIED</option><option>RESEARCHING</option><option>NURTURE</option><option>NEW</option><option>REJECTED</option></select></label></div><div className="col-sm-4 col-md-2"><label className="form-label mb-1">Minimum value<input className="form-control" type="number" min="0" value={filters.minimumValue} onChange={(event) => setFilters({ ...filters, minimumValue: event.target.value })} /></label></div><div className="col-sm-4 col-md-2 d-grid"><button className="btn btn-primary" disabled={state === 'loading'}>{state === 'loading' ? 'Loading…' : 'Apply filters'}</button></div></div></div></form>
          {message && <div className="alert alert-danger" role="alert">{message}</div>}
          <section className="card surface-card"><div className="table-responsive"><table className="table table-hover align-middle mb-0 queue-table"><thead><tr><th scope="col">Opportunity</th><th scope="col">Source / type</th><th scope="col">Value</th><th scope="col">Score</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead><tbody>{state === 'loading' ? <tr><td colSpan={6} className="text-center py-5 text-secondary">Loading opportunities…</td></tr> : opportunities.length ? opportunities.map((item) => <tr key={item.id}><td><button className="queue-title" type="button" onClick={() => onOpen(item.id)}>{item.title}</button><small className="d-block text-secondary">{item.clientName}{item.jurisdiction ? ` · ${item.jurisdiction}` : ''}</small></td><td><span className="source-pill">{sourceLabel[item.contractType]}</span><small className="d-block text-secondary">{item.contractType.replaceAll('_', ' ')}</small></td><td>{item.estimatedValue ?? item.valueLowerBound ? money.format(item.estimatedValue ?? item.valueLowerBound ?? 0) : 'Unverified'}</td><td>{item.score === null ? 'Not scored' : <><strong>{item.score.toFixed(0)}</strong><small className="ms-1 text-secondary">{item.grade}</small></>}</td><td><span className={`status-badge status-${item.status.toLowerCase()}`}>{item.status.replaceAll('_', ' ')}</span><small className="d-block text-secondary">{item.qualificationCode?.replaceAll('_', ' ')}</small></td><td className="text-end"><button className="btn btn-sm btn-outline-danger" type="button" onClick={() => { setDeleteTarget(item); setDeleteError(null) }}>Delete</button></td></tr>) : <tr><td colSpan={6} className="text-center py-5"><strong>No saved opportunities match these filters.</strong><p className="text-secondary mb-0 mt-1">Use the source search above to find candidates, then add one directly to the queue.</p></td></tr>}</tbody></table></div></section>
        </>}
      </div>
    </div>
    {deleteTarget && <><div className="modal-backdrop show" /><QueueRemovalConfirmation opportunity={deleteTarget} deleting={deleting} error={deleteError} onCancel={() => { if (!deleting) { setDeleteTarget(null); setDeleteError(null) } }} onConfirm={() => void confirmQueueRemoval()} /></>}
  </>
}

function QueueRemovalConfirmation({ opportunity, deleting, error, onCancel, onConfirm }: { opportunity: OpportunitySummary; deleting: boolean; error: string | null; onCancel: () => void; onConfirm: () => void }) {
  return <div className="modal d-block" role="dialog" aria-modal="true" aria-labelledby="queue-removal-title" aria-describedby="queue-removal-description"><div className="modal-dialog modal-dialog-centered"><div className="modal-content"><div className="modal-header"><h2 className="modal-title fs-5" id="queue-removal-title">Delete from opportunity queue?</h2></div><div className="modal-body" id="queue-removal-description"><p><strong>{opportunity.title}</strong> will be removed from normal queue, CRM, dashboard, and pipeline views.</p><p className="small text-secondary mb-0"><strong>Superadmin-only action.</strong> Source evidence and the removal audit record are retained for recovery and compliance. Opportunities already in the sales pipeline cannot be deleted here.</p>{error && <div className="alert alert-danger small mt-3 mb-0" role="alert">{error}</div>}</div><div className="modal-footer"><button className="btn btn-outline-secondary" type="button" disabled={deleting} onClick={onCancel}>Cancel</button><button className="btn btn-danger" type="button" disabled={deleting} onClick={onConfirm}>{deleting ? 'Deleting…' : 'Delete from queue'}</button></div></div></div></div>
}

function draftFromProfileResult(result: GoogleAgentSearchProfilePreview['results'][number]): DiscoveryDraft {
  const excerpt = result.snippet?.trim() || `Source-result title: ${result.title}`
  return {
    source: {
      sourceType: result.source.category === 'PRIVATE_RFP' ? 'RFP' : result.source.category === 'MARKETPLACE' ? 'MARKETPLACE' : 'CONNECTOR',
      providerKey: result.source.name,
      externalId: `google-agent-search:${result.id}`,
      sourceUrl: result.url,
      evidenceExcerpt: excerpt,
    },
    opportunity: {
      title: result.title,
      needSummary: `${excerpt}\n\nUnverified: organization, budget, deadline, delivery model, and qualification facts. Confirm these from the source before saving.`,
      contractType: result.source.category,
    },
  }
}

const profileSearchBatchSize = 5

function mergeProfilePreviews(previews: GoogleAgentSearchProfilePreview[]): GoogleAgentSearchProfilePreview {
  const results = new Map<string, GoogleAgentSearchProfilePreview['results'][number]>()
  const searchedTerms = new Set<string>()
  const failedTerms = new Set<string>()
  for (const preview of previews) {
    preview.searchedTerms.forEach((term) => searchedTerms.add(term))
    preview.failedTerms.forEach((term) => failedTerms.add(term))
    for (const result of preview.results) {
      const key = result.url.toLocaleLowerCase()
      const existing = results.get(key)
      if (!existing) { results.set(key, { ...result, matchedTerms: [...result.matchedTerms] }); continue }
      for (const term of result.matchedTerms) if (!existing.matchedTerms.includes(term)) existing.matchedTerms.push(term)
    }
  }
  return {
    profileVersion: previews[0]?.profileVersion ?? 0,
    searchedTerms: [...searchedTerms],
    failedTerms: [...failedTerms],
    suppressedExistingCount: previews.reduce((total, preview) => total + preview.suppressedExistingCount, 0),
    results: [...results.values()],
  }
}

function ProfileDiscoverySearch({ session, onReview, onSaved }: { session: OwnerSession; onReview: (draft: DiscoveryDraft) => void; onSaved: () => void }) {
  const [profile, setProfile] = useState<SearchProfile | null>(null)
  const [selectedTermIds, setSelectedTermIds] = useState<string[]>([])
  const [state, setState] = useState<'loading' | 'idle' | 'searching' | 'error'>('loading')
  const [message, setMessage] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [preview, setPreview] = useState<GoogleAgentSearchProfilePreview | null>(null)
  const [savingResultUrl, setSavingResultUrl] = useState<string | null>(null)
  const [discoveryPolicy, setDiscoveryPolicy] = useState<DiscoveryPolicy | null>(null)
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null)

  useEffect(() => {
    setState('loading')
    void session.token().then(async (token) => {
      const [{ profile: loaded }, { policy }, integrations] = await Promise.all([getSearchProfile(token), getDiscoveryPolicy(token), getIntegrationStatus()])
      return { loaded, policy, integrations }
    }).then(({ loaded, policy, integrations }) => {
      setProfile(loaded); setDiscoveryPolicy(policy); setIntegrationStatus(integrations); setSelectedTermIds(loaded.terms.filter((term) => term.active).map((term) => term.id)); setState('idle')
    }).catch((error) => { setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to load the active search profile.') })
  }, [session])

  const activeTerms = profile?.terms.filter((term) => term.active) ?? []
  const approvedPreviewSource = discoveryPolicy?.sources.find((source) => source.accessMethod === 'GOOGLE_AGENT_SEARCH' && source.state === 'APPROVED_FOR_PREVIEW' && Boolean(source.termsUrl) && source.monthlyCostCeilingUsd !== null)
  const sourceSearchReady = Boolean(approvedPreviewSource && discoveryPolicy?.monthlyCostCeilingUsd !== null && integrationStatus?.googleAgentSearch.status === 'READY_FOR_PREVIEW')
  const sourceSearchUnavailableReason = !approvedPreviewSource
    ? 'No approved Google Agent Search source is recorded in this local workspace.'
    : discoveryPolicy?.monthlyCostCeilingUsd === null
      ? 'The discovery plan has no overall monthly cost ceiling.'
      : integrationStatus?.googleAgentSearch.status !== 'READY_FOR_PREVIEW'
        ? integrationStatus?.googleAgentSearch.message ?? 'Google Agent Search is not configured for this local workspace.'
        : null
  function toggleTerm(termId: string) {
    setSelectedTermIds((current) => current.includes(termId) ? current.filter((id) => id !== termId) : [...current, termId])
  }
  async function saveToQueue(result: GoogleAgentSearchProfilePreview['results'][number]) {
    setSavingResultUrl(result.url); setMessage(null)
    try {
      await saveGoogleAgentSearchCandidate(await session.token(), result)
      setPreview((current) => current && {
        ...current,
        results: current.results.filter((candidate) => candidate.url !== result.url),
        suppressedExistingCount: current.suppressedExistingCount + 1,
      })
      setMessage('Candidate added to the opportunity queue and removed from these new-result candidates. It is editable and marked Researching until its missing source facts are verified.')
      onSaved()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to add this candidate to the opportunity queue.')
    } finally {
      setSavingResultUrl(null)
    }
  }
  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedTermIds.length || !sourceSearchReady) return
    setState('searching'); setMessage(null); setPreview(null); setProgress(null)
    try {
      const token = await session.token()
      const previews: GoogleAgentSearchProfilePreview[] = []
      const batchErrors: Error[] = []
      for (let start = 0; start < selectedTermIds.length; start += profileSearchBatchSize) {
        const termIds = selectedTermIds.slice(start, start + profileSearchBatchSize)
        setProgress(`Searching terms ${start + 1}–${Math.min(start + termIds.length, selectedTermIds.length)} of ${selectedTermIds.length}…`)
        try { previews.push((await previewGoogleAgentSearchProfile(token, termIds)).preview) }
        catch (error) { batchErrors.push(error instanceof Error ? error : new Error('One source-search batch failed.')) }
      }
      if (!previews.length) throw batchErrors[0] ?? new Error('No source-search batches completed.')
      const next = mergeProfilePreviews(previews)
      setPreview(next); setState('idle')
      const savedNotice = next.suppressedExistingCount
        ? ` ${next.suppressedExistingCount} result${next.suppressedExistingCount === 1 ? '' : 's'} already saved in the opportunity queue ${next.suppressedExistingCount === 1 ? 'was' : 'were'} hidden.`
        : ''
      setMessage(next.results.length
        ? `${next.results.length} evidence-backed candidate${next.results.length === 1 ? '' : 's'} found from ${next.searchedTerms.length} term${next.searchedTerms.length === 1 ? '' : 's'}. Select “Add to opportunity queue” to save a candidate immediately with unknown facts clearly marked.${savedNotice}`
        : `No new approved-source candidates were returned for these terms. Try a different set of terms or add an approved source with indexed content.${savedNotice}`)
      if (batchErrors.length) setMessage((current) => `${current} ${batchErrors.length} search batch${batchErrors.length === 1 ? '' : 'es'} could not be completed.`)
    } catch (error) {
      setState('error'); setMessage(error instanceof Error ? error.message : 'Unable to search the approved sources.')
    } finally {
      setProgress(null)
    }
  }

  return <section className="card surface-card mb-4"><div className="card-body p-4">
    <p className="eyebrow">Broader discovery</p><h2 className="h5">Search approved sources with your active terms</h2>
    <p className="small text-secondary">Select any number of active profile terms. This explicit action searches only approved Google Agent Search sources and keeps all candidates—even with an unknown value, scope, or contact. Searches run in controlled five-term batches and never send outreach or start a schedule. A selected candidate can be added directly to the queue, where its source evidence and unverified details remain editable.</p>
    {state === 'loading' ? <p className="text-secondary mb-0">Loading active search terms…</p> : !profile || !activeTerms.length ? <div className="alert alert-secondary small mb-0">There are no active search terms. Add terms or restore the original defaults in Settings before searching.</div> : <form onSubmit={(event) => void search(event)}>
      <FormHelp>Use selected approved terms to run an explicit, on-demand source preview. It is subject to configured source, credential, and cost controls; it never starts a schedule or sends outreach.</FormHelp>
      <details className="border rounded p-3 mb-3"><summary className="fw-medium">{selectedTermIds.length} of {activeTerms.length} active terms selected</summary><div className="d-flex flex-wrap gap-2 mt-3"><button className="btn btn-sm btn-outline-secondary" type="button" disabled={state === 'searching'} onClick={() => setSelectedTermIds(activeTerms.map((term) => term.id))}>Select all</button><button className="btn btn-sm btn-outline-secondary" type="button" disabled={state === 'searching'} onClick={() => setSelectedTermIds([])}>Clear selection</button></div><fieldset className="mt-3 mb-0"><legend className="visually-hidden">Active terms to search</legend><div className="row row-cols-1 row-cols-md-2 g-2">{activeTerms.map((term) => <div className="col" key={term.id}><div className="form-check"><input className="form-check-input" id={`profile-term-${term.id}`} type="checkbox" checked={selectedTermIds.includes(term.id)} disabled={state === 'searching'} onChange={() => toggleTerm(term.id)} /><label className="form-check-label" htmlFor={`profile-term-${term.id}`}>{term.term}</label></div></div>)}</div></fieldset></details>
      {!sourceSearchReady && <div className="alert alert-secondary small mb-3" role="status"><strong>Source search unavailable locally.</strong> {sourceSearchUnavailableReason} Configure the source, explicit per-source and overall cost ceilings, and the server-side Google Agent Search credential before enabling this button. No external request has been sent.</div>}
      <div className="d-flex flex-wrap align-items-center gap-2"><button className="btn btn-primary" type="submit" disabled={!selectedTermIds.length || state === 'searching' || !sourceSearchReady}>{state === 'searching' ? 'Searching approved sources…' : sourceSearchReady ? `Search ${selectedTermIds.length} selected term${selectedTermIds.length === 1 ? '' : 's'}` : 'Source search unavailable locally'}</button><span className="small text-secondary">Each selected term makes one on-demand source query; no recurring discovery is enabled.</span></div>
    </form>}
    {progress && <p className="small text-secondary mt-3 mb-0" aria-live="polite">{progress}</p>}
    {message && <div className={`alert alert-${state === 'error' ? 'danger' : 'info'} small mt-3 mb-0`} role="status">{message}</div>}
    {preview?.failedTerms.length ? <div className="alert alert-warning small mt-3 mb-0" role="status">Some terms could not be searched: {preview.failedTerms.join(', ')}. Results from other terms are shown below.</div> : null}
    {preview?.results.length ? <div className="mt-3"><h3 className="h6">New candidate results</h3><div className="list-group">{preview.results.map((result) => <div className="list-group-item" key={result.url}><a className="link-body-emphasis text-decoration-none" href={result.url} target="_blank" rel="noreferrer"><strong className="d-block">{result.title}</strong></a>{result.snippet && <small className="d-block text-secondary mt-1">{result.snippet}</small>}<small className="d-block text-secondary mt-1 text-break">{result.source.name} · matched: {result.matchedTerms.join('; ')}</small><div className="mt-2 d-flex flex-wrap gap-2"><button className="btn btn-sm btn-primary" type="button" disabled={savingResultUrl !== null} onClick={() => void saveToQueue(result)}>{savingResultUrl === result.url ? 'Adding…' : 'Add to opportunity queue'}</button><button className="btn btn-sm btn-outline-secondary" type="button" disabled={savingResultUrl !== null} onClick={() => onReview(draftFromProfileResult(result))}>Review details first</button></div></div>)}</div></div> : null}
  </div></section>
}
