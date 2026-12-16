import { useEffect, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { AppSettings, ContestQuizQuestionRecord } from "../../../shared/domain/models";
import type { ContentV3DeployTarget, ContentV3QuizPreview as Preview } from "../../content-v3-deploy/domain/content-v3-deploy";
import type { ContentV2Question } from "../../topics/domain/content-v2";
import { toManagerQuestion } from "../../topics/pages/ContentV2QuizManager";
import { questionService } from "../../quiz-editor/components/question-service";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";

/**
 * A synced quiz as the app loads it from Firebase (catalog entry, player JSON, images from Storage), with its
 * hidden status and Hide / Show in the header. Opened from a synced quiz row of the Dev and Prod Quizzes tab.
 */
export function ContentV3QuizPreview({ locale, target, projectId, quizId, tabs, onHiddenChange }: {
  locale: AppSettings["locale"]; target: ContentV3DeployTarget; projectId: string; quizId: string; tabs: ReactNode;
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
      try { const next = await window.getgo.previewContentV3Quiz(target, quizId); if (active) setPreview(next); }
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
  const header = <ui.PageHeader title={preview?.title ?? quizId} actions={preview && <ui.ControlGroup>
    <ui.StatusBadge tone={preview.hidden ? "neutral" : "success"}>{preview.hidden ? copy.contentV3StatusHidden : copy.contentV3Visible}</ui.StatusBadge>
    <ui.Button variant="solid" color="primary" icon={preview.hidden ? <Eye /> : <EyeOff />} loading={saving} onClick={toggle}>{preview.hidden ? copy.contentV3Show : copy.contentV3Hide}</ui.Button>
  </ui.ControlGroup>} />;
  return <>
    {header}
    {tabs}
    {error && <ui.ErrorFrame message={error} />}
    {!preview && !error && <ui.PageLoading label={copy.contentV3PreviewLoading} />}
    {preview && <>
      <ui.Banner tone="info">{copy.contentV3PreviewFrom.replace("{project}", preview.projectId).replace("{count}", String(preview.questions.length))}</ui.Banner>
      {preview.questions.map((question, index) => {
        const heading = copy.contentV3PreviewQuestion.replace("{number}", String(index + 1));
        // The player JSON carries a dynamic question's compiled code only, not its source, so the preview shows the
        // static version. One question that cannot be shown is reported in its place; the rest still render.
        try {
          const { dynamic: _compiled, ...staticOnly } = question;
          const record = toManagerQuestion(staticOnly as unknown as ContentV2Question) as ContestQuizQuestionRecord;
          return <ui.QuestionPreview key={String(question.id ?? index)} heading={heading}
            question={questionService.loadStatic(record).question} manifestPath="" supportedLanguages={preview.supportedLanguages} locale={locale} density="compact" />;
        } catch (cause) {
          return <ui.ErrorFrame key={String(question.id ?? index)} message={`${heading}: ${cause instanceof Error ? cause.message : String(cause)}`} />;
        }
      })}
    </>}
  </>;
}
