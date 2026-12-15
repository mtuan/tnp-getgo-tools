import type { ReactNode } from "react";

/**
 * One step of a platform's development workflow (local testing, Dev, Production). The featured stage is the
 * everyday one and gets the strongest emphasis; later stages read as follow-up steps.
 */
export function V2WorkflowStage({ step, title, description, tone = "primary", featured = false, children }: {
  step: number;
  title: ReactNode;
  description: ReactNode;
  tone?: "primary" | "warning";
  featured?: boolean;
  children: ReactNode;
}) {
  return <section className={`v2-stage v2-stage-${tone}${featured ? " is-featured" : ""}`}>
    <header className="v2-stage-header">
      <b aria-hidden="true">{step}</b>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </header>
    {children}
  </section>;
}
