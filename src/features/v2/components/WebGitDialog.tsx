import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WebGitChangeSummary, WebGitChangedFile, WebGitJobRequest, WebGitStatus } from "../../deployment/domain/web-git";
import type { WebGitJob } from "./WebGitRow";
import { aiCliProviderLabels } from "../../../shared/domain/ai-cli-provider";
import { errorMessage } from "../../source-sites/components/error-message";
import * as ui from "../../../shared/ui";
import type en from "../../../shared/localization/en.json";

type Copy = typeof en.v2WebGit;
export type WebGitDialogMode = "pull" | "switch" | "commit";

export function changeLabel(copy: Copy, code: string) {
  if (code === "??") return copy.statusUntracked;
  if (code.includes("U") || code === "AA" || code === "DD") return copy.statusConflict;
  if (code.includes("R")) return copy.statusRenamed;
  if (code.includes("D")) return copy.statusDeleted;
  if (code.includes("A")) return copy.statusAdded;
  return copy.statusModified;
}

/**
 * Confirms one git job on the Web checkout: pull, switch branch, or commit everything and push. Submitting
 * starts the job and closes; the job reports its own progress. The commit drawer shows the AI summary,
 * which a "summarize" job produces for files without a saved one.
 */
export function WebGitDialog({ copy, mode, status, jobs, localhostOnline, onClose, onStart, onSummarize }: {
  copy: Copy;
  mode: WebGitDialogMode;
  status: WebGitStatus;
  jobs: WebGitJob[];
  localhostOnline: boolean;
  onClose(): void;
  onStart(request: WebGitJobRequest): Promise<void>;
  onSummarize(): void;
}) {
  const [branch, setBranch] = useState(status.newerBranches[0]?.name ?? "");
  const [clearViteCache, setClearViteCache] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<WebGitChangeSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const upstream = status.upstream ?? "origin";
  const summarize = mode === "commit" && status.changes.length > 0;

  const summaryJob = jobs.filter((job) => job.gitOperation === "summarize").sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
  const summaryRunning = Boolean(summaryJob && ["queued", "running"].includes(summaryJob.status));
  const summaryJobId = summaryJob?.id;
  const summaryJobStatus = summaryJob?.status;

  // Saved summaries show at once; when some files have none, a summarize job fills them in and this rereads.
  const requested = useRef(false);
  useEffect(() => {
    if (!summarize || summaryRunning) return;
    let active = true;
    window.getgo.getWebGitSummary().then((state) => {
      if (!active) return;
      setSummary(state.summary);
      if (state.summary.message) setMessage((current) => current.trim() ? current : state.summary.message);
      if (!state.complete && !requested.current) { requested.current = true; onSummarize(); }
      else if (!state.complete && summaryJobStatus === "failed") setSummaryError(summaryJob?.error ?? "");
    }).catch((cause) => { if (active) setSummaryError(errorMessage(cause)); });
    return () => { active = false; };
    // Rereads when the summarize job finishes (its id or status changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summarize, summaryRunning, summaryJobId, summaryJobStatus]);
  const fileSummary = (file: string) => summary?.files.find((entry) => entry.path === file);
  const pushOnly = mode === "commit" && status.changes.length === 0;
  const pending = <span className="v2-git-summarizing"><span className="mini-spinner" aria-hidden="true" /></span>;
  const summaryCell = (row: WebGitChangedFile, field: "what" | "why") => {
    const entry = fileSummary(row.path);
    if (entry) return <span className={field === "why" ? "v2-git-why" : undefined}>{entry[field]}</span>;
    return summaryRunning || (!summary && !summaryError) ? pending : <span className="v2-git-fact-none">—</span>;
  };

  const cacheField: ui.FormSchema = { type: "toggle", name: "clearViteCache", label: localhostOnline ? copy.clearCache : copy.clearCacheOffline, helper: copy.clearCacheHelper, disabled: busy };
  const fields: ui.FormSchema[] = mode === "pull" ? [cacheField]
    : mode === "switch" ? [
      { type: "select", name: "branch", label: copy.branch, presentation: "dropdown", disabled: busy,
        options: status.newerBranches.map((entry) => ({ value: entry.name, label: entry.name })) },
      cacheField,
    ] : [
      { type: "custom", name: "files", label: copy.files, helper: pushOnly ? copy.pushOnlyHint.replace("{count}", String(status.ahead)) : copy.filesHelper, render: () => <div className="v2-git-files">
        {summarize && <div className="v2-git-summary-status" role="status">
          {summaryError !== null ? <span className="v2-inline-warning">{copy.summaryFailed.replace("{error}", summaryError)}</span>
            : summaryRunning || !summary ? <><span className="mini-spinner" aria-hidden="true" />{copy.summarizing}</>
              : summaryJob?.aiProviders?.[0] ? copy.summaryBy.replace("{provider}", aiCliProviderLabels[summaryJob.aiProviders[0]]) : null}
        </div>}
        <ui.DataTable ariaLabel={copy.files} rows={status.changes} rowKey={(row) => row.path} emptyText={copy.noChanges} emptyScope="section"
          columns={[
            { key: "path", title: copy.file, width: "26%", render: (row) => <span className="v2-git-path">{row.path}</span> },
            { key: "status", title: copy.status, width: 90, render: (row) => changeLabel(copy, row.code) },
            { key: "what", title: copy.summary, render: (row) => summaryCell(row, "what") },
            { key: "why", title: copy.reason, render: (row) => summaryCell(row, "why") },
          ]} />
      </div> },
      ...(pushOnly ? [] : [{ type: "textarea" as const, name: "message", label: copy.message, placeholder: copy.messagePlaceholder, disabled: busy, rows: 2, autoCompact: true, maxLines: 6 }]),
    ];

  const request = (): WebGitJobRequest => mode === "pull" ? { operation: "pull", clearViteCache }
    : mode === "switch" ? { operation: "switch", branch, clearViteCache }
      : { operation: "commit", files: status.changes.map((change) => change.path), message };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await onStart(request()); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };
  const title = mode === "pull" ? copy.pull : mode === "switch" ? copy.switch : pushOnly ? copy.push : copy.commitPush;
  const submitDisabled = mode === "switch" ? !branch
    : mode === "commit" ? (pushOnly ? status.ahead === 0 : !message.trim()) : false;

  return <ui.DialogFrame presentation={mode === "commit" ? "drawer" : "modal"} className={mode === "commit" ? "v2-git-commit-dialog" : undefined} title={title} submitLabel={title} cancelLabel={copy.cancel} processingLabel={copy.working}
    description={mode === "pull" ? copy.pullDescription.replace("{upstream}", upstream) : mode === "switch" ? copy.switchDescription : undefined}
    busy={busy} error={error} submitDisabled={submitDisabled} onClose={onClose} onSubmit={submit}>
    <ui.Form fields={fields} values={{ branch, clearViteCache, message }} errors={{}}
      onChange={(name, value) => {
        if (name === "branch" && typeof value === "string") setBranch(value);
        if (name === "clearViteCache" && typeof value === "boolean") setClearViteCache(value);
        if (name === "message" && typeof value === "string") setMessage(value);
      }} />
  </ui.DialogFrame>;
}
