import type { ReactNode } from 'react'
import { InfoTooltip } from './InfoTooltip.js'

export function CollapsibleSection({ title, description, help, children, defaultOpen = false, className = '' }: { title: string; description: string; help?: string; children: ReactNode; defaultOpen?: boolean; className?: string }) {
  return <details className={`collapsible-section surface-card ${className}`} open={defaultOpen}><summary><span><strong>{title}</strong><small>{description}</small></span><span className="collapsible-chevron" aria-hidden="true">⌄</span></summary><div className="collapsible-body">{help && <p className="collapsible-help"><InfoTooltip label={`About ${title}`}>{help}</InfoTooltip>{help}</p>}{children}</div></details>
}
