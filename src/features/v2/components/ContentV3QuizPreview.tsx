import { useCallback, useEffect, useState, type ReactNode } from "react";
import { QuestionAssetSourceContext } from "../../../shared/ui/QuestionPreview";
import { imageAssetPath } from "../../../shared/domain/image-asset-reference";
import { Eye, EyeOff } from "lucide-react";
import type { ContentV3DeployTarget, ContentV3QuizPreview as Preview } from "../../content-v3-deploy/domain/content-v3-deploy";
import type { AppSettings } from "../../../shared/domain/models";
import { ContentV3PreviewQuestion } from "./ContentV3PreviewQuestion";
import { questionNumberOf } from "../../topics/domain/shared-context";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";

/** While a quiz preview loads, its banner and question cards keep their place as skeletons. */
export function QuizPreviewLoading({ label }: { label: string }) {
  return <div className="content-v3-preview-loading" aria-busy="true">
    <ui.Skeleton shape="control" width="100%" label={label} />
    {Array.from({ length: 3 }, (_, index) => <div key={index} className="content-v3-preview-loading-question">
      <ui.Skeleton width="min(36em, 90%)" /><ui.Skeleton width="min(28em, 70%)" /><ui.Skeleton width="min(20em, 50%)" />
    </div>)}
  </div>;
}

/** A quiz's questions as players see them, with the images that came with it. */
export function QuizPreviewQuestions({ preview, locale }: { preview: Pick<Preview, "questions" | "images" | "sharedCode" | "supportedLanguages">; locale: AppSettings["locale"] }) {
  const { images } = preview;
  const assetSource = useCallback(async (reference: string) => images[imageAssetPath(reference)] ?? null, [images]);
  return <QuestionAssetSourceContext.Provider value={assetSource}><div className="content-v3-preview-questions">
    {preview.questions.map((question, index) => <ContentV3PreviewQuestion key={String(question.id ?? index)} question={question}
      number={questionNumberOf({ id: String(question.id ?? ""), order: Number(question.order ?? index) })} sharedCode={preview.sharedCode} locale={locale} supportedLanguages={preview.supportedLanguages} />)}
  </div></QuestionAssetSourceContext.Provider>;
}

/**
 * A synced quiz as the app loads it from Firebase (catalog entry, player JSON, images from Storage), with its
 * hidden status and Hide / Show in the header. Opened from a synced quiz row of the Dev and Prod Quizzes tab.
 */
export function ContentV3QuizPreview({ locale, target, projectId, quizId, tabs, crumbLabels, knownTitle, onHiddenChange, load, hiding }: {
  locale: AppSettings["locale"]; target: ContentV3DeployTarget; projectId: string; quizId: string; tabs: ReactNode;
  /** Loads the quiz from Firebase in the tab's format (the V3 catalog, or the V2 collections). */
  load(target: ContentV3DeployTarget, quizId: string): Promise<Preview>;
  /** Whether the format can hide a quiz (V3 only): shows the hidden status and Hide / Show. */
  hiding: boolean;
  /** Names of the folder crumbs above the quiz (the crumbs come from the route). */
  crumbLabels: Record<string, string>;
  /** The quiz's title from the deploy state, shown until the preview has loaded. */
  knownTitle?: string;
  /** Tells the Quizzes tab the new hidden status, so it needs no reload. */
  onHiddenChange(hidden: boolean): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    setPreview(null); setError(null);
    auth.requireEnvironmentAuth({ environment: target, projectId }, async () => {
      try { const next = await load(target, quizId); if (active) setPreview(next); }
      catch (cause) { if (active) setError(cause instanceof Error ? cause.message : String(cause)); }
    });
    return () => { active = false; };
  }, [target, projectId, quizId]);
  const toggle = () => {
    if (!preview) return;
    const hidden = !preview.hidden;
    if (target === "production" && !window.confirm((hidden ? copy.contentV3HideProductionConfirm : copy.contentV3ShowProductionConfirm).replace("{name}", preview.title))) return;
    auth.requireEnvironmentAuth({ environment: target, projectId }, async () => {
      setSaving(true); setError(null);
      try {
        await window.getgo.setContentV3Hidden(target, [{ kind: "quiz", id: quizId }], hidden);
        setPreview({ ...preview, hidden });
        onHiddenChange(hidden);
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setSaving(false); }
    });
  };
  const header = <ui.PageHeader title={preview?.title ?? knownTitle ?? quizId} crumbLabels={crumbLabels} actions={!hiding ? undefined : !preview
    ? <ui.ControlGroup><ui.Skeleton shape="control" width="6em" /><ui.Skeleton shape="control" width="7em" /></ui.ControlGroup>
    : <ui.ControlGroup>
    <ui.StatusBadge tone={preview.hidden ? "neutral" : "success"}>{preview.hidden ? copy.contentV3StatusHidden : copy.contentV3Visible}</ui.StatusBadge>
    <ui.Button variant="solid" color="primary" icon={preview.hidden ? <Eye /> : <EyeOff />} loading={saving} onClick={toggle}>{preview.hidden ? copy.contentV3Show : copy.contentV3Hide}</ui.Button>
  </ui.ControlGroup>} />;
  return <>
    {header}
    {tabs}
    {error && <ui.ErrorFrame message={error} />}
    {!preview && !error && <QuizPreviewLoading label={copy.contentV3PreviewLoading} />}
    {preview && <>
      <ui.Banner tone="info">{copy.contentV3PreviewFrom.replace("{project}", preview.projectId).replace("{count}", String(preview.questions.length))}</ui.Banner>
      <QuizPreviewQuestions preview={preview} locale={locale} />
    </>}
  </>;
}
