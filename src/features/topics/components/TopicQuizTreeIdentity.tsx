import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, Folder, ListOrdered, Zap } from "lucide-react";
import { FourLetterIcon, parseFourLetterIcon } from "../../../shared/ui/FourLetterIcon";
import type { ContentIcon } from "../../../shared/domain/content-icon";

function TopicQuizIcon({
  topicId,
  reference,
  label,
  kind,
}: {
  topicId: string;
  reference?: ContentIcon;
  label: string;
  kind: "folder" | "topic" | "quiz";
}) {
  const [source, setSource] = useState(() =>
    typeof reference === "string" && reference.startsWith("data:image/") ? reference : "",
  );
  useEffect(() => {
    if (!reference || typeof reference !== "string") return setSource("");
    if (/^(data:image\/|https?:\/\/)/.test(reference)) {
      setSource(reference);
      return;
    }
    if (!reference.startsWith("asset:")) return setSource("");
    let active = true;
    void window.getgo
      .readContentV2TopicAsset(topicId, reference.slice("asset:".length))
      .then((value) => { if (active) setSource(value); })
      .catch(() => { if (active) setSource(""); });
    return () => { active = false; };
  }, [reference, topicId]);
  if (source) return <span className="manager-list-icon"><img src={source} alt={`${label} icon`} /></span>;
  const textIcon = parseFourLetterIcon(reference);
  if (textIcon) return <span className="manager-list-icon"><FourLetterIcon code={textIcon.code} theme={textIcon.theme} flag={textIcon.flag} region={textIcon.region} label={`${label} icon`} /></span>;
  if (typeof reference === "string" && !reference.startsWith("asset:")) return <span className="manager-list-icon manager-list-icon-text" aria-hidden="true">{reference}</span>;
  return <span className="manager-list-icon manager-list-icon-default" aria-hidden="true">{kind === "folder" ? <Folder /> : kind === "topic" ? <BookOpen /> : <ListOrdered />}</span>;
}

export function TopicQuizTreeIdentity({
  toggle,
  topicId,
  reference,
  title,
  description,
  kind,
  count,
  dynamic,
  indicator,
}: {
  toggle: ReactNode;
  topicId: string;
  reference?: ContentIcon;
  title: string;
  description: string;
  kind: "topic" | "quiz";
  count?: number;
  dynamic?: boolean;
  indicator?: ReactNode;
}) {
  return <div className="topics-tree-identity">
    {toggle}
    <TopicQuizIcon topicId={topicId} reference={reference} label={title} kind={kind} />
    <div><QuizTitle title={title} count={count} dynamic={dynamic} indicator={indicator} /><span>{description}</span></div>
  </div>;
}

export function QuizTitle({ title, count, dynamic, indicator }: { title: string; count?: number; dynamic?: boolean; indicator?: ReactNode }) {
  return <strong className="quiz-title-with-state">
    <span>{title}{count === undefined ? "" : ` (${count})`}</span>
    {dynamic && <Zap aria-label="Dynamic quiz" />}
    {indicator}
  </strong>;
}

export { TopicQuizIcon };
