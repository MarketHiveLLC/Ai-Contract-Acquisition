import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import { isFirebaseConfigured, observeAuth, requestEmailVerification, requestPasswordReset, signIn, signOutUser } from './auth/firebase.js'
import type { OwnerSession } from './auth/session.js'
import { ReferralIntake } from './features/referrals/ReferralIntake.js'
import { OpportunityQueue } from './features/opportunities/OpportunityQueue.js'
import { OpportunityDetail } from './features/opportunities/OpportunityDetail.js'
import type { DiscoveryDraft } from './features/discovery/discovery-draft.js'
import { SettingsPage } from './features/settings/SettingsPage.js'
import { SalesPipeline } from './features/pipeline/SalesPipeline.js'
import { ProposalWorkspace } from './features/proposals/ProposalWorkspace.js'
import { Clients } from './features/clients/ClientProfile.js'
import { TodayDashboard } from './features/dashboard/TodayDashboard.js'
import { DemoWorkspace, type DemoScreen } from './features/demo/DemoWorkspace.js'
import { getKnowledgeBaseSearchArticles, KnowledgeBase } from './features/knowledge-base/KnowledgeBase.js'
import { FormHelp } from './components/ui/FormHelp.js'
import { InfoTooltip } from './components/ui/InfoTooltip.js'
import logoUrl from './assets/ai-contract-acquisition-agent-logo.png'

type Screen = 'Today' | 'Opportunity Queue' | 'Referral Intake' | 'Sales Pipeline' | 'Proposals' | 'Clients' | 'Knowledge Base' | 'Settings'
const navigation: { screen: Screen; phase: string }[] = [
  { screen: 'Today', phase: 'Dashboard' }, { screen: 'Opportunity Queue', phase: 'Discovery' }, { screen: 'Referral Intake', phase: 'CRM intake' },
  { screen: 'Sales Pipeline', phase: 'Pipeline' }, { screen: 'Proposals', phase: 'Proposals' }, { screen: 'Clients', phase: 'CRM' }, { screen: 'Knowledge Base', phase: 'Guidance' }, { screen: 'Settings', phase: 'Configuration' },
]
const globalPageSuggestions: { screen: Screen; title: string; description: string; keywords: string[] }[] = [
  { screen: 'Today', title: 'Today Dashboard', description: 'Priorities, due tasks, and pipeline health.', keywords: ['dashboard', 'today', 'tasks', 'priorities'] },
  { screen: 'Opportunity Queue', title: 'Opportunity Queue', description: 'Review and qualify private-sector opportunities.', keywords: ['opportunity', 'opportunities', 'discovery', 'queue', 'contracts'] },
  { screen: 'Referral Intake', title: 'Referral Intake', description: 'Capture referral attribution and client details.', keywords: ['referral', 'referrals', 'intake', 'client'] },
  { screen: 'Sales Pipeline', title: 'Sales Pipeline', description: 'Track qualified pursuits through deal stages.', keywords: ['pipeline', 'pursuits', 'stages', 'sales'] },
  { screen: 'Proposals', title: 'Proposal Workspace', description: 'Prepare internal fixed-price milestone proposals.', keywords: ['proposal', 'proposals', 'milestones', 'pricing'] },
  { screen: 'Clients', title: 'Clients', description: 'Manage organizations, contacts, and relationships.', keywords: ['client', 'clients', 'organization', 'contacts', 'crm'] },
  { screen: 'Knowledge Base', title: 'Knowledge Base', description: 'Browse internal guidance and article drafts.', keywords: ['knowledge', 'articles', 'guidance', 'help'] },
  { screen: 'Settings', title: 'Settings', description: 'Manage discovery, scoring, AI, and integrations.', keywords: ['settings', 'configuration', 'search terms', 'integrations', 'ai'] },
]
type GlobalSearchResult = { id: string; kind: 'PAGE' | 'ARTICLE'; title: string; description: string; category?: string; screen?: Screen; articleId?: string }

export function globalSearchResults(query: string): GlobalSearchResult[] {
  const normalized = query.trim().toLowerCase()
  const matches = (value: string) => !normalized || value.toLowerCase().includes(normalized)
  const pages = globalPageSuggestions
    .filter((page) => matches(`${page.title} ${page.description} ${page.keywords.join(' ')}`))
    .map((page) => ({ id: `page-${page.screen}`, kind: 'PAGE' as const, title: page.title, description: page.description, screen: page.screen }))
  const articles = getKnowledgeBaseSearchArticles()
    .filter((article) => article.status !== 'ARCHIVED' && matches(`${article.title} ${article.description} ${article.category} ${article.tags.join(' ')}`))
    .slice(0, 6)
    .map((article) => ({ id: `article-${article.id}`, kind: 'ARTICLE' as const, title: article.title, description: article.description, category: article.category, articleId: article.id }))
  return [...pages, ...articles]
}
const demoAccountEmail = (import.meta.env.VITE_DEMO_ACCOUNT_EMAIL ?? 'info.andrewolson@gmail.com').trim().toLowerCase()

export function App() {
  const [screen, setScreen] = useState<Screen>('Today')
  const [user, setUser] = useState<User | null>(null)
  const [showSignIn, setShowSignIn] = useState(false)
  const [opportunityId, setOpportunityId] = useState<string | null>(null)
  const [discoveryDraft, setDiscoveryDraft] = useState<DiscoveryDraft | null>(null)
  const [knowledgeBaseArticleId, setKnowledgeBaseArticleId] = useState<string | null>(null)
  const [, forceAuthRefresh] = useState(0)
  useEffect(() => isFirebaseConfigured ? observeAuth(setUser) : undefined, [])
  const isEmailVerified = user?.emailVerified === true
  const isDemoSession = Boolean(user && isEmailVerified && user.email?.trim().toLowerCase() === demoAccountEmail)
  const session: OwnerSession | null = user && isEmailVerified ? { email: user.email ?? 'Account owner', token: () => user.getIdToken() } : null
  function navigateTo(screen: Screen) { setOpportunityId(null); setDiscoveryDraft(null); setKnowledgeBaseArticleId(null); setScreen(screen) }
  function openKnowledgeBaseArticle(articleId: string) { setOpportunityId(null); setDiscoveryDraft(null); setKnowledgeBaseArticleId(articleId); setScreen('Knowledge Base') }
  return <div className="app-shell min-vh-100">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <aside className="app-sidebar d-flex flex-column" aria-label="Primary navigation">
      <div className="brand px-3 py-4"><img className="brand-logo" src={logoUrl} alt="AI Contract Acquisition Agent" /><span><strong>AI Contract<br />Acquisition Agent</strong><small>Contract intelligence</small></span></div>
      <nav className="nav nav-pills flex-column gap-1 px-2">{navigation.map(({ screen: item, phase }) => <button key={item} type="button" className={`nav-link text-start ${screen === item ? 'active' : ''}`} onClick={() => navigateTo(item)}><span>{item}</span><small>{phase}</small></button>)}</nav>
      <div className="mt-auto px-3 py-4 sidebar-footer"><span className={`status-dot ${session ? '' : 'status-dot-muted'}`} aria-hidden="true" /> {user ? user.email : 'Sign-in required'}<small>{isDemoSession ? 'Interactive demo · Session-only data' : session ? 'Superadmin session active' : user ? 'Email verification required' : isFirebaseConfigured ? 'Sign in to submit changes' : 'Firebase configuration pending'}</small>{user ? <button className="sidebar-action" type="button" onClick={() => void signOutUser()}>Sign out</button> : <button className="sidebar-action" type="button" onClick={() => setShowSignIn(true)} disabled={!isFirebaseConfigured}>Sign in</button>}</div>
    </aside>
    <main id="main-content" className="app-main">
      <GlobalHeader session={session} isDemoSession={isDemoSession} userNeedsVerification={Boolean(user && !isEmailVerified)} onSignIn={() => setShowSignIn(true)} onNavigate={navigateTo} onOpenArticle={openKnowledgeBaseArticle} />
      {showSignIn && <SignInPanel onClose={() => setShowSignIn(false)} onSuccess={() => setShowSignIn(false)} />}
      {user && !isEmailVerified && <EmailVerificationPanel user={user} onVerified={() => forceAuthRefresh((revision) => revision + 1)} />}
      {isDemoSession && session ? <DemoWorkspace screen={screen as DemoScreen} opportunityId={opportunityId} onOpenOpportunity={setOpportunityId} onBack={() => setOpportunityId(null)} /> : opportunityId && session ? <OpportunityDetail id={opportunityId} session={session} onBack={() => setOpportunityId(null)} /> : screen === 'Today' ? <TodayDashboard session={session} requestSignIn={() => setShowSignIn(true)} onOpenOpportunity={setOpportunityId} /> : screen === 'Referral Intake' ? <ReferralIntake session={session} requestSignIn={() => setShowSignIn(true)} /> : screen === 'Opportunity Queue' ? <OpportunityQueue session={session} requestSignIn={() => setShowSignIn(true)} onOpen={setOpportunityId} discoveryDraft={discoveryDraft} onDiscardDiscoveryDraft={() => setDiscoveryDraft(null)} /> : screen === 'Sales Pipeline' ? <SalesPipeline session={session} requestSignIn={() => setShowSignIn(true)} onOpen={setOpportunityId} /> : screen === 'Proposals' ? <ProposalWorkspace session={session} requestSignIn={() => setShowSignIn(true)} /> : screen === 'Clients' ? <Clients session={session} requestSignIn={() => setShowSignIn(true)} onOpenOpportunity={setOpportunityId} /> : screen === 'Knowledge Base' ? <KnowledgeBase session={session} requestSignIn={() => setShowSignIn(true)} openArticleId={knowledgeBaseArticleId} onArticleOpened={() => setKnowledgeBaseArticleId(null)} /> : screen === 'Settings' ? <SettingsPage session={session} requestSignIn={() => setShowSignIn(true)} onReviewSearchResult={(draft) => { setDiscoveryDraft(draft); setOpportunityId(null); setKnowledgeBaseArticleId(null); setScreen('Opportunity Queue') }} onSavedSearchResult={(id) => { setDiscoveryDraft(null); setKnowledgeBaseArticleId(null); setScreen('Opportunity Queue'); setOpportunityId(id) }} /> : <ComingSoon screen={screen} />}
    </main>
  </div>
}

function GlobalHeader({ session, isDemoSession, userNeedsVerification, onSignIn, onNavigate, onOpenArticle }: { session: OwnerSession | null; isDemoSession: boolean; userNeedsVerification: boolean; onSignIn: () => void; onNavigate: (screen: Screen) => void; onOpenArticle: (articleId: string) => void }) {
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const results = globalSearchResults(query)
  const pageResults = results.filter((result) => result.kind === 'PAGE')
  const articleResults = results.filter((result) => result.kind === 'ARTICLE')

  useEffect(() => {
    function focusSearch(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        inputRef.current?.focus()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  function choose(result: GlobalSearchResult) {
    if (result.kind === 'PAGE' && result.screen) onNavigate(result.screen)
    if (result.kind === 'ARTICLE' && result.articleId) onOpenArticle(result.articleId)
    setOpen(false)
    setActiveIndex(-1)
    setQuery('')
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = results[activeIndex] ?? results[0]
    if (result) choose(result)
    else setNotice(`No page or Knowledge Base article matches “${query.trim()}”.`)
  }

  function navigateResults(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((current) => results.length ? (current + 1 + results.length) % results.length : -1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((current) => results.length ? (current - 1 + results.length) % results.length : -1)
    } else if (event.key === 'Escape') {
      setOpen(false)
      setActiveIndex(-1)
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      const result = results[activeIndex] ?? results[0]
      if (result) choose(result)
    }
  }

  function renderResult(result: GlobalSearchResult) {
    const index = results.indexOf(result)
    const active = index === activeIndex
    return <button key={result.id} id={`global-search-result-${index}`} className={`global-search-result ${active ? 'is-active' : ''}`} type="button" role="option" aria-selected={active} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(result)}><span className="global-search-result-icon" aria-hidden="true">{result.kind === 'PAGE' ? '▧' : '▤'}</span><span className="global-search-result-copy"><strong>{result.title}</strong><small>{result.description}</small></span><span className="global-search-result-meta">{result.kind === 'PAGE' ? 'Page' : result.category}</span></button>
  }

  return <header className="global-header"><form className="global-search" onSubmit={search}><label className="visually-hidden" htmlFor="global-search">Search pages or Knowledge Base articles</label><span aria-hidden="true">⌕</span><input ref={inputRef} id="global-search" name="globalSearch" value={query} autoComplete="off" role="combobox" aria-autocomplete="list" aria-controls="global-search-results" aria-expanded={open} aria-activedescendant={activeIndex >= 0 ? `global-search-result-${activeIndex}` : undefined} placeholder="Search pages or Knowledge Base articles…" onFocus={() => setOpen(true)} onChange={(event) => { setQuery(event.target.value); setActiveIndex(-1); setOpen(true) }} onKeyDown={navigateResults} /><InfoTooltip label="About global search">Search pages and Knowledge Base articles by title, category, tag, or description. Select a result to open the relevant workspace or article.</InfoTooltip><kbd>⌘ K</kbd>{open && <div id="global-search-results" className="global-search-results" role="listbox" aria-label="Search suggestions">{pageResults.length > 0 && <div className="global-search-group"><p>Page suggestions</p>{pageResults.map(renderResult)}</div>}{articleResults.length > 0 && <div className="global-search-group"><p>Knowledge Base articles</p>{articleResults.map(renderResult)}</div>}{!results.length && <p className="global-search-empty">No matching pages or Knowledge Base articles.</p>}</div>}</form><div className="global-header-actions"><button className="header-icon-button" type="button" title="Notifications are not configured locally" onClick={() => setNotice('Notifications are unavailable in the local redesign environment.')}>♧<span className="visually-hidden">Notifications</span></button><button className="header-icon-button" type="button" title="Open contextual help" onClick={() => setNotice('Use the information icons beside a field or workflow for contextual guidance.')}>?<span className="visually-hidden">Help</span></button><span className="header-user">{session ? <><span className="header-avatar">{session.email.slice(0, 2).toUpperCase()}</span><span>{isDemoSession ? 'Demo workspace' : session.email}</span></> : userNeedsVerification ? 'Verify email to activate access' : <button className="btn btn-sm btn-outline-primary" type="button" onClick={onSignIn}>Sign in</button>}</span></div>{notice && <div className="global-notice" role="status">{notice}<button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">×</button></div>}</header>
}

function SignInPanel({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [saving, setSaving] = useState(false); const [resetting, setResetting] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); setError(null); setNotice(null); try { await signIn(email, password); onSuccess() } catch (cause) { setError(authErrorMessage(cause)) } finally { setSaving(false) } }
  async function resetPassword() { if (!email) { setError('Enter your email address first, then request a password reset.'); return } setResetting(true); setError(null); setNotice(null); try { await requestPasswordReset(email); setNotice('If an account exists for this address, Firebase has sent password-reset instructions. Check your inbox and spam folder.') } catch (cause) { setError(passwordResetErrorMessage(cause)) } finally { setResetting(false) } }
  return <section className="sign-in-panel" aria-labelledby="sign-in-title"><div className="sign-in-card"><button className="btn-close float-end" type="button" aria-label="Close sign in" onClick={onClose} /><p className="eyebrow">Secure access</p><h1 className="h4" id="sign-in-title">Sign in to AI Contract Acquisition Agent</h1><p className="text-secondary small">Configured staff accounts can use the CRM. The designated demo account opens a separate synthetic workspace with browser-session-only data.</p><form onSubmit={submit}><FormHelp>Use your configured Firebase email and password to open the appropriate workspace. Signing in does not change business records; the designated demo account uses synthetic browser-session data only.</FormHelp><label className="form-label d-block">Email<input className="form-control" type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label className="form-label d-block">Password<input className="form-control" type="password" name="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>{error && <div className="alert alert-danger small" role="alert">{error}</div>}{notice && <div className="alert alert-success small" role="status">{notice}</div>}<button className="btn btn-primary w-100" disabled={saving || resetting} type="submit">{saving ? 'Signing in…' : 'Sign in'}</button><button className="btn btn-link btn-sm w-100 mt-2" disabled={saving || resetting} type="button" onClick={() => void resetPassword()}>{resetting ? 'Requesting reset…' : 'Forgot password?'}</button></form></div></section>
}
function authErrorMessage(cause: unknown) {
  const code = typeof cause === 'object' && cause && 'code' in cause ? String(cause.code) : ''
  if (code === 'auth/operation-not-allowed') return 'Email/password sign-in is disabled in Firebase Authentication. Enable the Email/Password provider, then try again.'
  if (code === 'auth/invalid-api-key') return 'The Firebase API key is invalid for this project configuration.'
  if (code === 'auth/unauthorized-domain') return 'This local address is not authorized in Firebase Authentication. Add 127.0.0.1 to the project’s authorized domains, then try again.'
  if (code === 'auth/network-request-failed') return 'Firebase could not be reached. Check your network connection and try again.'
  if (code === 'auth/too-many-requests') return 'Firebase has temporarily limited sign-in attempts. Wait a few minutes or reset the account password in Firebase, then try again.'
  if (code === 'auth/invalid-credential' || code === 'auth/user-not-found' || code === 'auth/wrong-password') return 'Firebase did not accept that email and password. Confirm the account exists in this project or reset its password.'
  return `Unable to sign in${code ? ` (${code})` : ''}. Check the Firebase Authentication configuration and try again.`
}
function passwordResetErrorMessage(cause: unknown) {
  const code = typeof cause === 'object' && cause && 'code' in cause ? String(cause.code) : ''
  if (code === 'auth/operation-not-allowed') return 'Password reset is unavailable because Email/Password sign-in is disabled in Firebase Authentication.'
  return `Firebase could not request a password reset${code ? ` (${code})` : ''}. Check the Firebase Authentication configuration and try again.`
}
function EmailVerificationPanel({ user, onVerified }: { user: User; onVerified: () => void }) {
  const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null); const [sending, setSending] = useState(false); const [checking, setChecking] = useState(false)
  async function sendVerification() { setSending(true); setError(null); setNotice(null); try { await requestEmailVerification(user); setNotice('Verification instructions were sent to your email address. Open the link, then return here and confirm verification.') } catch (cause) { const code = typeof cause === 'object' && cause && 'code' in cause ? String(cause.code) : ''; setError(`Firebase could not send the verification email${code ? ` (${code})` : ''}.`) } finally { setSending(false) } }
  async function checkVerification() { setChecking(true); setError(null); try { await user.reload(); if (user.emailVerified) onVerified(); else setError('Your email is not verified yet. Open the link in the Firebase email, then try again.') } finally { setChecking(false) } }
  return <section className="page-container pt-0" aria-labelledby="verification-title"><div className="alert alert-warning border-warning-subtle shadow-sm"><h1 className="h5" id="verification-title">Verify your email to activate access</h1><p className="mb-3">Your Firebase identity is registered, but verified email is required before the application permits any protected workspace access.</p>{error && <div className="alert alert-danger small" role="alert">{error}</div>}{notice && <div className="alert alert-success small" role="status">{notice}</div>}<div className="d-flex flex-wrap gap-2"><button className="btn btn-primary btn-sm" type="button" disabled={sending || checking} onClick={() => void sendVerification()}>{sending ? 'Sending…' : 'Send verification email'}</button><button className="btn btn-outline-secondary btn-sm" type="button" disabled={sending || checking} onClick={() => void checkVerification()}>{checking ? 'Checking…' : 'I verified my email'}</button></div></div></section>
}
function ComingSoon({ screen }: { screen: Screen }) { return <div className="page-container"><PageHeader title={screen} eyebrow="Application workspace"><p className="text-secondary mb-0">This workflow follows the Referral Intake vertical slice and will be connected to the same persisted CRM data.</p></PageHeader><section className="card surface-card"><div className="card-body p-5 text-center"><p className="eyebrow">In implementation</p><h2 className="h4">{screen} is not yet available</h2><p className="text-secondary mb-0">Use Referral Intake to start the first real CRM workflow.</p></div></section></div> }
const pagePurpose: Record<string, string> = { Today: 'Use the dashboard to review current internal priorities and open the appropriate record. It does not change opportunity, pipeline, or client data.', 'Opportunity Queue': 'Use this workspace to search, review, and filter internal opportunity records. Only explicit actions can add, approve, edit, or remove a record.', 'Referral intake': 'Use this form to preserve referral attribution and enter confirmed details before a human decides whether it belongs in the pipeline.', 'Sales pipeline': 'Use pipeline forms to view or intentionally progress internal pursuits. Stage changes remain controlled and auditable.', 'Proposal workspace': 'Use proposal forms to maintain internal fixed-price, milestone-based drafts. External delivery and signature actions always require separate confirmation.', Clients: 'Use client forms to maintain verified relationship facts and internal CRM context. They never contact a client.', 'Knowledge Base': 'Use Knowledge Base forms to draft, review, and publish internal guidance with explicit superadmin approval.', Settings: 'Use settings forms to configure internal discovery and qualification policies. Changes are versioned and do not activate external services.' }
export function PageHeader({ title, eyebrow, children }: { title: string; eyebrow: string; children?: ReactNode }) { const purpose = pagePurpose[title]; return <header className="page-header d-flex flex-column flex-lg-row gap-3 justify-content-between align-items-lg-start"><div><p className="eyebrow mb-2">{eyebrow}</p><h1 className="h2 mb-2">{title}{purpose && <InfoTooltip label={`About ${title}`}>{purpose}</InfoTooltip>}</h1>{children}</div><span className="badge rounded-pill text-bg-light border align-self-lg-center">Draft workspace</span></header> }
