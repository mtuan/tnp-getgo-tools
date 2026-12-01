import { AlertTriangle, Check, Copy, X } from "lucide-react"
import { useState } from "react"
import { useToast } from "./Toast"

export function ErrorFrame({ message, copyValue = message, className = "", onDismiss, copyText, detailsLabel = "View error details" }: { message: string; copyValue?: string; className?: string; onDismiss?: () => void; detailsLabel?: string; copyText?: { label: string; copied: string; successTitle: string; successDescription: string; failedTitle: string } }) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const detailed = message.includes("\n") || message.length > 240
  const firstLine = message.split("\n").find(line => line.trim()) ?? "Request failed."
  const summary = /^(warning:|\d{4}-\d{2}-\d{2}.*\bWARN\b)/i.test(firstLine)
    ? "The request failed. Open the error details for diagnostic output."
    : firstLine.length > 240 ? `${firstLine.slice(0, 237)}…` : firstLine
  async function copyError() {
    try {
      await window.getgo.copyText(copyValue)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
      toast.show({ title: copyText?.successTitle ?? "Error copied", description: copyText?.successDescription ?? "The complete error message was copied to the clipboard.", variant: "info" })
    } catch (cause) {
      toast.show({ title: copyText?.failedTitle ?? "Could not copy error", description: cause instanceof Error ? cause.message : String(cause), variant: "error" })
    }
  }
  return <div className={`ui-error-frame${onDismiss ? " has-dismiss" : ""} ${className}`.trim()} role="alert">
    <AlertTriangle aria-hidden="true" />
    <span>{detailed ? <>{summary}<details><summary>{detailsLabel}</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 240, overflow: "auto" }}>{message}</pre></details></> : message}</span>
    <button type="button" onClick={() => void copyError()} aria-label={copyText?.label ?? "Copy complete error"} title={copied ? copyText?.copied ?? "Copied" : copyText?.label ?? "Copy error"}>{copied ? <Check /> : <Copy />}</button>
    {onDismiss && <button type="button" onClick={onDismiss} aria-label="Dismiss error" title="Dismiss"><X /></button>}
  </div>
}
