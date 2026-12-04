import { useEffect, useState, type FormEvent } from 'react'
import { PageHeader } from '../../App.js'
import type { OwnerSession } from '../../auth/session.js'
import { CollapsibleSection } from '../../components/ui/CollapsibleSection.js'
import { InfoTooltip } from '../../components/ui/InfoTooltip.js'
import { advanceProposal, createProposal, getProposals, getPursuits, type PipelinePursuit, type ProposalSummary } from '../../lib/api.js'

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const lines = (value: FormDataEntryValue | null) => String(value ?? '').split('\n').map((item) => item.trim()).filter(Boolean)

export function ProposalWorkspace({ session, requestSignIn }: { session: OwnerSession | null; requestSignIn: () => void }) {
  const [proposals, setProposals] = useState<ProposalSummary[]>([])
  const [pursuits, setPursuits] = useState<PipelinePursuit[]>([])
  const [message, setMessage] = useState<{ kind: 'success' | 'danger'; text: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  async function load() {
    if (!session) return
    setLoading(true); setMessage(null)
    try {
      const token = await session.token()
      const [proposalResult, pursuitResult] = await Promise.all([getProposals(token), getPursuits(token, {})])
      setProposals(proposalResult.proposals)
      setPursuits(pursuitResult.pursuits.filter((pursuit) => !['SIGNED', 'LOST', 'WITHDRAWN', 'DISQUALIFIED'].includes(pursuit.currentStage)))
    } catch (cause) {
      setMessage({ kind: 'danger', text: cause instanceof Error ? cause.message : 'Unable to load proposal workspace.' })
    } finally { setLoading(false) }
  }

  useEffect(() => { if (session) void load() }, [session])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!session) return
    const form = event.currentTarget
    if (!form.checkValidity()) { form.reportValidity(); return }
    const fields = new FormData(form)
    setSaving(true); setMessage(null)
    try {
      const response = await createProposal(await session.token(), {
        pursuitId: String(fields.get('pursuitId')),
        clientLegalName: String(fields.get('clientLegalName')).trim(),
        currency: String(fields.get('currency')),
        validityDays: Number(fields.get('validityDays')),
        milestones: [{
          objective: String(fields.get('objective')).trim(),
          deliverables: lines(fields.get('deliverables')),
          acceptanceCriteria: lines(fields.get('acceptanceCriteria')),
          internalHours: Number(fields.get('internalHours')),
          reserveAmount: Number(fields.get('reserveAmount')),
          thirdPartyCost: Number(fields.get('thirdPartyCost')),
          clientAmount: Number(fields.get('clientAmount')),
          paymentTrigger: String(fields.get('paymentTrigger')).trim(),
        }],
      })
      setMessage({ kind: 'success', text: `Draft v${response.proposal.version} was saved internally. It has not been sent to the client.` })
      form.reset()
      await load()
    } catch (cause) {
      setMessage({ kind: 'danger', text: cause instanceof Error ? cause.message : 'Unable to save proposal draft.' })
    } finally { setSaving(false) }
  }

  async function advance(proposal: ProposalSummary, action: 'send' | 'accept' | 'record-contract') {
    if (!session) return
    const labels = { send: 'mark this draft as sent', accept: 'record client acceptance', 'record-contract': 'record a signed contract' }
    if (!window.confirm(`Confirm: ${labels[action]}. This records an internal business event and does not send anything externally.`)) return
    setSaving(true); setMessage(null)
    try {
      await advanceProposal(await session.token(), proposal.id, action)
      setMessage({ kind: 'success', text: action === 'send' ? 'Proposal status recorded as sent.' : action === 'accept' ? 'Proposal acceptance recorded.' : 'Signed contract evidence recorded. You may now move the pursuit to Signed in the opportunity workflow.' })
      await load()
    } catch (cause) {
      setMessage({ kind: 'danger', text: cause instanceof Error ? cause.message : 'Unable to update proposal status.' })
    } finally { setSaving(false) }
  }

  if (!session) return <div className="page-container"><PageHeader title="Proposal workspace" eyebrow="Internal drafting · Human review required"><p className="text-secondary mb-0">Create versioned fixed-price milestone drafts. Saving is internal only—no document, email, or signature request is sent.</p></PageHeader><section className="card surface-card"><div className="card-body p-5 text-center"><h2 className="h5">Sign in to prepare proposals</h2><p className="text-secondary">Proposal drafts and internal estimates are restricted to the account owner.</p><button className="btn btn-primary" type="button" onClick={requestSignIn}>Sign in</button></div></section></div>

  return <div className="page-container proposal-workspace-page"><PageHeader title="Proposal workspace" eyebrow="Internal drafting · Human review required"><p className="text-secondary mb-0">Create fixed-price, milestone-based proposal drafts. Human approval is required before any external action.</p></PageHeader><div className="row g-3 mb-4"><WorkspaceMetric label="Internal drafts" value={String(proposals.filter((proposal) => proposal.status === 'DRAFT').length)} help="Saved drafts that have not been recorded as sent." /><WorkspaceMetric label="Active pursuits" value={String(pursuits.length)} help="Eligible active pursuits that can be selected for a proposal draft." /><WorkspaceMetric label="Recorded contracts" value={String(proposals.filter((proposal) => proposal.contractRecorded).length)} help="Internal records of proposals associated with signed-contract evidence." /><WorkspaceMetric label="External delivery" value="Manual" help="This workspace never sends a document, signature request, or client communication." /></div><CollapsibleSection title="Project scope & milestone pricing" description="Create an internal proposal draft with client-safe fixed prices and acceptance criteria." help="Internal delivery hours, reserves, and third-party costs are planning inputs. They are not client-facing outputs, and the confidential internal hourly rate is never displayed." defaultOpen>
    <form onSubmit={submit} className="proposal-form"><div className="row g-3"><label className="col-lg-7 form-label">Pursuit<select className="form-select" name="pursuitId" required defaultValue=""><option value="" disabled>Select an active pursuit</option>{pursuits.map((pursuit) => <option key={pursuit.id} value={pursuit.id}>{pursuit.clientName} — {pursuit.title}</option>)}</select></label><label className="col-lg-5 form-label">Client legal name<input className="form-control" name="clientLegalName" required /></label><label className="col-md-6 form-label">Currency<select className="form-select" name="currency" defaultValue="USD"><option value="USD">USD</option><option value="EUR">EUR</option><option value="GBP">GBP</option></select></label><label className="col-md-6 form-label">Validity period (days)<input className="form-control" name="validityDays" type="number" min="1" max="365" defaultValue="30" required /></label><div className="col-12"><hr className="my-1 border-secondary-subtle" /><h3 className="h6 mt-3 mb-0">Milestone 1</h3><p className="small text-secondary mb-0">Define an independently accepted outcome and its client-facing fixed price.</p></div><label className="col-12 form-label">Objective<input className="form-control" name="objective" required placeholder="Outcome the client will receive" /></label><label className="col-md-6 form-label">Deliverables <span className="text-secondary fw-normal">(one per line)</span><textarea className="form-control" name="deliverables" rows={4} required /></label><label className="col-md-6 form-label">Acceptance criteria <span className="text-secondary fw-normal">(one per line)</span><textarea className="form-control" name="acceptanceCriteria" rows={4} required /></label><label className="col-md-4 form-label">Internal delivery hours <InfoTooltip label="About internal delivery hours">For private capacity planning only. It is never included in client-facing material.</InfoTooltip><input className="form-control" name="internalHours" type="number" min="0" step="0.25" defaultValue="0" required /></label><label className="col-md-4 form-label">Reserve (USD)<input className="form-control" name="reserveAmount" type="number" min="0" step="0.01" defaultValue="0" required /></label><label className="col-md-4 form-label">Third-party cost (USD)<input className="form-control" name="thirdPartyCost" type="number" min="0" step="0.01" defaultValue="0" required /></label><label className="col-md-6 form-label">Client milestone amount<input className="form-control" name="clientAmount" type="number" min="0" step="0.01" required /></label><label className="col-md-6 form-label">Payment trigger<input className="form-control" name="paymentTrigger" required placeholder="Upon written acceptance" /></label><div className="col-12 d-flex flex-wrap gap-2"><button className="btn btn-primary" disabled={saving || !pursuits.length}>{saving ? 'Saving draft…' : 'Save internal draft'}</button><span className="small text-secondary align-self-center">Saving is internal only. Sending, acceptance, and contract recording each require a separate confirmation.</span></div></div></form>
  </CollapsibleSection><CollapsibleSection title="Drafts, approvals & version history" description="Review the saved proposal lifecycle in one full-width workspace." help="These buttons record internal lifecycle events only. They never email a client, create a signing request, or generate an external document." defaultOpen className="mt-4"><div className="proposal-list">{loading ? <p className="text-secondary mb-0">Loading drafts…</p> : proposals.length ? proposals.map((proposal) => <article key={proposal.id} className="proposal-row"><div><strong>{proposal.title}</strong><small>{proposal.clientName} · v{proposal.version} · {proposal.contractRecorded ? 'CONTRACT RECORDED' : proposal.status}</small><small>{proposal.milestoneCount} milestone{proposal.milestoneCount === 1 ? '' : 's'} · valid {proposal.validityDays} days</small>{!proposal.contractRecorded && <div className="mt-2">{proposal.status === 'DRAFT' && <button className="btn btn-sm btn-outline-primary" disabled={saving} onClick={() => void advance(proposal, 'send')}>Mark sent</button>}{proposal.status === 'SENT' && <button className="btn btn-sm btn-outline-primary" disabled={saving} onClick={() => void advance(proposal, 'accept')}>Record acceptance</button>}{proposal.status === 'ACCEPTED' && <button className="btn btn-sm btn-success" disabled={saving} onClick={() => void advance(proposal, 'record-contract')}>Record signed contract</button>}</div>}</div><strong>{money.format(proposal.clientTotal)}</strong></article>) : <p className="text-secondary mb-0">No proposal drafts yet. Start with an active pursuit.</p>}</div></CollapsibleSection>{message && <div className={`alert alert-${message.kind} mt-4`} role="status">{message.text}</div>}</div>
}

function WorkspaceMetric({ label, value, help }: { label: string; value: string; help: string }) { return <div className="col-sm-6 col-xl-3"><div className="pipeline-metric"><span>{label} <InfoTooltip label={`About ${label}`}>{help}</InfoTooltip></span><strong>{value}</strong></div></div> }
