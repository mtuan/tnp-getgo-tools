import type { ReactNode } from "react"
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react"

export type BannerTone = "info" | "warning" | "error" | "success"

const icons = { info: Info, warning: AlertTriangle, error: XCircle, success: CheckCircle2 }

/**
 * A page-level status message: something the person should know or fix (not signed in, never checked, items to
 * clean up). `action` is the one-time fix for it (Sign in, Remove); repeatable page actions belong in the header.
 * Request failures with details to copy use `ErrorFrame`.
 */
export function Banner({ tone = "info", children, action, className = "" }: { tone?: BannerTone; children: ReactNode; action?: ReactNode; className?: string }) {
  const Icon = icons[tone]
  return <div className={`ui-banner ui-banner-${tone} ${className}`.trim()} role={tone === "error" || tone === "warning" ? "alert" : "status"}>
    <Icon aria-hidden="true" />
    <span>{children}</span>
    {action && <div className="ui-banner-action">{action}</div>}
  </div>
}
