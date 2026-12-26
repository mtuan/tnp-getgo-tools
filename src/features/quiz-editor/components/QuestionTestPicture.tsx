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
  const [drawing, setDrawing] = useState(false);
  const [error, setError] = useState("");
  if (finished) return <>
    <p className="question-test-picture-note">{copy.notMarked}</p>
    <div className="question-test-pictures">
      <figure><figcaption>{copy.yourAnswer}</figcaption><img src={answer} alt={copy.yourAnswer} /></figure>
      <figure><figcaption>{copy.correctAnswer}</figcaption><PreviewValue manifestPath={manifestPath} value={correct} alt={copy.correctAnswer} /></figure>
    </div>
  </>;
  if (drawing) return <DrawingArea background={answer || undefined} copy={copy} onCancel={() => setDrawing(false)}
    onDone={picture => { onChange(picture); setDrawing(false); }} />;
  const upload = async (picture: File | undefined) => {
    if (!picture) return;
    setError("");
    try {
      onChange(await answerImageFromFile(picture));
    } catch (cause) {
      console.error("[GetGo Tools][Question test][picture failed]", cause);
      setError(copy.pictureProblems[cause instanceof AnswerImageError ? cause.problem : "unreadable"]);
    }
  };
  return <div className="question-test-picture">
    {answer && <img src={answer} alt={copy.yourAnswer} />}
    <div>
      <Button icon={<Pencil />} onClick={() => setDrawing(true)}>{answer ? copy.editDrawing : copy.draw}</Button>
      <Button icon={<Upload />} onClick={() => file.current?.click()}>{copy.uploadPicture}</Button>
      {answer && <Button color="danger" icon={<Trash2 />} onClick={() => onChange("")}>{copy.removeAnswer}</Button>}
    </div>
    <input ref={file} type="file" accept="image/*" hidden onChange={event => {
      void upload(event.target.files?.[0]);
      event.target.value = "";
    }} />
    {error && <small className="field-error">{error}</small>}
  </div>;
}

function DrawingArea({ background, copy, onCancel, onDone }: {
  background?: string; copy: Copy; onCancel(): void; onDone(picture: string): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pad = useRef<DrawingPad | null>(null);
  const [tool, setTool] = useState<DrawingTool>("pen");
  const [state, setState] = useState({ changed: false, empty: true });
  useEffect(() => {
    let closed = false;
    void createDrawingPad(canvas.current!, { background, onChange: next => { if (!closed) setState(next); } }).then(created => {
      if (closed) created.destroy();
      else pad.current = created;
    }).catch(cause => console.error("[GetGo Tools][Question test][drawing failed]", cause));
    return () => { closed = true; pad.current?.destroy(); pad.current = null; };
  }, [background]);
  const choose = (next: DrawingTool) => { setTool(next); pad.current?.setTool(next); };
  return <div className="question-test-picture">
    <div>
      <Button icon={<Pencil />} aria-pressed={tool === "pen"} variant={tool === "pen" ? "solid" : undefined} onClick={() => choose("pen")}>{copy.pen}</Button>
      <Button icon={<Eraser />} aria-pressed={tool === "eraser"} variant={tool === "eraser" ? "solid" : undefined} onClick={() => choose("eraser")}>{copy.eraser}</Button>
      <Button icon={<Undo2 />} disabled={!state.changed} onClick={() => pad.current?.undo()}>{copy.undo}</Button>
      <Button icon={<Trash2 />} disabled={state.empty} onClick={() => pad.current?.clear()}>{copy.clear}</Button>
    </div>
    <canvas ref={canvas} width={1200} height={900} aria-label={copy.draw} />
    <div>
      <Button onClick={onCancel}>{copy.cancel}</Button>
      <Button variant="solid" disabled={state.empty} onClick={() => pad.current && onDone(pad.current.toDataUrl())}>{copy.useDrawing}</Button>
    </div>
  </div>;
}
