import type { ReactNode } from "react";
import * as ui from "../../../shared/ui";

export interface V2ActionDetail {
  label: ReactNode;
  value: ReactNode;
}

export function V2ActionList({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <ui.Panel className={`v2-action-list ${className}`.trim()}>{children}</ui.Panel>;
}

export function V2ActionRow({ icon, title, description, details = [], actions, extra, tone = "primary", active = false }: {
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
  details?: V2ActionDetail[];
  actions: ReactNode;
  extra?: ReactNode;
  tone?: "primary" | "warning" | "success" | "neutral";
  active?: boolean;
}) {
  return <article className={`v2-action-row v2-action-row-${tone}${active ? " is-running" : ""}`}>
    <div className="v2-action-icon" aria-hidden="true">{icon}</div>
    <div className="v2-action-copy">
      <h2>{title}</h2>
      <p>{description}</p>
      {details.length > 0 && <dl className="v2-action-facts">{details.map((detail, index) => <div key={index}><dt>{detail.label}</dt><dd>{detail.value}</dd></div>)}</dl>}
      {extra}
    </div>
    <div className="v2-action-controls">{actions}</div>
  </article>;
}
