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
};

type Toast = {
  show(input: { title: string; description: string; variant?: "error" }): void;
};

export function createQuizReviewSaveActions({
  manifestPath,
  copy,
  toast,
  saveQuestion,
  reconcile,
}: {
  manifestPath: string;
  copy: SaveCopy;
  toast: Toast;
  saveQuestion(path: string, record: ContestQuizQuestionRecord): Promise<ContestQuizQuestionRecord>;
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

  return {
    saveStatic: (record: ContestQuizQuestionRecord) => persist(withQuestionStatus({
      ...record,
      reviewStages: { static: false, dynamic: false },
    }, "pending"), "static"),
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
