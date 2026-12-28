import type { ContestQuizQuestionRecord } from "../../../../shared/domain/models";
import type { GeneratedQuestion } from "../../../quiz-editor/components/question-service";
import { applyDynamicInlineEdits, DynamicInlineLogicEditError } from "../../../quiz-editor/domain/dynamic-inline-edit";
import { withQuestionStatus } from "../../../quiz-editor/domain/question-status";

type SaveCopy = {
  staticSaved: string;
  staticSavedDescription: string;
  staticSaveFailed: string;
  dynamicSaved: string;
  dynamicSavedDescription: string;
  dynamicSaveFailed: string;
  dynamicInlineLogicChangeUnsupported: string;
  staticPanel: string;
  dynamicPanel: string;
  reviewedState: string;
  notReviewedState: string;
  reviewUpdated: string;
  reviewUpdatedDescription: string;
  reviewUpdateFailed: string;
  reviewQuestionChanged: string;
};

type Toast = {
  show(input: { title: string; description: string; variant?: "error" }): void;
};

/** The record with one stage's review status changed; the other stage keeps its own. */
function withReviewStage(record: ContestQuizQuestionRecord, stage: "static" | "dynamic", reviewed: boolean) {
  const reviewStages = {
    ...(record.reviewStages ?? { static: record.status === "verified", dynamic: record.status === "verified" }),
    [stage]: reviewed,
  };
  return withQuestionStatus({ ...record, reviewStages },
    reviewStages.static && reviewStages.dynamic ? "verified" : "pending");
}

/** What a static review vouches for, whatever the order of its fields. */
const staticContent = ({ text_en, text_vn, image_datas, answer, explanation, contextRef }: ContestQuizQuestionRecord) =>
  JSON.stringify([text_en, text_vn, image_datas, answer, explanation, contextRef], (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : 1)) : value);

export function createQuizReviewSaveActions({
  manifestPath,
  locale,
  copy,
  toast,
  saveQuestion,
  loadQuestions,
  reconcile,
}: {
  manifestPath: string;
  locale: string;
  copy: SaveCopy;
  toast: Toast;
  saveQuestion(path: string, record: ContestQuizQuestionRecord): Promise<ContestQuizQuestionRecord>;
  loadQuestions(path: string): Promise<ContestQuizQuestionRecord[]>;
  reconcile(record: ContestQuizQuestionRecord): void;
}) {
  const persist = async (
    record: ContestQuizQuestionRecord,
    kind: "static" | "dynamic",
  ) => {
    try {
      const saved = await saveQuestion(manifestPath, record);
      reconcile(saved);
      toast.show({
        title: kind === "static" ? copy.staticSaved : copy.dynamicSaved,
        description: (kind === "static" ? copy.staticSavedDescription : copy.dynamicSavedDescription)
          .replace("{number}", String(saved.question_no)),
      });
    } catch (cause) {
      toast.show({
        title: kind === "static" ? copy.staticSaveFailed : copy.dynamicSaveFailed,
        description: cause instanceof Error ? cause.message : String(cause),
        variant: "error",
      });
      throw cause;
    }
  };

  const reportingReviewFailure = async (save: () => Promise<void>) => {
    try {
      await save();
    } catch (cause) {
      toast.show({
        title: copy.reviewUpdateFailed,
        description: cause instanceof Error ? cause.message : String(cause),
        variant: "error",
      });
      throw cause;
    }
  };
  const persistReviewed = async (record: ContestQuizQuestionRecord, stage: "static" | "dynamic", reviewed: boolean) => {
    reconcile(await saveQuestion(manifestPath, withReviewStage(record, stage, reviewed)));
    toast.show({
      title: copy.reviewUpdated,
      description: copy.reviewUpdatedDescription
        .replace("{stage}", (stage === "static" ? copy.staticPanel : copy.dynamicPanel).toLocaleLowerCase(locale))
        .replace("{status}", reviewed ? copy.reviewedState : copy.notReviewedState),
    });
  };

  return {
    saveReviewed: (record: ContestQuizQuestionRecord, stage: "static" | "dynamic", reviewed: boolean) =>
      reportingReviewFailure(() => persistReviewed(record, stage, reviewed)),
    /** For a page a running job can change: the saved question is read again, and a changed one is shown instead of reviewed. */
    toggleStaticReviewedAsShown: (shown: ContestQuizQuestionRecord) => reportingReviewFailure(async () => {
      const latest = (await loadQuestions(manifestPath)).find(({ question_no }) => String(question_no) === String(shown.question_no));
      if (!latest || staticContent(latest) !== staticContent(shown)) {
        if (latest) reconcile(latest);
        throw new Error(copy.reviewQuestionChanged);
      }
      await persistReviewed(latest, "static", !shown.reviewStages?.static);
    }),
    saveStatic: (record: ContestQuizQuestionRecord) => persist(withQuestionStatus({
      ...record,
      reviewStages: { static: false, dynamic: false },
    }, "pending"), "static"),
    /** Shows the question as it is saved now, after a job changed it. */
    reloadStatic: async (shown: ContestQuizQuestionRecord) => {
      const latest = (await loadQuestions(manifestPath)).find(({ question_no }) => String(question_no) === String(shown.question_no));
      if (latest) reconcile(latest);
    },
    saveDynamic: async (
      record: ContestQuizQuestionRecord,
      original: GeneratedQuestion,
      edited: ContestQuizQuestionRecord,
    ) => {
      let changed: ContestQuizQuestionRecord;
      try {
        changed = await applyDynamicInlineEdits(record, original, edited);
      } catch (cause) {
        if (!(cause instanceof DynamicInlineLogicEditError)) throw cause;
        toast.show({
          title: copy.dynamicSaveFailed,
          description: copy.dynamicInlineLogicChangeUnsupported,
          variant: "error",
        });
        throw new Error(copy.dynamicInlineLogicChangeUnsupported);
      }
      return persist(withQuestionStatus({
        ...changed,
        reviewStages: {
          static: Boolean(record.reviewStages?.static),
          dynamic: false,
        },
      }, "pending"), "dynamic");
    },
    saveReflected: (record: ContestQuizQuestionRecord) => persist(record, "dynamic"),
  };
}
