import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ListChecks } from "lucide-react";
import type { AppSettings, RepositoryViewData } from "../../../../shared/domain/models";
import { aiCliProviderLabels, isAiCliProviderPreference, type AiCliProviderPreference } from "../../../../shared/domain/ai-cli-provider";
import { v3TopicRelativePath } from "../../domain/content-v3-folders";
import { v3FolderRows, type V3FolderRow } from "../../domain/v3-folder-rows";
import * as ui from "../../../../shared/ui";
import en from "../../../../shared/localization/en.json";
import vi from "../../../../shared/localization/vi.json";

type QuizTarget = { topicId: string; quizId: string; title: string };
type Scope = "all" | "images";

const copies = {
  en: {
    button: "Verify answers",
    title: "Verify answers",
    description: "Recheck the answer and both explanations of every static question in the chosen items. Wrong answers are fixed and saved, and those questions go back to unreviewed.",
    items: "Items to check",
    selectAll: "All items",
    quizCount: "{count} quizzes",
    noQuizzes: "No quizzes",
    provider: "AI provider",
    auto: "Auto",
    questions: "Questions",
    allQuestions: "All questions",
    imageQuestions: "Only questions with images",
    imageHint: "An image in the question or in any answer choice.",
    submit: "Start job",
    cancel: "Cancel",
    starting: "Starting job",
    nothingSelected: "Choose at least one item that contains quizzes.",
    queued: "Answer verification queued",
    queuedDescription: "{count} quizzes will be checked in the background.",
    viewJob: "View job",
    failed: "Could not start answer verification",
  },
  vi: {
    button: "Kiểm tra đáp án",
    title: "Kiểm tra đáp án",
    description: "Kiểm tra lại đáp án và lời giải hai ngôn ngữ của mọi câu tĩnh trong các mục đã chọn. Đáp án sai sẽ được sửa và lưu, và câu đó trở lại trạng thái chưa duyệt.",
    items: "Mục cần kiểm tra",
    selectAll: "Tất cả mục",
    quizCount: "{count} bài",
    noQuizzes: "Không có bài",
    provider: "Nhà cung cấp AI",
    auto: "Tự động",
    questions: "Câu hỏi",
    allQuestions: "Tất cả câu hỏi",
    imageQuestions: "Chỉ câu có hình",
    imageHint: "Có hình trong đề bài hoặc trong một phương án.",
    submit: "Bắt đầu",
    cancel: "Hủy",
    starting: "Đang tạo tác vụ",
    nothingSelected: "Hãy chọn ít nhất một mục có bài thi.",
    queued: "Đã xếp hàng kiểm tra đáp án",
    queuedDescription: "{count} bài sẽ được kiểm tra trong nền.",
    viewJob: "Xem tác vụ",
    failed: "Không thể bắt đầu kiểm tra đáp án",
  },
};

/** Competition quizzes under one row of the current V3 folder, including every nested topic. */
export function v3RowQuizTargets(snapshot: RepositoryViewData, row: V3FolderRow): QuizTarget[] {
  const quizzes = snapshot.contentV2.quizzes.filter(quiz => quiz.type === "competition-paper");
  if (row.kind === "quiz") return row.contentQuiz && row.contentQuiz.type === "competition-paper"
    ? [{ topicId: row.contentQuiz.topicId, quizId: row.contentQuiz.id, title: row.contentQuiz.title }] : [];
  const topicIds = new Set(snapshot.contentV2.topics.filter(topic => {
    const path = v3TopicRelativePath(topic.filePath);
    return (row.kind === "topic" && path === row.path) || path.startsWith(`${row.path}/`);
  }).map(topic => topic.id));
  return quizzes.filter(quiz => topicIds.has(quiz.topicId))
    .sort((left, right) => left.topicId.localeCompare(right.topicId) || left.order - right.order)
    .map(quiz => ({ topicId: quiz.topicId, quizId: quiz.id, title: quiz.title }));
}

/**
 * The folder overview carries topics only. While a folder job dialog is open, this loads the quizzes of the nested
 * topics it lists, so each item can show and select its quizzes.
 */
export function useV3FolderQuizzes(open: boolean, snapshot: RepositoryViewData, currentPath: string) {
  const [loaded, setLoaded] = useState<RepositoryViewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) { setLoaded(null); setLoadError(null); return; }
    let active = true;
    const prefix = currentPath ? `${currentPath}/` : "";
    const missing = snapshot.contentV2.topics.filter(topic => topic.quizCount > 0
      && v3TopicRelativePath(topic.filePath).startsWith(prefix)
      && !snapshot.contentV2.quizzes.some(quiz => quiz.topicId === topic.id));
    void Promise.all(missing.map(topic => window.getgo.loadContentV2Route(topic.id, "v3"))).then(results => {
      if (!active) return;
      const loadedIds = new Set(missing.map(topic => topic.id));
      setLoaded({ ...snapshot, contentV2: { ...snapshot.contentV2, quizzes: [
        ...snapshot.contentV2.quizzes.filter(quiz => !loadedIds.has(quiz.topicId)),
        ...results.flatMap(result => result.content.quizzes),
      ] } });
    }).catch(cause => { if (active) setLoadError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { active = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return { loaded, loadError };
}

/** Folder-header button that queues one background /verify-answer job for the chosen items. */
export function V3VerifyAnswers({ locale, snapshot, currentPath, folderTitle, route, disabled, toast }: {
  locale: AppSettings["locale"];
  snapshot: RepositoryViewData;
  currentPath: string;
  folderTitle: string;
  route: string;
  disabled?: boolean;
  toast: ReturnType<typeof ui.useToast>;
}) {
  const copy = copies[locale === "vi" ? "vi" : "en"];
  const [open, setOpen] = useState(false);
  const { loaded, loadError } = useV3FolderQuizzes(open, snapshot, currentPath);
  const rows = useMemo(() => loaded
    ? v3FolderRows(loaded, currentPath).map(row => ({ row, quizzes: v3RowQuizTargets(loaded, row) }))
    : [], [loaded, currentPath]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [provider, setProvider] = useState<AiCliProviderPreference>("auto");
  const [scope, setScope] = useState<Scope>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Select every item with quizzes each time the dialog opens (once its quizzes are loaded), not when the
  // snapshot refreshes while open.
  useEffect(() => {
    if (!open) return;
    setError(null);
    void window.getgo.getSettings().then(settings => {
      if (isAiCliProviderPreference(settings.aiCliProvider)) setProvider(settings.aiCliProvider);
    }).catch(() => undefined);
  }, [open]);
  useEffect(() => {
    if (!loaded) return;
    setSelected(new Set(v3FolderRows(loaded, currentPath)
      .filter(row => v3RowQuizTargets(loaded, row).length).map(row => row.path)));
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
      const job = await window.getgo.startAnswerVerificationJob({ title: folderTitle, route, provider, scope, quizzes: targets });
      setOpen(false);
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
    <ui.Button color="neutral" icon={<ListChecks />} disabled={disabled} onClick={() => setOpen(true)}>{copy.button}</ui.Button>
    {open && <ui.DialogFrame presentation="modal" title={copy.title} description={copy.description}
      submitLabel={copy.submit} cancelLabel={copy.cancel} processingLabel={copy.starting}
      submitDisabled={!targets.length} busy={busy} error={error ?? loadError} onClose={() => setOpen(false)} onSubmit={submit}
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
            {rows.map(({ row, quizzes }) => <li key={`${row.kind}:${row.path}`} className={quizzes.length ? "" : "is-empty"}>
              <div>
                <strong>{row.title}</strong>
                <span>{quizzes.length ? copy.quizCount.replace("{count}", String(quizzes.length)) : copy.noQuizzes}</span>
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
          <strong>{copy.questions}</strong>
          <ui.SegmentedControl value={scope} ariaLabel={copy.questions}
            options={[{ value: "all", label: copy.allQuestions }, { value: "images", label: copy.imageQuestions }]}
            onValueChange={value => setScope(value === "images" ? "images" : "all")} />
          {scope === "images" && <span className="v3-verify-answers-hint">{copy.imageHint}</span>}
        </section>
      </div>
    </ui.DialogFrame>}
  </>;
}
