import type { ReactNode } from "react";
import { CalendarDays, FileQuestion, Files, FolderTree, GitCompare, Layers, RotateCcw, ScanText, Search, Settings2, Trophy } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { StructureNode } from "../../domain/contest-structure";
import { coverageTones, fill, type CoverageCopy } from "../quiz-manager/contest-coverage-copy";
import type en from "../../../../shared/localization/en.json";

export type StructureCopy = typeof en.contestStructure;

/** What a row asks the page to do: a leaf's dialogs, a node's source files, a contest's settings or PDF read. */
export type StructureAction =
  | { kind: "missing" | "compare" | "sources" | "settings"; node: StructureNode }
  | { kind: "expect" | "read"; node: StructureNode }
  | { kind: "open"; route: string };

const icons = { contest: Trophy, level: Layers, year: CalendarDays, slot: FolderTree, unplaced: FileQuestion };

export function StructureIdentity({ node, depth, toggle, copy }: { node: StructureNode; depth: number; toggle: ReactNode; copy: StructureCopy }) {
  const Icon = icons[node.kind];
  return <span className="contest-structure-identity" style={{ paddingInlineStart: depth * 20 }}>
    {toggle}
    <Icon aria-hidden="true" />
    <strong>{node.label}</strong>
    {node.kind === "level" && !node.topicId && <ui.StatusBadge tone="warning">{copy.noTopic}</ui.StatusBadge>}
  </span>;
}

/** A leaf's state; a branch's counts of what it has, lacks and holds twice. */
export function StructureStatus({ node, copy, coverage }: { node: StructureNode; copy: StructureCopy; coverage: CoverageCopy }) {
  if (node.kind === "unplaced") return null;
  if (node.cell) {
    const found = node.cell.status === "missing" && node.candidates?.some(file => file.match === "exact");
    return <ui.StatusBadge tone={found ? "primary" : coverageTones[node.cell.status]}>
      {found ? `${coverage.status.missing} · ${copy.sourceFound}` : coverage.status[node.cell.status]}
    </ui.StatusBadge>;
  }
  if (!node.children) return node.counts.noTopic ? <ui.StatusBadge tone="warning">{copy.noTopic}</ui.StatusBadge> : null;
  const { have, missing, duplicate, noTopic } = node.counts;
  return <span className="contest-structure-summary">
    {have > 0 && <ui.StatusBadge tone="success">{fill(copy.summaryHave, { count: have })}</ui.StatusBadge>}
    {missing > 0 && <ui.StatusBadge tone="danger">{fill(copy.summaryMissing, { count: missing })}</ui.StatusBadge>}
    {duplicate > 0 && <ui.StatusBadge tone="warning">{fill(copy.summaryDuplicate, { count: duplicate })}</ui.StatusBadge>}
    {noTopic > 0 && <ui.StatusBadge tone="warning">{fill(copy.summaryNoTopic, { count: noTopic })}</ui.StatusBadge>}
  </span>;
}

/** A leaf's quizzes by title; a branch's count. */
function StructureQuizzes({ node, onAction }: { node: StructureNode; onAction(action: StructureAction): void }) {
  if (!node.cell && node.kind !== "unplaced") return <>{node.counts.quizzes || "—"}</>;
  if (!node.quizzes.length) return <>—</>;
  return <span className="contest-structure-quizzes">
    {node.quizzes.map(quiz => <ui.Button key={`${quiz.topicId}/${quiz.quizId}`} variant="text" disabled={!quiz.route}
      onClick={event => { event.stopPropagation(); if (quiz.route) onAction({ kind: "open", route: quiz.route }); }}>{quiz.title}</ui.Button>)}
  </span>;
}

function StructureActions({ node, copy, onAction }: { node: StructureNode; copy: StructureCopy; onAction(action: StructureAction): void }) {
  const items: ui.ActionMenuItem[] = [];
  const add = (id: string, label: string, icon: ui.ActionMenuItem["icon"], action: StructureAction) =>
    items.push({ id, label, icon, onSelect: () => onAction(action) });
  const status = node.cell?.status;
  if (status === "missing") add("missing", copy.findSource, Search, { kind: "missing", node });
  if (node.cell && node.quizzes.length > 1) add("compare", copy.compare, GitCompare, { kind: "compare", node });
  if (status === "not-held") add("expect", copy.expectAgain, RotateCcw, { kind: "expect", node });
  if (node.sources.length) add("sources", `${copy.sources} (${node.sources.length})`, Files, { kind: "sources", node });
  if (node.kind === "contest") {
    add("read", copy.readPdfs, ScanText, { kind: "read", node });
    add("settings", copy.settings, Settings2, { kind: "settings", node });
  }
  if (!items.length) return null;
  return <span onClick={event => event.stopPropagation()}><ui.ActionMenu label={copy.actions} iconOnly compact items={items} /></span>;
}

export function structureColumns(copy: StructureCopy, coverage: CoverageCopy, onAction: (action: StructureAction) => void): ui.DataColumn<StructureNode>[] {
  return [
    { key: "name", title: copy.name, render: node => node.label },
    { key: "status", title: copy.status, width: 320, render: node => <StructureStatus node={node} copy={copy} coverage={coverage} /> },
    { key: "quizzes", title: copy.quizzes, width: 260, render: node => <StructureQuizzes node={node} onAction={onAction} /> },
    { key: "sources", title: copy.sources, width: 110, align: "center", render: node => node.sources.length
      ? <ui.Button variant="text" onClick={event => { event.stopPropagation(); onAction({ kind: "sources", node }); }}>{node.sources.length}</ui.Button> : "—" },
    { key: "actions", title: "", role: "actions", width: 56, align: "right", render: node => <StructureActions node={node} copy={copy} onAction={onAction} /> },
  ];
}
