import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import * as ui from "../../../../shared/ui";
import type { CoverageCell, PlacedQuiz } from "../../domain/contest-coverage";
import { fill, type CoverageCopy } from "./contest-coverage-copy";

/** One quiz's source PDF, read through the preload bridge into a blob URL. */
function SourcePdf({ quiz, copy }: { quiz: PlacedQuiz; copy: CoverageCopy }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setUrl(null);
    setError(null);
    if (!quiz.manifestPath) { setError(copy.noSourcePdf); return; }
    window.getgo.readQuizSourcePdf(quiz.manifestPath).then(bytes => {
      if (!active) return;
      const buffer = new Uint8Array(bytes.byteLength);
      buffer.set(bytes);
      objectUrl = URL.createObjectURL(new Blob([buffer.buffer], { type: "application/pdf" }));
      setUrl(objectUrl);
    }, () => { if (active) setError(copy.noSourcePdf); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [quiz.manifestPath, copy.noSourcePdf]);
  if (error) return <ui.EmptyState scope="section" title={error} />;
  if (!url) return <ui.PageLoading label={copy.pdfLoading} />;
  return <iframe src={url} title={quiz.title} />;
}

/**
 * The papers of a slot that holds more than one quiz, side by side, to tell a real duplicate from different papers
 * (another country's edition, a second exam of the same year).
 */
export function V3CoverageCompareDialog({ cell, slot, copy, onNavigate, onClose }: {
  cell: CoverageCell; slot: string; copy: CoverageCopy; onNavigate(route: string): void; onClose(): void;
}) {
  const quizzes = [...cell.quizzes, ...cell.extras];
  const shared = new Set(quizzes.map(quiz => quiz.sourceSha256).filter((sha, index, all) => sha && all.indexOf(sha) !== index));
  return <ui.DialogFrame presentation="modal" className="contest-coverage-compare" title={fill(copy.compareTitle, { slot })}
    description={cell.status === "duplicate" ? copy.duplicateHint : copy.severalHint} busy={false} error={null} hideFooter
    onClose={onClose} onSubmit={event => event.preventDefault()}>
    <div className="contest-coverage-compare-grid" style={{ gridTemplateColumns: `repeat(${quizzes.length}, minmax(360px, 1fr))` }}>
      {quizzes.map(quiz => <section key={`${quiz.topicId}/${quiz.quizId}`} className="contest-coverage-compare-pane">
        <header>
          <div className="v3-folder-entry-copy">
            <strong title={quiz.title}>{quiz.title}</strong>
            <ui.CellText lines={1} muted>{quiz.quizId}</ui.CellText>
          </div>
          {quiz.sourceSha256 && shared.has(quiz.sourceSha256) && <ui.StatusBadge tone="warning">{copy.samePdf}</ui.StatusBadge>}
          {quiz.route && <ui.Button icon={<ExternalLink />} onClick={() => { onClose(); onNavigate(quiz.route!); }}>{copy.openQuiz}</ui.Button>}
        </header>
        <SourcePdf quiz={quiz} copy={copy} />
      </section>)}
    </div>
  </ui.DialogFrame>;
}
