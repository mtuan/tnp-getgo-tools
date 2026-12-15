import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"
import { Apple, LogIn } from "lucide-react"
import type { AuthState } from "../../../shared/domain/models"
import { DialogFrame } from "../../../shared/ui/DialogFrame"
import { Button } from "../../../shared/ui/Button"
import { Form, validateSchema, type FormErrors, type FormSchema, type FormValues } from "../../../shared/ui/Form"

export type AuthDialogTarget = { environment: "development" | "staging" | "production"; projectId: string | null }

/** Signs in to the environment Tools is set to, or to `target` when a page works on a named environment (Dev, Prod). */
export function AuthDialog({ onClose, onSignedIn, target: fixedTarget }: { onClose(): void; onSignedIn(state: AuthState): void; target?: AuthDialogTarget }) {
  const [values, setValues] = useState<FormValues>({ email: "", password: "" })
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({})
  const [busyAction, setBusyAction] = useState<"email" | "google" | "facebook" | "apple" | null>(null)
  const busy = busyAction !== null
  const [error, setError] = useState<string | null>(null)
  const [target, setTarget] = useState<AuthDialogTarget | null>(fixedTarget ?? null)
  useEffect(() => {
    if (fixedTarget) return
    let active = true
    void Promise.all([window.getgo.getSettings(), window.getgo.checkEnvironmentReadiness()])
      .then(([settings, readiness]) => { if (active) setTarget({ environment: settings.environment, projectId: readiness.projectId }) })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)) })
    return () => { active = false }
  }, [fixedTarget])
  const environment = fixedTarget?.environment
  const environmentLabel = target?.environment === "production" ? "Production" : target?.environment === "staging" ? "Staging" : target ? "Development" : "Loading"
  const fields = useMemo<FormSchema[]>(() => [
    { type: "email", name: "email", label: "Email", required: true, autoComplete: "username", rules: { pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: "Enter a valid email address." } } },
    { type: "password", name: "password", label: "Password", required: true, autoComplete: "current-password" },
  ], [])
  const change = (name: string, value: unknown) => { setValues(current => ({ ...current, [name]: value })); setFieldErrors(current => { const next = { ...current }; delete next[name]; return next }) }
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(null)
    const nextErrors = validateSchema(fields, values); setFieldErrors(nextErrors); if (Object.keys(nextErrors).length) return
    setBusyAction("email")
    try { onSignedIn(await window.getgo.signIn(String(values.email).trim(), String(values.password), environment)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setBusyAction(null) }
  }
  async function signInWithProvider(provider: "google" | "facebook" | "apple") {
    setBusyAction(provider); setError(null)
    try { onSignedIn(await window.getgo.signInWithProvider(provider, environment)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setBusyAction(null) }
  }
  return <DialogFrame presentation="modal" className="auth-dialog" hideFooter title={`Sign in · ${environmentLabel} Firebase`} busy={busy} error={error} onClose={onClose} onSubmit={submit}>
    <div className="auth-target"><LogIn /><div><span>Firebase project</span><strong>{environmentLabel}</strong>{target?.projectId && <code>{target.projectId}</code>}</div></div>
    <p className="auth-purpose">Use an authorized GetGo admin account for AI assistance, Firestore status, and publishing in this project.</p>
    <div className="auth-divider"><span>Sign in with</span></div>
    <div className="auth-providers">
      <Button icon={<ProviderIcon provider="google" />} loading={busyAction === "google"} disabled={busy || !target} onClick={() => void signInWithProvider("google")}>Continue with Google</Button>
      <Button icon={<ProviderIcon provider="facebook" />} loading={busyAction === "facebook"} disabled={busy || !target} onClick={() => void signInWithProvider("facebook")}>Continue with Facebook</Button>
      <Button icon={<ProviderIcon provider="apple" />} loading={busyAction === "apple"} disabled={busy || !target} onClick={() => void signInWithProvider("apple")}>Continue with Apple ID</Button>
    </div>
    <div className="auth-divider"><span>or use email</span></div>
    <Form fields={fields} values={values} errors={fieldErrors} onChange={change} />
    <Button icon={<LogIn />} loading={busyAction === "email"} variant="solid" type="submit" disabled={busy || !target}>Sign in with email</Button>
    <p className="form-note">Your password is sent directly to Firebase Authentication and is never stored. The session token is encrypted using this device’s secure credential store.</p>
  </DialogFrame>
}

function ProviderIcon({ provider }: { provider: "google" | "facebook" | "apple" }): ReactNode {
  if (provider === "apple") return <span className="provider-icon provider-apple"><Apple /></span>
  return <span className={`provider-icon provider-${provider}`}>{provider === "google" ? "G" : "f"}</span>
}
