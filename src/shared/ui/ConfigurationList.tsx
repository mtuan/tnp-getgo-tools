import { useState, type ReactNode } from "react";
import { AccordionSection } from "./Accordion";
import { StatusBadge, type StatusBadgeTone } from "./StatusBadge";

export type ConfigurationItemStatus = "ready" | "not-set" | "warning" | "error";

export interface ConfigurationItemDefinition {
  id: string;
  icon: ReactNode;
  label: ReactNode;
  description?: ReactNode;
  value?: ReactNode;
  status: ConfigurationItemStatus;
  statusLabel: ReactNode;
  resolution?: ReactNode;
  action?: ReactNode;
}

export interface ConfigurationSectionDefinition {
  id: string;
  title: ReactNode;
  description?: ReactNode;
  items: ConfigurationItemDefinition[];
}

const statusMeta: Record<ConfigurationItemStatus, { tone: StatusBadgeTone }> = {
  ready: { tone: "success" },
  "not-set": { tone: "neutral" },
  warning: { tone: "warning" },
  error: { tone: "danger" },
};

export function ConfigurationSections({ sections, ariaLabel, preferenceKey = "configuration-sections" }: { sections: ConfigurationSectionDefinition[]; ariaLabel: string; preferenceKey?: string }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const setExpanded = (id: string, expanded: boolean) => setCollapsed(current => {
    const next = new Set(current);
    if (expanded) next.delete(id); else next.add(id);
    return next;
  });
  return <div className="ui-configuration-sections" aria-label={ariaLabel}>
    {sections.map((section) => <AccordionSection key={section.id} preferenceKey={`${preferenceKey}:${section.id}`} title={section.title} description={section.description} className="ui-configuration-section" variant="panel" expanded={!collapsed.has(section.id)} onExpandedChange={expanded => setExpanded(section.id, expanded)}>
      <div className="ui-configuration-items">
        {section.items.map((item) => {
          const meta = statusMeta[item.status];
          return <div className={`ui-configuration-item ui-configuration-item-${item.status}`} key={item.id}>
            <div className="ui-configuration-item-icon-frame" aria-hidden="true">{item.icon}</div>
            <div className="ui-configuration-item-copy">
              <div className="ui-configuration-item-title">
                <strong>{item.label}</strong>
                {item.value && <><span className="ui-configuration-item-value-separator" aria-hidden="true">:</span><span className="ui-configuration-item-value" title={typeof item.value === "string" ? item.value : undefined}>{item.value}</span></>}
              </div>
              {item.description && <p>{item.description}</p>}
              {item.resolution && <small>{item.resolution}</small>}
            </div>
            <div className="ui-configuration-item-meta">
              <div className="ui-configuration-item-controls">
                {item.status !== "ready" && <StatusBadge tone={meta.tone}>{item.statusLabel}</StatusBadge>}
                {item.action && <div className="ui-configuration-item-action">{item.action}</div>}
              </div>
            </div>
          </div>;
        })}
      </div>
    </AccordionSection>)}
  </div>;
}
