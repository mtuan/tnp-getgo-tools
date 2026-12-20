import type { DynamicQuestionAiJob } from "../../../shared/domain/models.js";
import { createJobTask, finishJobTask, finishPendingJobTasks, startJobTask } from "../../jobs/main/job-task-tracker.js";

export function pdfImportSteps(withDynamic = false) {
  return [
    createJobTask("extract", "Parse source PDF / Trích xuất PDF gốc"),
    createJobTask("assemble", "Assemble questions / Ghép câu hỏi"),
    createJobTask("normalize", "AI translation and solutions / AI dịch và giải bài"),
    createJobTask("validate", "Validate and save draft / Kiểm tra và lưu bản nháp"),
    ...(withDynamic ? [createJobTask("dynamic", "Dynamic versions / Phiên bản động")] : []),
  ];
}

export function trackPdfImport(job: DynamicQuestionAiJob, persist: () => Promise<void>, withDynamic = false) {
  const previouslyCompleted = new Set(job.steps?.filter(step => step.status === "completed").map(step => step.id) ?? []);
  const steps = job.steps = pdfImportSteps(withDynamic);
  job.logs ??= [];
  job.logs.push({ timestamp: new Date().toISOString(), stream: "system", message: job.logs.length ? "Resumed PDF import." : "Started PDF import." });
  const log = (message: string, stream: "system" | "stderr" = "system") =>
    job.logs!.push({ timestamp: new Date().toISOString(), stream, message });
  return {
    previouslyCompleted: (id: string) => previouslyCompleted.has(id),
    activity(message: string) {
      if (job.status !== "running") return;
      log(message);
      void persist().catch(error => console.error("Could not persist PDF import activity", error));
    },
    async start(id: string) {
      const task = steps.find(step => step.id === id)!;
      startJobTask(task);
      log(task.label);
      await persist();
    },
    async reuse(id: string, message: string) {
      const task = steps.find(step => step.id === id)!;
      startJobTask(task);
      finishJobTask(task, "completed", [message]);
      log(message);
      await persist();
    },
    async update(message: string, completed?: number, total?: number) {
      const task = steps.find(step => step.status === "running");
      // After the last step, later work such as Dynamic generation is logged only.
      if (!task) { log(message); await persist(); return; }
      // A message without counts keeps the task's last known progress.
      if (completed !== undefined && total) {
        task.completed = completed;
        task.total = total;
      }
      task.details.push(message);
      log(message);
      await persist();
    },
    async done(message: string) {
      const task = steps.find(step => step.status === "running");
      if (!task) { log(message); await persist(); return; }
      finishJobTask(task, "completed", [...task.details, message]);
      log(message);
      await persist();
    },
    stop(status: "failed" | "cancelled", message: string) {
      const task = steps.find(step => step.status === "running");
      if (task) finishJobTask(task, status, [...task.details, message]);
      finishPendingJobTasks(steps, "skipped");
      log(message, status === "failed" ? "stderr" : "system");
    },
  };
}
