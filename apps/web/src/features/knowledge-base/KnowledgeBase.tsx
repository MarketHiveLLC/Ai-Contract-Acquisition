import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { OwnerSession } from '../../auth/session.js'
import { PageHeader } from '../../App.js'
import { InfoTooltip } from '../../components/ui/InfoTooltip.js'
import { generateKnowledgeBaseDraft, getIntegrationStatus, type IntegrationStatus, type KnowledgeBaseCategory } from '../../lib/api.js'

const storageKey = 'ai-contract-acquisition.local-knowledge-base.v1'
export const knowledgeBaseCategories = ['Getting Started', 'Opportunity Discovery', 'Qualification', 'Referrals', 'Client Management', 'Sales Pipeline', 'Proposals', 'AI Tools', 'Integrations', 'Troubleshooting'] as const
const categories = knowledgeBaseCategories
type Category = typeof categories[number]
type Status = 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'ARCHIVED'
type Revision = { id: string; at: string; author: string; action: string; content: string }
export type KnowledgeBaseArticle = { id: string; title: string; description: string; category: Category; tags: string[]; content: string; status: Status; author: string; updatedAt: string; revisions: Revision[] }
type Article = KnowledgeBaseArticle
export type KnowledgeBaseSearchArticle = Pick<Article, 'id' | 'title' | 'description' | 'category' | 'tags' | 'status'>
type WriterReadiness = IntegrationStatus['abacusAi']['knowledgeBaseWriter'] | null

export const initialKnowledgeBaseArticles: Article[] = [
  article('getting-started', 'Getting started with opportunity review', 'Learn the evidence-first review process before moving an opportunity into the pipeline.', 'Getting Started', ['review', 'opportunities'], '## Before you begin\n\n1. Open **Opportunity Queue** and select a record.\n2. Read the captured source evidence and identify unknown facts.\n3. Use **Research Further** to record supported facts only.\n4. Run qualification after the evidence supports the required gates.\n\n> Qualification does not contact a client or change a source listing.'),
  article('research-evidence', 'Save evidence and run qualification', 'Keep source facts, reviewer input, and the deterministic score separate.', 'Qualification', ['evidence', 'scoring'], '## Save evidence\n\n1. Capture a factual excerpt and source URL.\n2. Mark only capability, milestone, and source facts that the evidence supports.\n3. Record a rating with a short reviewer rationale.\n4. Run qualification to create a versioned result.\n\n## What happens next\n\nA qualified opportunity still requires human approval before it enters the active pipeline.'),
  article('proposal-milestones', 'Prepare a fixed-price proposal', 'Create client-safe milestone pricing without exposing internal estimates.', 'Proposals', ['milestones', 'pricing'], '## Proposal checklist\n\n1. Define the client outcome and accepted deliverables.\n2. Break the work into independently accepted milestones.\n3. Review client-facing fixed prices and validity dates.\n4. Request internal approval before any external send.\n\nInternal estimating rates remain confidential and are never included in client-facing material.'),
]

function article(id: string, title: string, description: string, category: Category, tags: string[], content: string): Article {
  const at = 'Local preview'
  return { id, title, description, category, tags, content, status: 'PUBLISHED', author: 'Product guidance', updatedAt: at, revisions: [{ id: `${id}-revision-1`, at, author: 'Product guidance', action: 'Published local starter article', content }] }
}

function loadArticles(): Article[] {
  try {
    const raw = localStorage.getItem(storageKey)
    return raw ? JSON.parse(raw) as Article[] : initialKnowledgeBaseArticles
  } catch {
    return initialKnowledgeBaseArticles
  }
}

export function getKnowledgeBaseSearchArticles(): KnowledgeBaseSearchArticle[] {
  return loadArticles().map(({ id, title, description, category, tags, status }) => ({ id, title, description, category, tags, status }))
}

function saveArticles(articles: Article[]) {
  try { localStorage.setItem(storageKey, JSON.stringify(articles)) } catch { /* Keep the active browser session usable if storage is unavailable. */ }
}

function statusLabel(status: Status) { return status === 'IN_REVIEW' ? 'In review' : status[0] + status.slice(1).toLowerCase() }
function nowLabel() { return new Date().toLocaleString() }

/**
 * Keep the Knowledge Base viewer deliberately small and safe: text remains
 * React text nodes, while the Markdown bold convention is rendered as a
 * semantic <strong> element rather than exposed as literal asterisks.
 */
export function inlineMarkdownTokens(value: string) {
  return value.split(/(\*\*[^*\n]+\*\*)/g).filter(Boolean).map((part) => (
    part.startsWith('**') && part.endsWith('**')
      ? { value: part.slice(2, -2), bold: true }
      : { value: part, bold: false }
  ))
}

function renderInlineMarkdown(value: string) {
  return inlineMarkdownTokens(value).map((token, index) => token.bold ? <strong key={index}>{token.value}</strong> : token.value)
}

export function KnowledgeBase({ session, requestSignIn, openArticleId, onArticleOpened }: { session: OwnerSession | null; requestSignIn: () => void; openArticleId?: string | null; onArticleOpened?: () => void }) {
  const [articles, setArticles] = useState<Article[]>(loadArticles)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const [status, setStatus] = useState<Status | ''>('')
  const [selected, setSelected] = useState<Article | null>(null)
  const [editor, setEditor] = useState<Article | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [writerReadiness, setWriterReadiness] = useState<WriterReadiness>(null)

  useEffect(() => saveArticles(articles), [articles])
  useEffect(() => {
    if (!openArticleId) return
    const article = articles.find((item) => item.id === openArticleId)
    if (!article) return
    setSelected(article)
    setEditor(null)
    onArticleOpened?.()
  }, [articles, onArticleOpened, openArticleId])
  useEffect(() => {
    let active = true
    void getIntegrationStatus()
      .then((integrations) => { if (active) setWriterReadiness(integrations.abacusAi.knowledgeBaseWriter ?? null) })
      .catch(() => { if (active) setWriterReadiness(null) })
    return () => { active = false }
  }, [])

  const configuredSuperadmin = import.meta.env.VITE_LOCAL_SUPERADMIN_EMAIL?.trim() || 'andrew@hashalliance.app'
  const isSuperadmin = Boolean(session && session.email.toLowerCase() === configuredSuperadmin.toLowerCase())
  const filtered = useMemo(() => articles.filter((item) => {
    const haystack = `${item.title} ${item.description} ${item.tags.join(' ')} ${item.content}`.toLowerCase()
    return (!query || haystack.includes(query.toLowerCase())) && (!category || item.category === category) && (!status || item.status === status)
  }), [articles, category, query, status])

  function persist(next: Article, action: string) {
    const revision: Revision = { id: crypto.randomUUID(), at: nowLabel(), author: session?.email ?? 'Local editor', action, content: next.content }
    const withRevision = { ...next, updatedAt: revision.at, revisions: [...next.revisions, revision] }
    setArticles((current) => current.some((item) => item.id === next.id) ? current.map((item) => item.id === next.id ? withRevision : item) : [withRevision, ...current])
    setEditor(withRevision)
    setSelected(withRevision)
    setNotice(`${action}. This release stores article edits in this browser; the Abacus.AI call produced only the reviewed draft.`)
  }

  function publish(next: Article) {
    if (!isSuperadmin) return
    if (!window.confirm('Publish this article to this browser’s Knowledge Base library? It will not deploy content or make an external communication.')) return
    persist({ ...next, status: 'PUBLISHED' }, 'Published by superadmin confirmation')
  }

  function archive(next: Article) {
    if (!isSuperadmin) return
    if (!window.confirm('Archive this article from this browser’s active Knowledge Base library?')) return
    persist({ ...next, status: 'ARCHIVED' }, 'Archived by superadmin confirmation')
  }

  const total = articles.length
  const drafts = articles.filter((item) => item.status === 'DRAFT' || item.status === 'IN_REVIEW').length
  const published = articles.filter((item) => item.status === 'PUBLISHED').length
  const writerReady = writerReadiness?.status === 'READY_FOR_SUPERADMIN_DRAFTING'

  return <div className="page-container knowledge-base-page">
    <PageHeader title="Knowledge Base" eyebrow="Guidance and internal enablement">
      <p className="text-secondary mb-0">Browse product guidance or prepare a human-reviewed draft. Abacus.AI is called only when a superadmin explicitly requests a draft.</p>
    </PageHeader>
    <div className="local-only-banner" role="status">
      <strong>Human-controlled AI drafting.</strong> Abacus.AI runs server-side for an explicit superadmin request, returns an editable draft, and never publishes, contacts anyone, or changes a record by itself. Article edits in this release remain browser-local.
    </div>
    {!session ? <section className="card surface-card"><div className="card-body p-5 text-center"><h2 className="h5">Sign in to browse internal guidance</h2><p className="text-secondary">Knowledge Base drafting and article management require an authenticated workspace session.</p><button className="btn btn-primary" onClick={requestSignIn}>Sign in</button></div></section> : <>
      <div className="row g-3 mb-4">
        <KbMetric label="Articles" value={String(total)} help="Published and draft articles stored in this browser." />
        <KbMetric label="Awaiting review" value={String(drafts)} help="Drafts that need a superadmin decision before publication." />
        <KbMetric label="Published" value={String(published)} help="Articles visible in this browser’s Knowledge Base library." />
        <KbMetric label="AI writer" value={writerReady ? 'Ready' : 'Unavailable'} help={writerReadiness?.message ?? 'The writer status could not be loaded. Generating is unavailable until the secure server workflow is ready.'} />
      </div>
      <section className="card surface-card kb-library"><div className="card-body p-4">
        <div className="d-flex flex-column flex-lg-row gap-3 justify-content-between align-items-lg-center">
          <div><p className="eyebrow mb-1">Article library</p><h2 className="h4 mb-0">Find practical guidance</h2></div>
          {isSuperadmin ? <button className="btn btn-primary" type="button" onClick={() => setEditor(blankArticle(session.email))}>New article</button> : <span className="small text-secondary">Only a superadmin can request AI drafts, create, or publish articles.</span>}
        </div>
        <div className="row g-2 mt-3">
          <label className="col-lg-6 form-label">Search articles<InfoTooltip label="How article search works">Searches title, description, category, tags, and article content stored in this browser.</InfoTooltip><input className="form-control" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, keyword, or category" /></label>
          <label className="col-sm-6 col-lg-3 form-label">Category<InfoTooltip label="About categories">Categories make articles easier to find from application help and the Knowledge Base library.</InfoTooltip><select className="form-select" value={category} onChange={(event) => setCategory(event.target.value as Category | '')}><option value="">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="col-sm-6 col-lg-3 form-label">Lifecycle<InfoTooltip label="About article lifecycle">Drafts can be reviewed, then explicitly published or archived by a superadmin.</InfoTooltip><select className="form-select" value={status} onChange={(event) => setStatus(event.target.value as Status | '')}><option value="">All articles</option><option value="DRAFT">Draft</option><option value="IN_REVIEW">In review</option><option value="PUBLISHED">Published</option><option value="ARCHIVED">Archived</option></select></label>
        </div>
        <div className="table-responsive mt-4"><table className="table align-middle mb-0 kb-table"><thead><tr><th>Article</th><th>Category</th><th>Status</th><th>Last updated</th><th><span className="visually-hidden">Open article</span></th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><strong>{item.title}</strong><small>{item.description}</small></td><td><span className="source-pill">{item.category}</span></td><td><span className={`status-badge kb-status-${item.status.toLowerCase()}`}>{statusLabel(item.status)}</span></td><td>{item.updatedAt}</td><td className="text-end"><button className="btn btn-sm btn-outline-primary" onClick={() => { setSelected(item); setEditor(null) }}>Open</button></td></tr>)}{!filtered.length && <tr><td colSpan={5} className="text-center py-5 text-secondary">No Knowledge Base articles match these filters.</td></tr>}</tbody></table></div>
      </div></section>
      {selected && !editor && <ArticleReader article={selected} onClose={() => setSelected(null)} onEdit={isSuperadmin ? () => setEditor(selected) : undefined} />}
      {editor && <ArticleEditor key={editor.id} article={editor} session={session} isSuperadmin={isSuperadmin} writerReadiness={writerReadiness} onCancel={() => setEditor(null)} onSave={persist} onPublish={publish} onArchive={archive} />}
      {notice && <div className="alert alert-success mt-4" role="status">{notice}</div>}
    </>}
  </div>
}

function KbMetric({ label, value, help }: { label: string; value: string; help: string }) { return <div className="col-sm-6 col-xl-3"><div className="pipeline-metric"><span>{label} <InfoTooltip label={`About ${label}`}>{help}</InfoTooltip></span><strong>{value}</strong></div></div> }

function blankArticle(author: string): Article {
  const at = nowLabel()
  return { id: crypto.randomUUID(), title: '', description: '', category: 'Getting Started', tags: [], content: '## Summary\n\nDescribe what this feature helps the user accomplish.\n\n## Step-by-step instructions\n\n1. Add the first verified step.\n2. Add the next action.\n\n## Troubleshooting\n\nDescribe a common issue and safe resolution.\n\n## Related guidance\n\nLink to the next relevant product workflow.', status: 'DRAFT', author, updatedAt: at, revisions: [] }
}

function ArticleReader({ article, onClose, onEdit }: { article: Article; onClose: () => void; onEdit?: () => void }) {
  return <section className="card surface-card kb-reader mt-4"><div className="card-body p-4"><div className="d-flex justify-content-between gap-3"><div><p className="eyebrow mb-1">{article.category}</p><h2 className="h4">{article.title}</h2><p className="text-secondary">{article.description}</p></div><div className="d-flex gap-2 align-self-start"><button className="btn btn-sm btn-outline-secondary" onClick={onClose}>Close</button>{onEdit && <button className="btn btn-sm btn-outline-primary" onClick={onEdit}>Edit draft</button>}</div></div><article className="kb-markdown">{article.content.split('\n').map((line, index) => line.startsWith('## ') ? <h3 key={index}>{renderInlineMarkdown(line.slice(3))}</h3> : line.startsWith('1. ') || /^\d+\. /.test(line) ? <p className="kb-step" key={index}>{renderInlineMarkdown(line)}</p> : line.startsWith('> ') ? <blockquote key={index}>{renderInlineMarkdown(line.slice(2))}</blockquote> : line ? <p key={index}>{renderInlineMarkdown(line)}</p> : null)}</article><footer className="small text-secondary border-top pt-3">Last updated {article.updatedAt} · {article.revisions.length} saved revision{article.revisions.length === 1 ? '' : 's'}</footer></div></section>
}

function ArticleEditor({ article, session, isSuperadmin, writerReadiness, onCancel, onSave, onPublish, onArchive }: { article: Article; session: OwnerSession; isSuperadmin: boolean; writerReadiness: WriterReadiness; onCancel: () => void; onSave: (article: Article, action: string) => void; onPublish: (article: Article) => void; onArchive: (article: Article) => void }) {
  const [draft, setDraft] = useState(article)
  const [topic, setTopic] = useState(article.title)
  const [audience, setAudience] = useState('Internal users')
  const [instructions, setInstructions] = useState('')
  const [generationState, setGenerationState] = useState<'idle' | 'generating' | 'error' | 'success'>('idle')
  const [generationMessage, setGenerationMessage] = useState<string | null>(null)
  const writerReady = writerReadiness?.status === 'READY_FOR_SUPERADMIN_DRAFTING'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.title.trim() || !draft.content.trim()) return
    onSave({ ...draft, title: draft.title.trim(), description: draft.description.trim(), tags: draft.tags.filter(Boolean) }, draft.status === 'IN_REVIEW' ? 'Saved for superadmin review' : 'Saved draft')
  }

  async function generateDraft() {
    if (!isSuperadmin || !writerReady || topic.trim().length < 3) return
    setGenerationState('generating')
    setGenerationMessage(null)
    try {
      const { result } = await generateKnowledgeBaseDraft(await session.token(), {
        topic: topic.trim(),
        category: draft.category as KnowledgeBaseCategory,
        audience: audience.trim(),
        instructions: instructions.trim() || null,
      })
      setDraft((current) => ({ ...current, title: result.title, description: result.description, tags: result.tags, content: result.content, status: 'DRAFT' }))
      setGenerationState('success')
      setGenerationMessage(`Draft generated with ${result.model}. Review and edit it before saving or publishing.`)
    } catch (error) {
      setGenerationState('error')
      setGenerationMessage(error instanceof Error ? error.message : 'Unable to generate a Knowledge Base draft.')
    }
  }

  return <section className="card surface-card kb-editor mt-4"><div className="card-body p-4">
    <div className="d-flex flex-column flex-lg-row justify-content-between gap-3"><div><p className="eyebrow mb-1">Agentic article writer</p><h2 className="h4">{draft.title || 'New Knowledge Base article'} <InfoTooltip label="About the AI article writer">A superadmin can explicitly request a server-side Abacus.AI draft. It never saves, publishes, contacts clients, or changes application data on its own.</InfoTooltip></h2><p className="text-secondary mb-0">Generate a structured first draft, then review, edit, and choose the lifecycle yourself.</p></div><span className={`status-badge ${writerReady ? 'kb-status-published' : 'kb-status-draft'}`}>{writerReady ? 'AI writer ready' : 'AI writer unavailable'}</span></div>
    {!isSuperadmin && <div className="alert alert-secondary small mt-3 mb-0">A superadmin must request AI drafts and publish articles. You can still view available guidance.</div>}
    {!writerReady && <div className="alert alert-secondary small mt-3 mb-0" role="status">{writerReadiness?.message ?? 'The secure Knowledge Base writer is unavailable. No model request can be sent.'}</div>}
    <section className="border rounded-3 p-3 mt-4 bg-light-subtle"><div className="d-flex align-items-center gap-2"><strong>Draft with Abacus.AI</strong><InfoTooltip label="How AI drafting works">This sends the selected topic, category, audience, and optional instructions to the secured server. The returned article is a draft only and stays editable.</InfoTooltip></div><div className="row g-3 mt-1"><label className="col-lg-5 form-label">Article topic<InfoTooltip label="About the article topic">State the product feature or question the article should explain.</InfoTooltip><input className="form-control" value={topic} maxLength={500} onChange={(event) => setTopic(event.target.value)} placeholder="For example: reviewing source evidence" /></label><label className="col-lg-3 form-label">Audience<InfoTooltip label="About the audience">Describe who needs this guidance so the draft uses appropriate language.</InfoTooltip><input className="form-control" value={audience} maxLength={120} onChange={(event) => setAudience(event.target.value)} /></label><label className="col-lg-4 form-label">Writing instructions (optional)<InfoTooltip label="About writing instructions">Add safe editorial preferences, such as concise steps. They cannot authorize publishing or override product safeguards.</InfoTooltip><input className="form-control" value={instructions} maxLength={1_000} onChange={(event) => setInstructions(event.target.value)} placeholder="For example: include common review mistakes" /></label></div><div className="d-flex flex-wrap align-items-center gap-3 mt-3"><button className="btn btn-primary" type="button" disabled={!isSuperadmin || !writerReady || generationState === 'generating' || topic.trim().length < 3 || audience.trim().length < 2} onClick={() => void generateDraft()}>{generationState === 'generating' ? 'Generating draft…' : 'Generate draft with Abacus.AI'}</button><span className="small text-secondary">A request makes one model call. It does not save or publish this article.</span></div>{generationMessage && <div className={`alert ${generationState === 'error' ? 'alert-danger' : 'alert-success'} small mt-3 mb-0`} role="status">{generationMessage}</div>}</section>
    <form className="mt-4" onSubmit={submit}><div className="row g-3"><label className="col-lg-8 form-label">Article title<InfoTooltip label="About the article title">Use a clear title that tells users what task they can complete.</InfoTooltip><input className="form-control" required maxLength={160} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label><label className="col-lg-4 form-label">Category<InfoTooltip label="About article category">Choose the product area where this guidance should appear.</InfoTooltip><select className="form-select" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as Category })}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label><label className="col-12 form-label">Description<InfoTooltip label="About the description">Summarize the outcome readers can expect from this article.</InfoTooltip><input className="form-control" maxLength={280} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="What does this article help a user do?" /></label><label className="col-12 form-label">Tags (comma-separated)<InfoTooltip label="About tags">Tags improve search and should describe features, workflows, or common questions.</InfoTooltip><input className="form-control" value={draft.tags.join(', ')} onChange={(event) => setDraft({ ...draft, tags: event.target.value.split(',').map((tag) => tag.trim()).filter(Boolean) })} placeholder="qualification, source evidence" /></label><label className="col-12 form-label">Article content (Markdown)<InfoTooltip label="About article content">Review all generated or manual content for accuracy before saving or publishing.</InfoTooltip><textarea className="form-control kb-content-input" required rows={14} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} /></label></div><div className="d-flex flex-wrap gap-2 mt-4"><button className="btn btn-outline-secondary" type="button" onClick={onCancel}>Cancel</button><button className="btn btn-outline-primary" type="submit" onClick={() => setDraft((current) => ({ ...current, status: 'DRAFT' }))}>Save draft</button><button className="btn btn-primary" type="submit" onClick={() => setDraft((current) => ({ ...current, status: 'IN_REVIEW' }))}>Save for review</button><button className="btn btn-success" type="button" disabled={!isSuperadmin || !draft.title.trim() || !draft.content.trim()} onClick={() => onPublish(draft)}>Publish article</button><button className="btn btn-outline-danger" type="button" disabled={!isSuperadmin || !draft.title.trim()} onClick={() => onArchive(draft)}>Archive article</button></div><p className="small text-secondary mt-3 mb-0">Publication and archival require explicit superadmin confirmation. They change only this browser’s article library in the current release.</p></form>
    {article.revisions.length > 0 && <div className="border-top mt-4 pt-4"><h3 className="h6">Revision history</h3><ul className="activity-list">{article.revisions.slice().reverse().map((revision) => <li key={revision.id}><strong>{revision.action}</strong><small>{revision.at} · {revision.author}</small></li>)}</ul></div>}
  </div></section>
}
