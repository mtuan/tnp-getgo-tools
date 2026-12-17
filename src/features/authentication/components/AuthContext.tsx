import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { AuthState } from "../../../shared/domain/models"
import { AuthDialog, type AuthDialogTarget } from "./AuthDialog"
import { useToast } from "../../../shared/ui/Toast"

interface AuthApi {
  state: AuthState
  loading: boolean
  requestLogin(): void
  refresh(): Promise<void>
  signOut(): Promise<void>
  requireAuth(action: () => void | Promise<void>): void
  /** Like requireAuth, for a page that works on a named environment (Dev, Prod) instead of the one Tools is set to. */
  requireEnvironmentAuth(target: AuthDialogTarget, action: () => void | Promise<void>): void
}

const AuthContext = createContext<AuthApi | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const toast = useToast()
  const [state, setState] = useState<AuthState>({ user: null })
  const [loading, setLoading] = useState(true)
  const [loginOpen, setLoginOpen] = useState(false)
  const pendingAction = useRef<(() => void | Promise<void>) | null>(null)
  const [environmentLogin, setEnvironmentLogin] = useState<{ target: AuthDialogTarget; action: () => void | Promise<void> } | null>(null)
  const stateRef = useRef(state)
  const loadingRef = useRef(loading)
  stateRef.current = state
  loadingRef.current = loading

  useEffect(() => { void window.getgo.getAuthState().then(setState).finally(() => setLoading(false)) }, [])
  const requestLogin = useCallback(() => { pendingAction.current = null; setLoginOpen(true) }, [])
  const refresh = useCallback(async () => {
    setLoading(true)
    try { setState(await window.getgo.getAuthState()) }
    finally { setLoading(false) }
  }, [])
  const requireAuth = useCallback((action: () => void | Promise<void>) => {
    if (stateRef.current.user) { void action(); return }
    pendingAction.current = action
    if (!loadingRef.current) setLoginOpen(true)
  }, [])
  const requireEnvironmentAuth = useCallback((target: AuthDialogTarget, action: () => void | Promise<void>) => {
    void window.getgo.getAuthState(target.environment).then((current) => {
      if (current.user) void action()
      else setEnvironmentLogin({ target, action })
    }, () => setEnvironmentLogin({ target, action }))
  }, [])
  useEffect(() => {
    if (loading) return
    if (state.user) {
      setLoginOpen(false)
      const action = pendingAction.current
      pendingAction.current = null
      if (action) void action()
      return
    }
    if (pendingAction.current) setLoginOpen(true)
  }, [loading, state.user])
  const signOut = useCallback(async () => {
    setState(await window.getgo.signOut())
    toast.show({ title: "Signed out", description: "The Firebase session was removed from this device.", variant: "info" })
  }, [toast])
  const value = useMemo(() => ({ state, loading, requestLogin, refresh, signOut, requireAuth, requireEnvironmentAuth }), [state, loading, requestLogin, refresh, signOut, requireAuth, requireEnvironmentAuth])

  return <AuthContext.Provider value={value}>{children}{loginOpen && <AuthDialog onClose={() => { pendingAction.current = null; setLoginOpen(false) }} onSignedIn={next => {
    setState(next); setLoginOpen(false)
    toast.show({ title: "Signed in", description: `Connected as ${next.user?.email}.` })
    const action = pendingAction.current; pendingAction.current = null
    if (action) void action()
  }} />}{environmentLogin && <AuthDialog target={environmentLogin.target} onClose={() => setEnvironmentLogin(null)} onSignedIn={next => {
    const { action } = environmentLogin
    setEnvironmentLogin(null)
    toast.show({ title: "Signed in", description: `Connected as ${next.user?.email}.` })
    void action()
    // Signing in to the environment Tools is set to also signs in the rest of Tools.
    void refresh()
  }} />}</AuthContext.Provider>
}

export function useAuth(): AuthApi {
  const value = useContext(AuthContext)
  if (!value) throw new Error("useAuth must be used inside AuthProvider")
  return value
}

/**
 * The environment a page works on (an environment page: Dev, Staging, Prod), or undefined for pages that work on the
 * environment Tools is set to. Components shared by both read it through useScopedAuth.
 */
export const EnvironmentTargetContext = createContext<"development" | "staging" | "production" | undefined>(undefined)

/**
 * useAuth for the page's environment: inside an environment page, the sign-in state, requireAuth and requestLogin
 * are that environment's, and `target` is passed to the calls so they read and write it. Elsewhere it is useAuth.
 */
export function useScopedAuth(): AuthApi & { target: "development" | "staging" | "production" | undefined } {
  const auth = useAuth()
  const target = useContext(EnvironmentTargetContext)
  const [state, setState] = useState<AuthState>({ user: null })
  const [loading, setLoading] = useState(Boolean(target))
  const refreshTarget = useCallback(async () => {
    if (!target) return
    setLoading(true)
    try { setState(await window.getgo.getAuthState(target)) }
    catch { setState({ user: null }) }
    finally { setLoading(false) }
  }, [target])
  useEffect(() => { void refreshTarget() }, [refreshTarget])
  return useMemo(() => {
    if (!target) return { ...auth, target }
    // Signed in: act at once. Otherwise the environment's sign-in (it acts straight away when already signed in),
    // then this page's state is read again.
    const requireAuth = (action: () => void | Promise<void>) => {
      if (state.user) { void action(); return }
      auth.requireEnvironmentAuth({ environment: target, projectId: null }, async () => { await refreshTarget(); await action() })
    }
    return { ...auth, target, state, loading, refresh: refreshTarget, requireAuth, requestLogin: () => requireAuth(() => undefined) }
  }, [auth, target, state, loading, refreshTarget])
}
