import { useId, useState } from 'react'

/** Accessible, touch-friendly contextual guidance. */
export function InfoTooltip({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return <span className="info-tooltip"><button type="button" className="info-tooltip-trigger" aria-label={label} aria-describedby={open ? id : undefined} aria-expanded={open} onClick={() => setOpen((value) => !value)} onBlur={() => setOpen(false)}>i</button><span id={id} role="tooltip" className={`info-tooltip-content ${open ? 'is-open' : ''}`}>{children}</span></span>
}
