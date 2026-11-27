import { useCallback, useEffect, useState } from "react";
import { FolderGit2, FolderOpen, LogIn, RefreshCw, Rocket, SquareTerminal, TestTube2, UserCog, Wrench } from "lucide-react";
import type { AppSettings, AuthUser, EnvironmentReadiness, FirebaseCliAccessSnapshot } from "../../../shared/domain/models";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import * as ui from "../../../shared/ui";
import { AccountSignOutButton } from "../../authentication/components/AccountSignOutButton";

export function V2ConfigurationsPage({ locale, settings, readiness, user, choosingRepository, authLoading, onChooseRepository, onSignIn, onSignOut }: {
  locale: AppSettings["locale"]; settings: AppSettings; readiness: EnvironmentReadiness | null; user: AuthUser | null;
  checkingEnvironment: boolean; choosingRepository: boolean; authLoading: boolean;
  onChooseRepository(): void; onSignIn(): void; onSignOut(): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const [cli, setCli] = useState<FirebaseCliAccessSnapshot | null>(null);
  const [checkingCli, setCheckingCli] = useState(true);
  const refreshCli = useCallback(async () => {
    setCheckingCli(true);
    try { setCli(await window.getgo.getFirebaseCliAccess()); }
    finally { setCheckingCli(false); }
  }, []);
  useEffect(() => { void refreshCli(); }, [refreshCli]);
  const labels = { ready: copy.configReady, "not-set": copy.configNotSet, warning: copy.configWarning, error: copy.configError };
  const cliStatus = checkingCli ? "warning" : cli?.authenticated ? "ready" : "not-set";
  const sections: ui.ConfigurationSectionDefinition[] = [{
    id: "workspace", title: copy.workspaceConfiguration, description: copy.workspaceConfigurationDescription,
    items: [{ id: "repository", icon: <FolderGit2 />, label: copy.repository, description: copy.repositoryDescription,
      value: settings.repositoryPath ? <code>{settings.repositoryPath}</code> : undefined,
      status: settings.repositoryPath ? "ready" : "not-set", statusLabel: settings.repositoryPath ? labels.ready : labels["not-set"],
      resolution: settings.repositoryPath ? undefined : copy.repositoryResolution,
      action: <ui.Button icon={<FolderOpen />} loading={choosingRepository} onClick={onChooseRepository}>{settings.repositoryPath ? copy.changeRepository : copy.chooseRepository}</ui.Button> }],
  }, {
    id: "firebase-cli", title: copy.firebaseCli, description: copy.firebaseCliDescription,
    items: [{ id: "firebase-cli-account", icon: <SquareTerminal />, label: copy.firebaseCliAccount, description: copy.firebaseCliAccountDescription,
      value: cli?.accountEmail,
      status: cliStatus, statusLabel: labels[cliStatus],
      resolution: cli?.authenticated ? undefined : copy.firebaseCliAccountResolution,
      action: <ui.ControlGroup>
        <ui.Button variant="icon" icon={<RefreshCw />} loading={checkingCli} aria-label={copy.refreshFirebaseAccess} title={copy.refreshFirebaseAccess} onClick={() => void refreshCli()} />
        <ui.Button variant="solid" color="primary" icon={<SquareTerminal />} disabled={checkingCli} title={cli?.authenticated ? copy.reauthenticateDescription : undefined} onClick={() => void window.getgo.openFirebaseCliLogin(Boolean(cli?.authenticated))}>{cli?.authenticated ? copy.reauthenticate : copy.loginWithFirebaseCli}</ui.Button>
      </ui.ControlGroup> }],
  }, {
    id: "firebase-projects", title: copy.firebaseConfiguration, description: copy.firebaseConfigurationDescription,
    items: (["development", "staging", "production"] as const).map(environment => {
      const project = cli?.projects.find(item => item.environment === environment);
      const configured = Boolean(project?.projectId);
      const status = checkingCli ? "warning" : !configured ? "not-set" : project?.accessible ? "ready" : cli?.authenticated ? "error" : "not-set";
      const icon = environment === "development" ? <Wrench /> : environment === "staging" ? <TestTube2 /> : <Rocket />;
      return { id: `firebase-${environment}`, icon, label: copy[`${environment}Project`], description: copy.firebaseProjectAccessDescription,
        value: project?.projectId ? <code>{project.projectId}</code> : undefined,
        status, statusLabel: labels[status],
        resolution: !configured ? copy.projectMetadataResolution : !cli?.authenticated ? copy.firebaseLoginRequired : !project?.accessible ? copy.firebaseProjectAccessResolution : undefined,
        action: <ui.Button icon={<FolderOpen />} onClick={() => void window.getgo.openEnvironmentConfiguration()}>{configured ? copy.updateConfiguration : copy.openPrivateConfiguration}</ui.Button> };
    }),
  }, {
    id: "application-access", title: copy.applicationAccess, description: copy.applicationAccessDescription,
    items: [{ id: "application-account", icon: <UserCog />, label: copy.applicationAccount, description: copy.applicationAccountDescription, value: user?.email,
      status: user ? "ready" : "not-set", statusLabel: user ? labels.ready : labels["not-set"],
      resolution: user ? undefined : copy.applicationAccountResolution,
      action: user ? <AccountSignOutButton label={copy.signOut} onSignOut={onSignOut} /> : <ui.Button icon={<LogIn />} disabled={authLoading || !readiness?.projectId} onClick={onSignIn}>{copy.signIn}</ui.Button> }],
  }];
  return <section className="v2-job-page v2-configurations-page">
    <ui.PageHeader title={copy.configurationsTitle} description={copy.configurationsDescription} />
    <ui.ConfigurationSections sections={sections} ariaLabel={copy.configurationsTitle} />
  </section>;
}
