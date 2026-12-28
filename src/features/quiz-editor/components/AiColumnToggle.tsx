import { useEffect, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** Collapses the AI column to a strip and opens it again. On the strip it shows a running request or a waiting result. */
export function AiColumnToggle({ locale, collapsed, busy, replies, draftWaiting, onToggle }: {
  locale: AppSettings["locale"];
  collapsed: boolean;
  busy: boolean;
  /** How many requests have an answer; one more while collapsed is a result not seen yet. */
  replies: number;
  /** An AI draft is not saved or discarded yet. */
  draftWaiting: boolean;
  onToggle(): void;
}) {
  const copy = (locale === "vi" ? vi : en).quizCompare;
  const [seen, setSeen] = useState(replies);
  useEffect(() => { if (!collapsed) setSeen(replies); }, [collapsed, replies]);
  const waiting = collapsed && !busy && (draftWaiting || replies > seen);
  const action = collapsed ? copy.expandAiColumn : copy.collapseAiColumn;
  const status = !collapsed ? "" : busy ? copy.aiConversationWorking : waiting ? copy.aiResultWaiting : "";
  const label = status ? `${action} · ${status}` : action;
  return <span className={`ai-column-toggle${waiting ? " has-attention" : ""}`}>
    <ui.Button variant="icon" color="neutral" type="button" title={label} aria-label={label} aria-expanded={!collapsed}
      icon={collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />} onClick={onToggle} />
    {collapsed && busy && <span className="mini-spinner" aria-hidden="true" />}
  </span>;
}
