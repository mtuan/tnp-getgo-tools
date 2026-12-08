import { useEffect, useState } from "react";
import { FolderTree, RefreshCw } from "lucide-react";
import type { AppSettings, ContentV3FolderMigrationPlan, ContentV3FolderMigrationResult } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function ContentV3FolderMigrationDialog({ locale, onClose, onCompleted }: {
  locale: AppSettings["locale"];
  onClose(): void;
  onCompleted(result: ContentV3FolderMigrationResult): Promise<void>;
}) {
  const copy = (locale === "vi" ? vi : en).contentV3Folders;
  const [plan, setPlan] = useState<ContentV3FolderMigrationPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void window.getgo.previewContentV3FolderMigration().then(value => { if (active) setPlan(value) }, cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false };
  }, []);
  const migrate = async () => {
    if (!plan?.required || busy) return;
    setBusy(true);
    setError(null);
    try { await onCompleted(await window.getgo.migrateContentV3FolderStructure()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setBusy(false) }
  };
  return <ui.DialogFrame presentation="modal" className="content-v3-folder-migration-dialog" hideFooter
    title={copy.title} busy={busy} error={error} onClose={onClose} onSubmit={event => event.preventDefault()}>
    {!plan && !error ? <ui.PageLoading label={copy.loading} /> : plan && <ui.PanelBody>
      <div className="content-v3-folder-migration-summary"><FolderTree /><p>{plan.required
        ? copy.summary.replace("{topics}", String(plan.topicCount)).replace("{quizzes}", String(plan.quizCount)).replace("{bundles}", String(plan.bundleCount))
        : copy.current}</p></div>
      {plan.required && <ul className="content-v3-folder-migration-actions">{plan.actions.slice(0, 8).map(action => <li key={action}>{action}</li>)}</ul>}
      <p className="content-v3-folder-migration-note">{copy.backup}</p>
      <div className="content-v3-folder-migration-buttons">
        <ui.Button variant="secondary" disabled={busy} onClick={onClose}>{copy.cancel}</ui.Button>
        <ui.Button variant="solid" icon={<RefreshCw />} loading={busy} disabled={!plan.required} onClick={() => void migrate()}>{copy.run}</ui.Button>
      </div>
    </ui.PanelBody>}
  </ui.DialogFrame>;
}
