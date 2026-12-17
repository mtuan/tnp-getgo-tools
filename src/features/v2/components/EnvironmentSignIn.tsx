import { useCallback, useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import { environmentShortName, type EnvironmentTarget } from "../../../shared/domain/environments";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";

/**
 * Whether Tools is signed in to an environment page's own Firebase project (not the environment Tools is set to).
 * `signedInAs` is undefined while it is read, null when signed out. Every environment tab uses it the same way: when
 * signed out, the header shows a "Not signed in" status instead of its deploy actions, and `EnvironmentSignInBanner`
 * offers Sign in. Actions are never offered first and then interrupted by a sign-in dialog.
 */
export function useEnvironmentSignIn(target: EnvironmentTarget, projectId: string | null) {
  const auth = useAuth();
  const [signedInAs, setSignedInAs] = useState<string | null | undefined>(undefined);
  const refresh = useCallback(() => window.getgo.getAuthState(target)
    .then((state) => setSignedInAs(state.user?.email ?? null), () => setSignedInAs(null)), [target]);
  useEffect(() => {
    setSignedInAs(undefined);
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  const signIn = () => auth.requireEnvironmentAuth({ environment: target, projectId }, refresh);
  return { signedInAs, signedIn: Boolean(signedInAs), signIn };
}

/** The header's status while signed out, in place of the page's deploy actions. */
export function NotSignedInStatus({ locale }: { locale: AppSettings["locale"] }) {
  return <ui.StatusBadge tone="warning">{(locale === "vi" ? vi : en).v2Workflow.contentV3NotSignedInStatus}</ui.StatusBadge>;
}

/** The page's banner while signed out, with its one fix: Sign in. Shows nothing while the status is read or once signed in. */
export function EnvironmentSignInBanner({ locale, target, signIn, projectId }: {
  locale: AppSettings["locale"]; target: EnvironmentTarget; signIn: ReturnType<typeof useEnvironmentSignIn>; projectId: string | null;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  if (signIn.signedInAs !== null) return null;
  return <ui.Banner tone="warning" action={<ui.Button icon={<LogIn />} onClick={signIn.signIn}>{copy.contentV3SignIn}</ui.Button>}>
    {copy.contentV3NotSignedInBanner.replace("{project}", projectId ?? environmentShortName(target))}</ui.Banner>;
}
