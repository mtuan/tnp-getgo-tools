import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

export function EmptyState({ icon, title, description, action, scope = "page", className = "" }: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons that lead on from here, below the description. */
  action?: ReactNode;
  /** Page states fill and center within the route viewport; section states stay bounded by their owner. */
  scope?: "page" | "section";
  className?: string;
}) {
  return <div className={`ui-empty-state ui-empty-state-${scope} ${className}`.trim()} role="status">
    <span className="ui-empty-state-icon" aria-hidden="true">{icon ?? <Inbox />}</span>
    <strong>{title}</strong>
    {description && <span>{description}</span>}
    {action && <div className="ui-empty-state-action">{action}</div>}
  </div>;
}
