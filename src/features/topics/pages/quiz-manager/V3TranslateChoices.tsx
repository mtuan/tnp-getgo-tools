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
    title: "Translate answer options",
    description: "A script finds options that are in one language only or hold both in one text. AI adds the missing Vietnamese or English text and separates the two languages. IKLC options stay in English. Dynamic versions get the same text. Review statuses stay as they are.",
    items: "Items to translate",
    selectAll: "All items",
    quizCount: "{count} quizzes",
    noQuizzes: "No quizzes",
    provider: "AI provider",
    auto: "Auto",
    submit: "Start job",
    cancel: "Cancel",
    starting: "Starting job",
    nothingSelected: "Choose at least one item that contains quizzes.",
    queued: "Option translation queued",
    queuedDescription: "{count} quizzes will be checked in the background.",
    failed: "Could not start the option translation",
  },
  vi: {
    title: "Dịch lựa chọn trả lời",
    description: "Công cụ tìm các lựa chọn chỉ có một ngôn ngữ hoặc gộp cả hai trong một dòng. AI viết thêm phần tiếng Việt hoặc tiếng Anh còn thiếu và tách riêng hai ngôn ngữ. Lựa chọn của IKLC giữ nguyên tiếng Anh. Phiên bản động có cùng nội dung dịch. Trạng thái duyệt được giữ nguyên.",
    items: "Mục cần dịch",
    selectAll: "Tất cả mục",
    quizCount: "{count} bài",
    noQuizzes: "Không có bài",
    provider: "Nhà cung cấp AI",
    auto: "Tự động",
    submit: "Bắt đầu",
    cancel: "Hủy",
    starting: "Đang tạo tác vụ",
    nothingSelected: "Hãy chọn ít nhất một mục có bài thi.",
    queued: "Đã xếp hàng dịch lựa chọn",
    queuedDescription: "{count} bài sẽ được kiểm tra trong nền.",
    failed: "Không thể bắt đầu dịch lựa chọn",
  },
};

/** Folder dialog that queues one background job giving the chosen items' answer options their text in both languages. */
export function V3TranslateChoices({ open, onClose, locale, snapshot, currentPath, folderTitle, route, toast }: {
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
    ? v3FolderRows(loaded, currentPath).map(row => ({ row, quizzes: v3RowQuizTargets(loaded, row) }))
    : [], [loaded, currentPath]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [provider, setProvider] = useState<AiCliProviderPreference>("auto");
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
      const job = await window.getgo.startTranslateChoicesJob({ title: folderTitle, route, provider, quizzes: targets });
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
      </div>
    </ui.DialogFrame>}
  </>;
}

/** The preload API only appears after Tools restarts with the new main process. */
export const translateChoicesAvailable = () => typeof window.getgo.startTranslateChoicesJob === "function";
