import { useEffect, useRef, useState } from "react";
import { Eraser, Pencil, Trash2, Undo2, Upload } from "lucide-react";
import { AnswerImageError, answerImageFromFile, createDrawingPad, type DrawingPad, type DrawingTool } from "@tnp/getgo-logics/runtime";
import { Button } from "../../../shared/ui/Button";
import { PreviewValue } from "../../../shared/ui/QuestionPreview";
import en from "../../../shared/localization/en.json";

type Copy = typeof en.questionTest;

/** An answer given as a picture, drawn here or uploaded. As in the GetGo app: ImageAnswerView in tnp-getgo-web. */
export function QuestionTestPicture({ answer, correct, finished, manifestPath, copy, onChange }: {
  answer: string;
  correct: string;
  finished: boolean;
  manifestPath: string;
  copy: Copy;
  onChange(answer: string): void;
}) {
  const file = useRef<HTMLInputElement>(null);
  /** The sheet and the picture it starts with; an uploaded picture starts another one. */
  const [sheet, setSheet] = useState({ id: 0, background: answer || undefined });
  const [error, setError] = useState("");
  if (finished) return <>
    <p className="question-test-picture-note">{copy.notMarked}</p>
    <div className="question-test-pictures">
      <figure><figcaption>{copy.yourAnswer}</figcaption><img src={answer} alt={copy.yourAnswer} /></figure>
      <figure><figcaption>{copy.correctAnswer}</figcaption><PreviewValue manifestPath={manifestPath} value={correct} alt={copy.correctAnswer} /></figure>
    </div>
  </>;
  const upload = async (picture: File | undefined) => {
    if (!picture) return;
    setError("");
    try {
      const background = await answerImageFromFile(picture);
      setSheet(current => ({ id: current.id + 1, background }));
      onChange(background);
    } catch (cause) {
      console.error("[GetGo Tools][Question test][picture failed]", cause);
      setError(copy.pictureProblems[cause instanceof AnswerImageError ? cause.problem : "unreadable"]);
    }
  };
  return <section className="question-test-picture" aria-label={copy.drawTitle}>
    <strong><Pencil size={18} aria-hidden="true" />{copy.drawTitle}</strong>
    <DrawingArea key={sheet.id} background={sheet.background} copy={copy} onChange={onChange} />
    <div className="question-test-picture-paper">
      <span>{copy.paperHint}</span>
      <Button variant="text" icon={<Upload size={16} />} onClick={() => file.current?.click()}>{copy.uploadPicture}</Button>
    </div>
    <input ref={file} type="file" accept="image/*" hidden onChange={event => {
      void upload(event.target.files?.[0]);
      event.target.value = "";
    }} />
    {error && <small className="field-error">{error}</small>}
  </section>;
}

/** The drawing is the answer after every stroke, so it can be submitted right away. */
function DrawingArea({ background, copy, onChange }: { background?: string; copy: Copy; onChange(picture: string): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<DrawingPad | null>(null);
  const answer = useRef(onChange);
  const [tool, setTool] = useState<DrawingTool>("pen");
  const [state, setState] = useState({ changed: false, empty: !background });
  const [drawing, setDrawing] = useState(false);
  useEffect(() => { answer.current = onChange; }, [onChange]);
  useEffect(() => {
    let closed = false;
    void createDrawingPad(canvas.current!, { background, onChange: next => {
      if (closed) return;
      setState(next);
      setDrawing(false);
      // The first call only reports how the sheet starts.
      if (pad.current) answer.current(next.empty ? "" : pad.current.toDataUrl());
    } }).then(created => {
      if (closed) created.destroy();
      else pad.current = created;
    }).catch(cause => console.error("[GetGo Tools][Question test][drawing failed]", cause));
    return () => { closed = true; pad.current?.destroy(); pad.current = null; };
  }, [background]);
  const choose = (next: DrawingTool) => { setTool(next); pad.current?.setTool(next); };
  return <>
    <div className="question-test-picture-tools">
      <Button icon={<Pencil />} aria-pressed={tool === "pen"} variant={tool === "pen" ? "solid" : undefined} onClick={() => choose("pen")}>{copy.pen}</Button>
      <Button icon={<Eraser />} aria-pressed={tool === "eraser"} variant={tool === "eraser" ? "solid" : undefined} onClick={() => choose("eraser")}>{copy.eraser}</Button>
      <Button icon={<Undo2 />} disabled={!state.changed} onClick={() => pad.current?.undo()}>{copy.undo}</Button>
      <Button icon={<Trash2 />} disabled={state.empty} onClick={() => pad.current?.clear()}>{copy.clear}</Button>
    </div>
    <div className="question-test-picture-sheet">
      <canvas ref={canvas} width={1200} height={750} aria-label={copy.drawTitle} onPointerDown={() => setDrawing(true)} />
      {state.empty && !drawing && <span aria-hidden="true"><Pencil size={30} />{copy.canvasHint}</span>}
    </div>
  </>;
}
