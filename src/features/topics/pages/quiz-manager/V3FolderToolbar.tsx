import { useState } from "react";
import { BookOpenText, FileUp, FolderPlus, Languages, ListChecks, Plus, Sigma, Sparkles } from "lucide-react";
import type { AppSettings, RepositoryViewData } from "../../../../shared/domain/models";
import { ActionMenu } from "../../../../shared/ui/ActionMenu";
import type * as ui from "../../../../shared/ui";
import { V3DetectContexts, detectContextsAvailable } from "./V3DetectContexts";
import { V3ConvertDynamic, convertDynamicAvailable } from "./V3ConvertDynamic";
import { V3CheckAnswers, checkAnswersAvailable } from "./V3CheckAnswers";
import { V3ConvertLatex, convertLatexAvailable } from "./V3ConvertLatex";
import { V3TranslateChoices, translateChoicesAvailable } from "./V3TranslateChoices";

const copies = {
  en: {
    add: "Add",
    createFolder: "Create folder",
    importPdf: "Import PDF",
    ai: "AI",
    aiHint: "Runs on this folder",
    extractContexts: "Extract context questions",
    convertDynamic: "Convert to dynamic questions",
    convertLatex: "Convert LaTeX questions",
    translateChoices: "Translate answer options",
    checkAnswers: "Check answers",
    restartRequired: "Restart GetGo Tools to enable this.",
  },
  vi: {
    add: "Thêm",
    createFolder: "Tạo thư mục",
    importPdf: "Nhập PDF",
    ai: "AI",
    aiHint: "Chạy trên thư mục này",
    extractContexts: "Tách câu ngữ cảnh",
    convertDynamic: "Chuyển sang câu động",
    convertLatex: "Chuyển câu hỏi sang LaTeX",
    translateChoices: "Dịch lựa chọn trả lời",
    checkAnswers: "Kiểm tra đáp án",
    restartRequired: "Khởi động lại GetGo Tools để bật tính năng này.",
  },
};

type AiDialog = "contexts" | "dynamic" | "latex" | "choices" | "checks";

/** The content-v3 folder header: an Add menu (folder, PDF import) and an AI menu whose jobs run on the current folder. */
export function V3FolderToolbar({ locale, snapshot, currentPath, folderTitle, route, disabled, toast,
  importRequiresTopic, canImport, onCreateFolder, onImportPdf }: {
  locale: AppSettings["locale"];
  snapshot: RepositoryViewData;
  currentPath: string;
  folderTitle: string;
  route: string;
  disabled?: boolean;
  toast: ReturnType<typeof ui.useToast>;
  importRequiresTopic: string;
  canImport: boolean;
  onCreateFolder(): void;
  onImportPdf(): void;
}) {
  const copy = copies[locale === "vi" ? "vi" : "en"];
  const [dialog, setDialog] = useState<AiDialog | null>(null);
  const close = () => setDialog(null);
  const shared = { locale, snapshot, currentPath, folderTitle, route, toast, onClose: close };
  const aiItem = (id: AiDialog, label: string, icon: typeof Sparkles, available: boolean) => ({
    id, label, icon, disabled: !available, ...(available ? {} : { description: copy.restartRequired }),
    onSelect: () => setDialog(id),
  });
  return <>
    <ActionMenu label={copy.add} triggerIcon={<Plus size={16} />} disabled={disabled} items={[
      { id: "create-folder", label: copy.createFolder, icon: FolderPlus, onSelect: onCreateFolder },
      { id: "import-pdf", label: copy.importPdf, icon: FileUp, disabled: !canImport,
        ...(canImport ? {} : { description: importRequiresTopic }), onSelect: onImportPdf },
    ]} />
    <ActionMenu label={copy.ai} triggerIcon={<Sparkles size={16} />} disabled={disabled} items={[
      { id: "ai-hint", type: "label", label: copy.aiHint },
      aiItem("contexts", copy.extractContexts, BookOpenText, detectContextsAvailable()),
      aiItem("dynamic", copy.convertDynamic, Sparkles, convertDynamicAvailable()),
      aiItem("latex", copy.convertLatex, Sigma, convertLatexAvailable()),
      aiItem("choices", copy.translateChoices, Languages, translateChoicesAvailable()),
      aiItem("checks", copy.checkAnswers, ListChecks, checkAnswersAvailable()),
    ]} />
    <V3DetectContexts open={dialog === "contexts"} {...shared} />
    <V3ConvertDynamic open={dialog === "dynamic"} {...shared} />
    <V3ConvertLatex open={dialog === "latex"} {...shared} />
    <V3TranslateChoices open={dialog === "choices"} {...shared} />
    <V3CheckAnswers open={dialog === "checks"} {...shared} />
  </>;
}
