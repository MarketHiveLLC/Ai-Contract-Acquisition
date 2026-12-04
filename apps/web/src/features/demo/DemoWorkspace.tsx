import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { PageHeader } from '../../App.js'

export type DemoScreen = 'Today' | 'Opportunity Queue' | 'Referral Intake' | 'Sales Pipeline' | 'Proposals' | 'Clients' | 'Knowledge Base' | 'Settings'

type DemoOpportunity = {
  id: string
  title: string
  clientName: string
  contractType: 'REFERRAL' | 'DIRECT_PRIVATE' | 'PRIVATE_RFP' | 'MARKETPLACE' | 'SUBCONTRACT'
  status: 'NEW' | 'RESEARCHING' | 'QUALIFIED' | 'NURTURE' | 'REJECTED'
  estimatedValue: number | null
  score: number | null
  jurisdiction: string
  summary: string
  sourceUrl: string
  evidence: string
  nextAction: string
  hasPursuit: boolean
  notes: string[]
}

type DemoProposal = { id: string; opportunityId: string; clientName: string; title: string; amount: number; status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'CONTRACT_RECORDED' }
type DemoState = { expiresAt: number; opportunities: DemoOpportunity[]; searchTerms: string[]; proposals: DemoProposal[]; candidatesAdded: string[] }

export const demoSessionStorageKey = 'acquire.demo-workspace.v1'
const demoDurationMs = 4 * 60 * 60 * 1000
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export function createDemoState(now = Date.now()): DemoState {
  return {
    expiresAt: now + demoDurationMs,
    opportunities: [
      {
        id: 'demo-referral-northstar', title: 'Sample: Claims workflow automation', clientName: 'Northstar Health Operations (Sample)', contractType: 'REFERRAL', status: 'QUALIFIED', estimatedValue: 120_000, score: 94, jurisdiction: 'US', hasPursuit: true,
        summary: 'A fictional healthcare-operations client needs a fixed-price workflow automation implementation with independently accepted milestones.', sourceUrl: 'https://example.invalid/demo/northstar', evidence: 'Synthetic referral brief for demonstration only. No real client, contact, budget, or project is represented.', nextAction: 'Prepare a discovery agenda with the authorized sponsor.', notes: ['Sample relationship history retained only in this browser session.'],
      },
      {
        id: 'demo-direct-aster', title: 'Sample: Customer onboarding data integration', clientName: 'Aster Logistics Systems (Sample)', contractType: 'DIRECT_PRIVATE', status: 'RESEARCHING', estimatedValue: 72_000, score: 86, jurisdiction: 'Canada', hasPursuit: false,
        summary: 'A fictional direct private opportunity for an API and data-integration project with milestone acceptance criteria to confirm.', sourceUrl: 'https://example.invalid/demo/aster', evidence: 'Synthetic direct-private source evidence. Client, deadline, and decision-maker facts remain deliberately unverified.', nextAction: 'Verify the project sponsor, delivery model, and acceptance criteria.', notes: [],
      },
      {
        id: 'demo-rfp-cascade', title: 'Sample: Document intelligence pilot', clientName: 'Cascade Advisory Group (Sample)', contractType: 'PRIVATE_RFP', status: 'NEW', estimatedValue: 48_000, score: 78, jurisdiction: 'United Kingdom', hasPursuit: false,
        summary: 'A fictional private RFP for an intelligent document-processing pilot. The demo illustrates evidence-backed review rather than a live listing.', sourceUrl: 'https://example.invalid/demo/cascade', evidence: 'Synthetic RFP evidence. The delivery location and budget are display-only demo fields.', nextAction: 'Review scope evidence and confirm fixed-price feasibility.', notes: [],
      },
    ],
    searchTerms: ['AI workflow automation', 'Custom software development project', 'Enterprise data integration', 'Fixed-price software project', 'Intelligent document processing implementation'],
    proposals: [{ id: 'demo-proposal-1', opportunityId: 'demo-referral-northstar', clientName: 'Northstar Health Operations (Sample)', title: 'Claims workflow automation', amount: 120_000, status: 'DRAFT' }],
    candidatesAdded: [],
  }
}

function readState() {
  try {
    const stored = sessionStorage.getItem(demoSessionStorageKey)
    if (!stored) return createDemoState()
    const parsed = JSON.parse(stored) as DemoState
    return parsed.expiresAt > Date.now() ? parsed : createDemoState()
  } catch { return createDemoState() }
}

function useDemoState() {
  const [state, setState] = useState<DemoState>(readState)
  useEffect(() => {
    try { sessionStorage.setItem(demoSessionStorageKey, JSON.stringify(state)) } catch { /* Demo remains usable without browser storage. */ }
  }, [state])
  return [state, setState] as const
}

function labelForType(type: DemoOpportunity['contractType']) { return type.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) }
function labelForStatus(status: DemoOpportunity['status']) { return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) }
function updateOpportunity(state: DemoState, id: string, update: Partial<DemoOpportunity>): DemoState {
  return { ...state, opportunities: state.opportunities.map((opportunity) => opportunity.id === id ? { ...opportunity, ...update } : opportunity) }
}

export function DemoWorkspace({ screen, opportunityId, onOpenOpportunity, onBack }: { screen: DemoScreen; opportunityId: string | null; onOpenOpportunity: (id: string) => void; onBack: () => void }) {
  const [state, setState] = useDemoState()
  if (opportunityId) {
    const opportunity = state.opportunities.find((item) => item.id === opportunityId)
    return opportunity ? <DemoOpportunityDetail opportunity={opportunity} onBack={onBack} onChange={(update) => setState((current) => updateOpportunity(current, opportunity.id, update))} /> : <DemoEmpty onBack={onBack} />
  }
  if (screen === 'Today') return <DemoToday opportunities={state.opportunities} proposals={state.proposals} onOpen={onOpenOpportunity} />
  if (screen === 'Opportunity Queue') return <DemoQueue state={state} setState={setState} onOpen={onOpenOpportunity} />
  if (screen === 'Referral Intake') return <DemoReferralIntake onCreate={(opportunity) => { setState((current) => ({ ...current, opportunities: [opportunity, ...current.opportunities] })); onOpenOpportunity(opportunity.id) }} />
  if (screen === 'Sales Pipeline') return <DemoPipeline opportunities={state.opportunities} onOpen={onOpenOpportunity} onChange={(id, update) => setState((current) => updateOpportunity(current, id, update))} />
  if (screen === 'Proposals') return <DemoProposals state={state} setState={setState} onOpen={onOpenOpportunity} />
  if (screen === 'Clients') return <DemoClients opportunities={state.opportunities} onOpen={onOpenOpportunity} />
  if (screen === 'Knowledge Base') return <DemoKnowledgeBase />
  return <DemoSettings state={state} setState={setState} />
}

function DemoNotice() {
  return <div className="alert alert-info border-info-subtle d-flex gap-2 align-items-start" role="status"><span className="alert-icon" aria-hidden="true">i</span><div><strong>Interactive demo mode.</strong> Every company, opportunity, value, and activity on this account is synthetic. Changes stay in this browser session only and are discarded automatically; no real records, external searches, AI calls, emails, or integrations are used.</div></div>
}

function DemoToday({ opportunities, proposals, onOpen }: { opportunities: DemoOpportunity[]; proposals: DemoProposal[]; onOpen: (id: string) => void }) {
  const pursuits = opportunities.filter((item) => item.hasPursuit)
  const total = pursuits.reduce((sum, item) => sum + (item.estimatedValue ?? 0), 0)
  const highValue = opportunities.filter((item) => item.status === 'QUALIFIED').sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
  return <div className="page-container"><PageHeader title="Today" eyebrow="Demo workspace"><p className="text-secondary mb-0">A safe, interactive preview of daily priorities, pipeline health, and next actions.</p></PageHeader><DemoNotice /><div className="row g-3 mb-4"><Metric label="Sample active value" value={money.format(total)} /><Metric label="Active pursuits" value={String(pursuits.length)} /><Metric label="Open sample tasks" value="2" /><Metric label="Proposal drafts" value={String(proposals.filter((proposal) => proposal.status === 'DRAFT').length)} /></div><div className="row g-4"><div className="col-lg-7"><section className="card surface-card"><div className="card-body p-4"><h2 className="h5">Next actions</h2><ul className="action-list mt-3"><li><div><button className="queue-title" type="button" onClick={() => onOpen('demo-referral-northstar')}>Sample: Claims workflow automation</button><small>Northstar Health Operations (Sample) · Qualified</small><span>Prepare a discovery agenda with the authorized sponsor.</span></div><small className="text-secondary">Demo task</small></li><li><div><button className="queue-title" type="button" onClick={() => onOpen('demo-direct-aster')}>Sample: Customer onboarding data integration</button><small>Aster Logistics Systems (Sample) · Researching</small><span>Verify scope and milestone acceptance criteria.</span></div><small className="text-secondary">Demo task</small></li></ul></div></section></div><div className="col-lg-5"><section className="card surface-card"><div className="card-body p-4"><h2 className="h5">High-priority opportunities</h2><div className="d-grid gap-2 mt-3">{highValue.map((opportunity) => <button key={opportunity.id} type="button" className="priority-opportunity text-start" onClick={() => onOpen(opportunity.id)}><strong>{opportunity.title}</strong><small>{opportunity.clientName} · {labelForType(opportunity.contractType)}</small><span><b>{opportunity.score}</b>/100 · {money.format(opportunity.estimatedValue ?? 0)}</span></button>)}</div></div></section></div></div></div>
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="col-sm-6 col-xl-3"><div className="pipeline-metric"><span>{label}</span><strong>{value}</strong></div></div> }

function DemoQueue({ state, setState, onOpen }: { state: DemoState; setState: Dispatch<SetStateAction<DemoState>>; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState(''); const [status, setStatus] = useState(''); const [showCandidates, setShowCandidates] = useState(false); const [deleteTarget, setDeleteTarget] = useState<DemoOpportunity | null>(null)
  const candidates = [
    { id: 'candidate-operations', title: 'Sample: Vendor operations automation', clientName: 'Beacon Retail Operations (Sample)', amount: 64_000, type: 'DIRECT_PRIVATE' as const },
    { id: 'candidate-analytics', title: 'Sample: Analytics modernization discovery', clientName: 'Sonder B2B Services (Sample)', amount: null, type: 'PRIVATE_RFP' as const },
  ]
  const visible = state.opportunities.filter((item) => (!query || `${item.title} ${item.clientName}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())) && (!status || item.status === status))
  function addCandidate(candidate: typeof candidates[number]) {
    if (state.candidatesAdded.includes(candidate.id)) return
    const opportunity: DemoOpportunity = { id: `demo-${candidate.id}`, title: candidate.title, clientName: candidate.clientName, contractType: candidate.type, status: 'RESEARCHING', estimatedValue: candidate.amount, score: candidate.amount ? 74 : null, jurisdiction: 'Unknown', summary: 'Synthetic candidate created in the demo workspace. Required project facts remain unverified.', sourceUrl: `https://example.invalid/demo/${candidate.id}`, evidence: 'Synthetic discovery candidate for an interactive portfolio demo only.', nextAction: 'Verify client identity, scope, budget, and milestone acceptance criteria.', hasPursuit: false, notes: [] }
    setState((current) => ({ ...current, opportunities: [opportunity, ...current.opportunities], candidatesAdded: [...current.candidatesAdded, candidate.id] }))
  }
  return <div className="page-container"><PageHeader title="Opportunity queue" eyebrow="Demo discovery"><p className="text-secondary mb-0">Explore queue filters, source evidence, scoring, review states, and local-only intake.</p></PageHeader><DemoNotice /><section className="card surface-card mb-4"><div className="card-body p-3"><div className="d-flex flex-wrap gap-2 align-items-end"><label className="form-label flex-grow-1 mb-0">Search sample client or title<input className="form-control" value={query} onChange={(event) => setQuery(event.target.value)} /></label><label className="form-label mb-0">Status<select className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option>NEW</option><option>RESEARCHING</option><option>QUALIFIED</option><option>NURTURE</option></select></label><button className="btn btn-primary" type="button" onClick={() => setShowCandidates((current) => !current)}>{showCandidates ? 'Hide demo search' : 'Run safe demo search'}</button></div></div></section>{showCandidates && <section className="card surface-card mb-4"><div className="card-body p-4"><p className="eyebrow">Simulated discovery</p><h2 className="h5">Sample candidate results</h2><p className="small text-secondary">This demonstrates the review and queue-intake experience. It does not issue a search request or represent live opportunities.</p><div className="list-group">{candidates.map((candidate) => <div className="list-group-item d-flex flex-column flex-md-row gap-2 justify-content-between" key={candidate.id}><div><strong>{candidate.title}</strong><small className="d-block text-secondary">{candidate.clientName} · {candidate.amount ? money.format(candidate.amount) : 'Value unverified'}</small></div><button className="btn btn-sm btn-outline-primary align-self-md-center" type="button" disabled={state.candidatesAdded.includes(candidate.id)} onClick={() => addCandidate(candidate)}>{state.candidatesAdded.includes(candidate.id) ? 'Added to demo queue' : 'Add to demo queue'}</button></div>)}</div></div></section>}<section className="card surface-card"><div className="table-responsive"><table className="table table-hover align-middle mb-0 queue-table"><thead><tr><th>Opportunity</th><th>Source / type</th><th>Value</th><th>Score</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr></thead><tbody>{visible.map((item) => <tr key={item.id}><td><button className="queue-title" type="button" onClick={() => onOpen(item.id)}>{item.title}</button><small className="d-block text-secondary">{item.clientName} · {item.jurisdiction}</small></td><td><span className="source-pill">{labelForType(item.contractType)}</span></td><td>{item.estimatedValue ? money.format(item.estimatedValue) : 'Unverified'}</td><td>{item.score ?? 'Not scored'}</td><td><span className={`status-badge status-${item.status.toLowerCase()}`}>{labelForStatus(item.status)}</span></td><td className="text-end"><button className="btn btn-sm btn-outline-secondary" type="button" onClick={() => onOpen(item.id)}>Review</button><button className="btn btn-sm btn-outline-danger ms-2" type="button" onClick={() => setDeleteTarget(item)}>Remove</button></td></tr>)}{!visible.length && <tr><td colSpan={6} className="text-center py-5 text-secondary">No sample opportunities match these filters.</td></tr>}</tbody></table></div></section>{deleteTarget && <DemoConfirm title="Remove this demo opportunity?" description="This only removes the synthetic item from this browser session. Refreshing a new session restores the default demo data." onCancel={() => setDeleteTarget(null)} onConfirm={() => { setState((current) => ({ ...current, opportunities: current.opportunities.filter((item) => item.id !== deleteTarget.id) })); setDeleteTarget(null) }} />}</div>
}

function DemoOpportunityDetail({ opportunity, onBack, onChange }: { opportunity: DemoOpportunity; onBack: () => void; onChange: (update: Partial<DemoOpportunity>) => void }) {
  const [note, setNote] = useState('')
  const reviewStates: DemoOpportunity['status'][] = ['RESEARCHING', 'NURTURE', 'REJECTED']
  const dimensions = [['Contract economics', 23], ['Capability fit', 18], ['Client access', 13], ['Contract type', 14], ['Scope quality', 9], ['Timing', 8], ['Risk & confidence', 4]]
  return <div className="page-container"><button className="btn btn-link px-0 mb-3" type="button" onClick={onBack}>← Back to demo queue</button><PageHeader title={opportunity.title} eyebrow="Demo opportunity detail"><p className="text-secondary mb-0">Fictional evidence and workflow data for a safe portfolio walkthrough.</p></PageHeader><DemoNotice /><div className="row g-4"><div className="col-lg-8"><section className="card surface-card"><div className="card-body p-4"><h2 className="h5">Opportunity evidence</h2><p>{opportunity.summary}</p><dl className="detail-grid"><div><dt>Client</dt><dd>{opportunity.clientName}</dd></div><div><dt>Source / type</dt><dd>{labelForType(opportunity.contractType)}</dd></div><div><dt>Estimated value</dt><dd>{opportunity.estimatedValue ? money.format(opportunity.estimatedValue) : 'Unverified'}</dd></div><div><dt>Jurisdiction</dt><dd>{opportunity.jurisdiction}</dd></div><div><dt>Source URL</dt><dd><span className="text-secondary small">{opportunity.sourceUrl}</span></dd></div><div><dt>Evidence status</dt><dd>Synthetic / not actionable</dd></div></dl><div className="alert alert-secondary small mb-0"><strong>Captured demo evidence:</strong> {opportunity.evidence}</div></div></section><section className="card surface-card mt-4"><div className="card-body p-4"><h2 className="h5">Review controls</h2><p className="small text-secondary">These controls simulate human review only. They cannot contact anyone or create a real pursuit.</p><div className="d-flex flex-wrap gap-2">{reviewStates.map((state) => <button key={state} className="btn btn-outline-secondary btn-sm" type="button" onClick={() => onChange({ status: state })}>Mark {labelForStatus(state)}</button>)}{!opportunity.hasPursuit && <button className="btn btn-primary btn-sm" type="button" onClick={() => onChange({ status: 'QUALIFIED', hasPursuit: true, nextAction: 'Schedule a fictional internal scope review.' })}>Simulate qualification</button>}</div></div></section><section className="card surface-card mt-4"><div className="card-body p-4"><h2 className="h5">Sample activity and notes</h2>{opportunity.notes.length ? <ul className="activity-list mb-3">{opportunity.notes.map((item, index) => <li key={`${item}-${index}`}>{item}<small>Stored in this browser session only</small></li>)}</ul> : <p className="text-secondary small">No sample notes yet.</p>}<form className="d-flex gap-2" onSubmit={(event) => { event.preventDefault(); if (!note.trim()) return; onChange({ notes: [...opportunity.notes, note.trim()] }); setNote('') }}><label className="visually-hidden" htmlFor="demo-note">Add a demo note</label><input id="demo-note" className="form-control" maxLength={240} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add a session-only note" /><button className="btn btn-outline-primary" type="submit">Add</button></form></div></section></div><div className="col-lg-4"><section className="card surface-card"><div className="card-body p-4"><p className="eyebrow">Explainable score</p><h2 className="h5">{opportunity.score ?? 'Unscored'} / 100</h2><p className="small text-secondary">Sample deterministic scoring breakdown; no inference or live evidence is used.</p><div className="vstack gap-2">{dimensions.map(([label, contribution]) => <div className="score-dimension" key={label as string}><span>{label}</span><strong>{contribution as number}</strong></div>)}</div></div></section><section className="card surface-card mt-4"><div className="card-body p-4"><h2 className="h6">Recommended next action</h2><p className="mb-0">{opportunity.nextAction}</p></div></section></div></div></div>
}

function DemoReferralIntake({ onCreate }: { onCreate: (opportunity: DemoOpportunity) => void }) {
  const [client, setClient] = useState(''); const [title, setTitle] = useState(''); const [message, setMessage] = useState<string | null>(null)
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const safeClient = client.trim() || 'New Sample Client'; const safeTitle = title.trim() || 'Sample referral opportunity'; const id = `demo-referral-${Date.now()}`; onCreate({ id, title: `Sample: ${safeTitle.replace(/^sample:\s*/i, '')}`, clientName: `${safeClient.replace(/\s*\(sample\)$/i, '')} (Sample)`, contractType: 'REFERRAL', status: 'QUALIFIED', estimatedValue: 35_000, score: 90, jurisdiction: 'US', summary: 'A session-only fictional referral created through the demo form.', sourceUrl: 'https://example.invalid/demo/referral', evidence: 'Synthetic referral attribution; this record never leaves the current browser session.', nextAction: 'Confirm the sample introduction context.', hasPursuit: true, notes: ['Created through the interactive demo referral form.'] }); setMessage('Sample referral created locally. Opening the demo record…') }
  return <div className="page-container"><PageHeader title="Referral intake" eyebrow="Demo CRM intake"><p className="text-secondary mb-0">Try a safe, fictional referral workflow without submitting information to the production CRM.</p></PageHeader><DemoNotice /><section className="card surface-card settings-card"><div className="card-body p-4"><h2 className="h5">Create a sample referral</h2><form onSubmit={submit}><label className="form-label d-block">Sample client organization<input className="form-control" value={client} onChange={(event) => setClient(event.target.value)} placeholder="Example: Meridian Operations" maxLength={100} /></label><label className="form-label d-block mt-3">Sample project title<input className="form-control" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Example: Intake workflow automation" maxLength={140} /></label><div className="fact-checks mt-3 small"><strong>Demo qualification inputs</strong><ul className="mb-0 mt-2"><li>Fixed-price and milestone-ready: simulated</li><li>Capability fit: simulated</li><li>Budget, client, and referral attribution: fictional</li></ul></div><button className="btn btn-primary mt-3" type="submit">Create session-only sample</button>{message && <div className="alert alert-success small mt-3 mb-0" role="status">{message}</div>}</form></div></section></div>
}

function DemoPipeline({ opportunities, onOpen, onChange }: { opportunities: DemoOpportunity[]; onOpen: (id: string) => void; onChange: (id: string, update: Partial<DemoOpportunity>) => void }) {
  const pursuits = opportunities.filter((item) => item.hasPursuit)
  return <div className="page-container"><PageHeader title="Sales pipeline" eyebrow="Demo pipeline"><p className="text-secondary mb-0">Preview controlled deal stages using synthetic, session-only opportunity data.</p></PageHeader><DemoNotice /><section className="card surface-card"><div className="table-responsive"><table className="table align-middle mb-0 queue-table"><thead><tr><th>Opportunity</th><th>Value</th><th>Current stage</th><th>Next action</th><th>Demo control</th></tr></thead><tbody>{pursuits.map((item) => <tr key={item.id}><td><button className="queue-title" type="button" onClick={() => onOpen(item.id)}>{item.title}</button><small className="d-block text-secondary">{item.clientName}</small></td><td>{money.format(item.estimatedValue ?? 0)}</td><td><span className="status-badge status-qualified">{item.status === 'QUALIFIED' ? 'Qualified' : 'In review'}</span></td><td>{item.nextAction}</td><td><button className="btn btn-sm btn-outline-primary" type="button" onClick={() => onChange(item.id, { nextAction: 'Sample follow-up advanced in this browser session.' })}>Advance sample action</button></td></tr>)}{!pursuits.length && <tr><td colSpan={5} className="text-center py-5 text-secondary">Qualify a sample opportunity to demonstrate the pipeline.</td></tr>}</tbody></table></div></section></div>
}

function DemoProposals({ state, setState, onOpen }: { state: DemoState; setState: Dispatch<SetStateAction<DemoState>>; onOpen: (id: string) => void }) {
  const advance = (proposal: DemoProposal) => {
    const next: DemoProposal['status'] = proposal.status === 'DRAFT' ? 'SENT' : proposal.status === 'SENT' ? 'ACCEPTED' : proposal.status === 'ACCEPTED' ? 'CONTRACT_RECORDED' : 'CONTRACT_RECORDED'
    setState((current) => ({ ...current, proposals: current.proposals.map((item) => item.id === proposal.id ? { ...item, status: next } : item) }))
  }
  return <div className="page-container"><PageHeader title="Proposal workspace" eyebrow="Demo proposals"><p className="text-secondary mb-0">See a milestone-based proposal lifecycle without generating, sharing, or signing any real document.</p></PageHeader><DemoNotice /><section className="card surface-card"><div className="card-body p-4"><div className="alert alert-secondary small"><strong>Client-safe sample:</strong> milestones and a fixed client amount are shown; internal estimating rates are never displayed.</div><div className="proposal-list">{state.proposals.map((proposal) => <div className="proposal-row" key={proposal.id}><div><button className="queue-title" type="button" onClick={() => onOpen(proposal.opportunityId)}>Sample proposal · {proposal.title}</button><small>{proposal.clientName} · 3 illustrative milestones · {money.format(proposal.amount)}</small><span className="status-badge status-qualified mt-2">{proposal.status.replaceAll('_', ' ')}</span></div><button className="btn btn-sm btn-outline-primary" type="button" disabled={proposal.status === 'CONTRACT_RECORDED'} onClick={() => advance(proposal)}>{proposal.status === 'DRAFT' ? 'Simulate send' : proposal.status === 'SENT' ? 'Simulate acceptance' : proposal.status === 'ACCEPTED' ? 'Simulate contract record' : 'Recorded'}</button></div>)}</div></div></section></div>
}

function DemoClients({ opportunities, onOpen }: { opportunities: DemoOpportunity[]; onOpen: (id: string) => void }) {
  const groups = [...new Map(opportunities.map((item) => [item.clientName, item])).values()]
  return <div className="page-container"><PageHeader title="Clients" eyebrow="Demo CRM"><p className="text-secondary mb-0">Browse fictional organizations, relationship context, and linked sample opportunities.</p></PageHeader><DemoNotice /><section className="card surface-card"><div className="list-group list-group-flush">{groups.map((item) => <div className="list-group-item client-row d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2" key={item.clientName}><div><strong>{item.clientName}</strong><small>Fictional organization · Verification status: demo/unverified · {item.jurisdiction}</small></div><button className="btn btn-sm btn-outline-primary" type="button" onClick={() => onOpen(item.id)}>View sample opportunity</button></div>)}</div></section></div>
}

function DemoKnowledgeBase() { return <div className="page-container"><PageHeader title="Knowledge Base" eyebrow="Demo guidance"><p className="text-secondary mb-0">Explore the help-library layout with synthetic examples only.</p></PageHeader><DemoNotice /><section className="card surface-card"><div className="card-body p-4"><h2 className="h5">Getting started with opportunity review</h2><p className="text-secondary">The production Knowledge Base is available only to the authenticated workspace owner. This demo view keeps its illustrative article content local and cannot publish or call AI.</p><ol className="mb-0"><li>Review source evidence and unknown facts.</li><li>Run a qualification only when supporting evidence is available.</li><li>Approve a pursuit only after human review.</li></ol></div></section></div> }

function DemoSettings({ state, setState }: { state: DemoState; setState: Dispatch<SetStateAction<DemoState>> }) {
  const [draft, setDraft] = useState(''); const [notice, setNotice] = useState<string | null>(null)
  const defaults = createDemoState().searchTerms
  function addTerm() { const value = draft.trim(); if (!value || state.searchTerms.some((term) => term.toLocaleLowerCase() === value.toLocaleLowerCase())) return; setState((current) => ({ ...current, searchTerms: [...current.searchTerms, value] })); setDraft(''); setNotice('Sample term added to this browser session. No AI or external search was called.') }
  return <div className="page-container"><PageHeader title="Settings" eyebrow="Demo controls"><p className="text-secondary mb-0">Explore search-term administration safely. These controls cannot alter production policy or integrations.</p></PageHeader><DemoNotice /><section className="card surface-card settings-card"><div className="card-body p-4"><p className="eyebrow">Session-only discovery controls</p><h2 className="h5">Sample search terms</h2><p className="small text-secondary">This mirrors configurable discovery terms. The demo never sends them to Google, Abacus.AI, Freelancer, or any other provider.</p><div className="vstack gap-2">{state.searchTerms.map((term) => <div key={term} className="border rounded p-2 d-flex align-items-center justify-content-between gap-2"><span>{term}</span><button className="btn btn-sm btn-outline-danger" type="button" onClick={() => setState((current) => ({ ...current, searchTerms: current.searchTerms.filter((item) => item !== term) }))}>Remove</button></div>)}</div><div className="input-group mt-3"><input className="form-control" maxLength={120} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Add a sample search term" /><button className="btn btn-outline-primary" type="button" onClick={addTerm}>Add</button></div><div className="d-flex flex-wrap gap-2 mt-3"><button className="btn btn-outline-secondary" type="button" onClick={() => { setState((current) => ({ ...current, searchTerms: defaults })); setNotice('Original sample terms restored for this browser session.') }}>Restore defaults</button><button className="btn btn-outline-danger" type="button" onClick={() => { setState((current) => ({ ...current, searchTerms: [] })); setNotice('Sample terms cleared only from this browser session.') }}>Clear list</button><button className="btn btn-primary" type="button" onClick={() => { setState((current) => ({ ...current, searchTerms: [...current.searchTerms, 'Sample: AI-assisted supplier intake'] })); setNotice('Simulated AI suggestion added locally. No model call was made.') }}>Try simulated AI suggestion</button></div>{notice && <div className="alert alert-success small mt-3 mb-0" role="status">{notice}</div>}</div></section><section className="card surface-card settings-card mt-4"><div className="card-body p-4"><h2 className="h6">Protected integrations</h2><p className="small text-secondary mb-0">Demo accounts have no integration credentials and cannot enable searches, send communications, change policies, or access production data.</p></div></section></div>
}

function DemoConfirm({ title, description, onCancel, onConfirm }: { title: string; description: string; onCancel: () => void; onConfirm: () => void }) { return <><div className="modal-backdrop show" /><div className="modal d-block" role="dialog" aria-modal="true" aria-labelledby="demo-confirm-title"><div className="modal-dialog modal-dialog-centered"><div className="modal-content"><div className="modal-header"><h2 className="modal-title fs-5" id="demo-confirm-title">{title}</h2></div><div className="modal-body"><p className="mb-0">{description}</p></div><div className="modal-footer"><button className="btn btn-outline-secondary" type="button" onClick={onCancel}>Cancel</button><button className="btn btn-danger" type="button" onClick={onConfirm}>Remove sample</button></div></div></div></div></> }
function DemoEmpty({ onBack }: { onBack: () => void }) { return <div className="page-container"><DemoNotice /><div className="alert alert-secondary">This sample record is no longer in this browser session. <button className="btn btn-link p-0" onClick={onBack}>Return to the demo queue</button>.</div></div> }
