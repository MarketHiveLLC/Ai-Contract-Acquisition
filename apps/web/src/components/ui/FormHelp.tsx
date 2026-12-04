import { InfoTooltip } from './InfoTooltip.js'

/** A consistent, accessible explanation of a form's purpose and effect. */
export function FormHelp({ children, label = 'About this form', compact = false }: { children: string; label?: string; compact?: boolean }) {
  return <p className={`form-help${compact ? ' form-help-compact' : ''}`}>
    <InfoTooltip label={label}>{children}</InfoTooltip>
    <span>About this form</span>
  </p>
}
