import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { AppSettings, RepositoryViewData } from "../../../../shared/domain/models";
import { aiCliProviderLabels, isAiCliProviderPreference, type AiCliProviderPreference } from "../../../../shared/domain/ai-cli-provider";
import { v3FolderRows } from "../../domain/v3-folder-rows";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";
import { useV3FolderQuizzes, v3RowQuizTargets } from "./V3VerifyAnswers";

const copies = {
  en: {
    button: "Convert to dynamic",
    title: "Convert to dynamic",
    description: "Reviewed static questions get a new dynamic version for review. Questions that can't vary get a note.",
    restartRequired: "Restart GetGo Tools to enable this.",
    items: "Items to convert",
    selectAll: "All items",
    quizCount: "{count} quizzes",
    partlyReviewed: "{count} of {total} quizzes with all static reviewed",
    noQuizzes: "No quizzes",
    noneReviewed: "No quiz has all static reviewed",
    provider: "AI provider",
    parallel: "Quizzes at once",
    auto: "Auto",
    submit: "Start job",
    cancel: "Cancel",
    starting: "Starting job",
    nothingSelected: "Choose at least one item that contains quizzes.",
    queued: "Dynamic conversion queued",
    queuedDescription: "{count} quizzes will be converted in the background.",
    viewJob: "View job",
    failed: "Could not start the dynamic conversion",
  },
  vi: {
    button: "Chuyển sang câu động",
    title: "Chuyển sang câu động",
    description: "Câu tĩnh đã duyệt sẽ có phiên bản động mới để duyệt. Câu không thể thay đổi sẽ có ghi chú.",
    restartRequired: "Khởi động lại GetGo Tools để bật tính năng này.",
    items: "Mục cần chuyển",
    selectAll: "Tất cả mục",
    quizCount: "{count} bài",
    partlyReviewed: "{count}/{total} bài đã duyệt hết câu tĩnh",
    noQuizzes: "Không có bài",
    noneReviewed: "Chưa có bài nào duyệt hết câu tĩnh",
    provider: "Nhà cung cấp AI",
    parallel: "Số bài chạy cùng lúc",
    auto: "Tự động",
    submit: "Bắt đầu",
    cancel: "Hủy",
    starting: "Đang tạo tác vụ",
    nothingSelected: "Hãy chọn ít nhất một mục có bài thi.",
    queued: "Đã xếp hàng chuyển sang câu động",
    queuedDescription: "{count} bài sẽ được chuyển trong nền.",
    viewJob: "Xem tác vụ",
    failed: "Không thể bắt đầu chuyển sang câu động",
  },
};

/** Only quizzes whose every static question is reviewed are converted. */
function staticFullyReviewed(snapshot: RepositoryViewData, target: { topicId: string; quizId: string }) {
  const quiz = snapshot.contentV2.quizzes.find(item => item.topicId === target.topicId && item.id === target.quizId);
  return Boolean(quiz && quiz.questionCount > 0 && (quiz.staticReviewedQuestionCount ?? quiz.reviewedQuestionCount) >= quiz.questionCount);
}

/** Folder-header button that queues one background job converting the chosen items' reviewed static questions to dynamic. */
export function V3ConvertDynamic({ open, onClose, locale, snapshot, currentPath, folderTitle, route, toast }: {
  open: boolean;
  onClose(): void;
  locale: AppSettings["locale"];
  snapshot: RepositoryViewData;
  currentPath: string;
  folderTitle: string;
  route: string;
  toast: ReturnType<typeof ui.useToast>;
}) {
  const copy = copies[locale === "vi" ? "vi" : "en"];
  const { loaded, loadError } = useV3FolderQuizzes(open, snapshot, currentPath);
  const rows = useMemo(() => loaded
    ? v3FolderRows(loaded, currentPath).map(row => {
      const all = v3RowQuizTargets(loaded, row);
      return { row, total: all.length, quizzes: all.filter(quiz => staticFullyReviewed(loaded, quiz)) };
    })
    : [], [loaded, currentPath]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [provider, setProvider] = useState<AiCliProviderPreference>("auto");
  const [quizConcurrency, setQuizConcurrency] = useState("2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Select every item with quizzes each time the dialog opens, not when the snapshot refreshes while open.
  useEffect(() => {
    if (!open) return;
    setError(null);
    void window.getgo.getSettings().then(settings => {
      if (isAiCliProviderPreference(settings.aiCliProvider)) setProvider(settings.aiCliProvider);
    }).catch(() => undefined);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Select every item with quizzes once the dialog's quizzes are loaded.
  useEffect(() => {
    if (!loaded) return;
    setSelected(new Set(v3FolderRows(loaded, currentPath)
      .filter(row => v3RowQuizTargets(loaded, row).some(quiz => staticFullyReviewed(loaded, quiz))).map(row => row.path)));
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectable = rows.filter(item => item.quizzes.length);
  const allSelected = selectable.length > 0 && selectable.every(item => selected.has(item.row.path));
  const targets = rows.filter(item => selected.has(item.row.path)).flatMap(item => item.quizzes);
  const toggle = (path: string, checked: boolean) => setSelected(current => {
    const next = new Set(current);
    if (checked) next.add(path); else next.delete(path);
    return next;
  });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!targets.length) { setError(copy.nothingSelected); return; }
    setBusy(true);
    setError(null);
    try {
      const job = await window.getgo.startDynamicConversionJob({ title: folderTitle, route, provider, quizConcurrency: Number(quizConcurrency), quizzes: targets });
      onClose();
      toast.show({
        title: copy.queued,
        description: copy.queuedDescription.replace("{count}", String(job.total)),
        variant: "success",
        job: job.id,
      });
    } catch (cause) {
      setError(`${copy.failed}: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBusy(false);
    }
  };
  const providerOptions = [
    { value: "auto", label: (locale === "vi" ? vi : en).aiProvider?.auto ?? copy.auto },
    { value: "codex", label: aiCliProviderLabels.codex },
    { value: "claude-code", label: aiCliProviderLabels["claude-code"] },
  ];
  return <>
    {open && <ui.DialogFrame presentation="modal" title={copy.title} description={copy.description}
      submitLabel={copy.submit} cancelLabel={copy.cancel} processingLabel={copy.starting}
      submitDisabled={!targets.length} busy={busy} error={error ?? loadError} onClose={() => onClose()} onSubmit={submit}
      className="v3-verify-answers-dialog">
      <div className="v3-verify-answers">
        <section>
          <div className="v3-verify-answers-heading">
            <strong>{copy.items}</strong>
            <label className="v3-verify-answers-all">
              <span>{copy.selectAll}</span>
              <ui.Toggle checked={allSelected} disabled={!selectable.length} ariaLabel={copy.selectAll}
                onCheckedChange={checked => setSelected(checked ? new Set(selectable.map(item => item.row.path)) : new Set())} />
            </label>
          </div>
          {!loaded && !loadError && <ui.PageLoading label={locale === "vi" ? "Đang tải bài thi" : "Loading quizzes"} />}
          <ul className="v3-verify-answers-items">
            {rows.map(({ row, quizzes, total }) => <li key={`${row.kind}:${row.path}`} className={quizzes.length ? "" : "is-empty"}>
              <div>
                <strong>{row.title}</strong>
                <span>{!total ? copy.noQuizzes : !quizzes.length ? copy.noneReviewed
                  : quizzes.length < total ? copy.partlyReviewed.replace("{count}", String(quizzes.length)).replace("{total}", String(total))
                  : copy.quizCount.replace("{count}", String(quizzes.length))}</span>
              </div>
              <ui.Toggle checked={selected.has(row.path)} disabled={!quizzes.length} ariaLabel={row.title}
                onCheckedChange={checked => toggle(row.path, checked)} />
            </li>)}
          </ul>
        </section>
        <section>
          <strong>{copy.provider}</strong>
          <ui.SegmentedControl value={provider} options={providerOptions} ariaLabel={copy.provider}
            onValueChange={value => { if (isAiCliProviderPreference(value)) setProvider(value); }} />
        </section>
        <section>
          <strong>{copy.parallel}</strong>
          <ui.SegmentedControl value={quizConcurrency} ariaLabel={copy.parallel}
            options={["1", "2", "3", "4"].map(value => ({ value, label: value }))}
            onValueChange={setQuizConcurrency} />
        </section>
      </div>
    </ui.DialogFrame>}
  </>;
}

/** The preload API only appears after Tools restarts with the new main process. */
export const convertDynamicAvailable = () => typeof window.getgo.startDynamicConversionJob === "function";
