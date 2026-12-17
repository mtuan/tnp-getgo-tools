import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { FolderOpen, Upload } from "lucide-react";
import type { QuizSourceExtractImage, QuizSourceExtraction } from "../../../../shared/domain/pdf-source-extraction";
import * as ui from "../../../../shared/ui";

export type PdfImagePickerCopy = {
  title: string;
  addTitle: string;
  loading: string;
  empty: string;
  select: string;
  selectMultiple: string;
  cancel: string;
  page: string;
  imageLabel: string;
  replaceFailed: string;
  addFailed: string;
};

function ExtractedImageThumbnail({
  manifestPath,
  image,
  selected,
  selectedOrder,
  copy,
  onSelect,
}: {
  manifestPath: string;
  image: QuizSourceExtractImage;
  selected: boolean;
  selectedOrder?: number;
  copy: PdfImagePickerCopy;
  onSelect(event: MouseEvent<HTMLButtonElement>): void;
}) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    let active = true;
    setSource("");
    setDimensions(null);
    setFailed(false);
    void (image.asset.startsWith("asset:") ? window.getgo.readQuizAsset(manifestPath, image.asset) : window.getgo.readQuizSourceExtractImage(manifestPath, image.asset))
      .then((value) => { if (active) setSource(value); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [image.asset, manifestPath]);
  if (failed) return null;
  const label = copy.imageLabel
    .replace("{id}", image.id)
    .replace("{page}", String(image.page));
  return (
    <button
      type="button"
      className={`pdf-extracted-image-option${selected ? " is-selected" : ""}`}
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="pdf-extracted-image-preview">
        {source ? <img src={source} alt="" onLoad={(event) => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} /> : <span className="mini-spinner" aria-hidden="true" />}
        {selectedOrder !== undefined && (
          <span className="pdf-extracted-image-order" aria-hidden="true">{selectedOrder}</span>
        )}
      </span>
      {image.page > 0 && <span>{copy.page.replace("{page}", String(image.page))}</span>}
      <span className="pdf-extracted-image-name" title={image.id}>{image.id}</span>
      <span className="pdf-extracted-image-size">{dimensions ? `${dimensions.width} × ${dimensions.height}` : "\u00a0"}{dataUrlSize(source)}</span>
    </button>
  );
}

/** File size of a base64 data URL, without decoding it. */
function dataUrlSize(source: string): string {
  const comma = source.indexOf(",");
  if (!source.startsWith("data:") || comma < 0 || !source.slice(0, comma).includes(";base64")) return "";
  const base64 = source.length - comma - 1;
  const bytes = Math.max(0, Math.floor(base64 * 3 / 4) - (source.endsWith("==") ? 2 : source.endsWith("=") ? 1 : 0));
  return ` · ${bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`}`;
}

export function PdfExtractedImagePickerDialog({
  manifestPath,
  targetReference,
  addImages,
  selectImage,
  hasSourcePdf = true,
  upload,
  copy,
  onClose,
}: {
  manifestPath: string;
  targetReference?: string;
  addImages?: (references: string[]) => Promise<void>;
  selectImage?: (reference: string) => Promise<void>;
  hasSourcePdf?: boolean;
  upload?: { title: string; label: string; failed: string; apply(file: File): Promise<void> };
  copy: PdfImagePickerCopy;
  onClose(): void;
}) {
  const [extraction, setExtraction] = useState<QuizSourceExtraction | null>(null);
  const [selected, setSelected] = useState<QuizSourceExtractImage[]>([]);
  const [loading, setLoading] = useState(hasSourcePdf);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceManifest, setSourceManifest] = useState(manifestPath);
  const relativeQuizPath = (file: string) => file.replaceAll("\\", "/").split(/\/content-v[23]\//).at(-1)!.replace(/\/(manifest|quiz)\.json$/, "");
  const [browsePath, setBrowsePath] = useState(() => relativeQuizPath(manifestPath));
  const [quizzes, setQuizzes] = useState<Array<{ filePath: string; title: string; topicId: string }>>([]);
  const [folderPaths, setFolderPaths] = useState<string[]>([]);
  const [topicsByPath, setTopicsByPath] = useState<Map<string, string>>(new Map());
  const [loadedTopics, setLoadedTopics] = useState<Set<string>>(new Set());
  const dataset = manifestPath.replaceAll("\\", "/").includes("/content-v3/") ? "v3" : "v2";
  useEffect(() => {
    let active = true;
    void window.getgo.loadContentV2Route(undefined, dataset).then(data => {
      if (active) {
        const topicPath = (filePath: string) => filePath.replaceAll("\\", "/").split(/\/content-v[23]\//).at(-1)!.replace(/\/(manifest|topic)\.json$/, "");
        setQuizzes(data.content.quizzes);
        setLoadedTopics(new Set(data.content.quizzes.map(quiz => quiz.topicId)));
        setTopicsByPath(new Map(data.content.topics.map(topic => [topicPath(topic.filePath), topic.id])));
        setFolderPaths(data.content.topics.map(topic => topicPath(topic.filePath)));
      }
    }).catch(cause => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, [manifestPath, dataset]);
  // The V3 overview carries topics only: a topic folder loads its quizzes when it is browsed.
  const browsedTopicId = topicsByPath.get(browsePath);
  useEffect(() => {
    if (!browsedTopicId || loadedTopics.has(browsedTopicId)) return;
    let active = true;
    void window.getgo.loadContentV2Route(browsedTopicId, dataset).then(data => {
      if (!active) return;
      setQuizzes(current => [...current.filter(quiz => quiz.topicId !== browsedTopicId), ...data.content.quizzes]);
      setLoadedTopics(current => new Set(current).add(browsedTopicId));
    }).catch(cause => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, [browsedTopicId, loadedTopics, dataset]);

  const uploadInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelected([]);
    setExtraction(null);
    setError(null);
    if (!sourceManifest) { setLoading(false); return; }
    setLoading(true);
    let active = true;
    void window.getgo.listQuizPickerAssets(sourceManifest)
      .then((images) => { if (active) setExtraction({ sourceSha256: "", summary: { pages: 0, text: 0, images: images.length }, images }); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [hasSourcePdf, manifestPath, sourceManifest]);

  const apply = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (targetReference) {
        const result = await window.getgo.replaceQuizAssetFromSourceExtract(
          manifestPath,
          targetReference,
          selected[0].asset,
          sourceManifest,
        );
        window.dispatchEvent(new CustomEvent("getgo:quiz-asset-updated", {
          detail: { manifestPath, reference: targetReference, preview: result.preview },
        }));
      } else if (selectImage) {
        const result = await window.getgo.copyQuizPickerAsset(sourceManifest, manifestPath, selected[0].asset);
        await selectImage(result.reference);
      } else if (addImages) {
        const results = await Promise.all(selected.map((image) =>
          window.getgo.copyQuizPickerAsset(sourceManifest, manifestPath, image.asset)
        ));
        await addImages(results.map((result) => result.reference));
      } else {
        throw new Error("No image destination was selected.");
      }
      onClose();
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      setError(`${targetReference ? copy.replaceFailed : copy.addFailed} ${detail}`.trim());
      setBusy(false);
    }
  };

  const uploadFile = async (file?: File) => {
    if (!file || !upload || busy) return;
    setBusy(true);
    setError(null);
    try {
      await upload.apply(file);
      onClose();
    } catch (cause) {
      setError(`${upload.failed} ${cause instanceof Error ? cause.message : String(cause)}`.trim());
      setBusy(false);
    }
  };

  return (
    <ui.DialogFrame
      presentation="modal"
      className="pdf-extracted-image-dialog"
      title={upload?.title ?? (targetReference || selectImage ? copy.title : copy.addTitle)}
      busy={busy}
      error={error}
      cancelLabel={copy.cancel}
      submitLabel={targetReference || selectImage ? copy.select : copy.selectMultiple}
      submitDisabled={loading || !selected.length}
      onClose={onClose}
      onSubmit={apply}
      leadingAction={upload && <ui.Button variant="outline" icon={<Upload />} disabled={busy} onClick={() => uploadInput.current?.click()}>{upload.label}</ui.Button>}
    >
        <input ref={uploadInput} className="visually-hidden" type="file" accept="image/*" tabIndex={-1}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void uploadFile(file);
          }} />

      <ui.PathInput value={browsePath} rootLabel={manifestPath.includes("content-v3") ? "V3" : "V2"}
        label={copy.title} onNavigate={path => {
          setBrowsePath(path);
          setSourceManifest(quizzes.find(quiz => relativeQuizPath(quiz.filePath) === path)?.filePath
            ?? (path === relativeQuizPath(manifestPath) ? manifestPath : ""));
        }} />
      {!sourceManifest && <div className="pdf-extracted-image-grid">{Array.from(new Set([...folderPaths, ...quizzes.map(quiz => relativeQuizPath(quiz.filePath))]
        .filter(path => path.startsWith(browsePath ? browsePath + "/" : ""))
        .map(path => path.slice(browsePath ? browsePath.length + 1 : 0).split("/")[0]))).sort().map(name => {
          const path = browsePath ? browsePath + "/" + name : name;
          const quiz = quizzes.find(item => relativeQuizPath(item.filePath) === path);
          return <ui.Button key={path} className="pdf-extracted-image-option" variant="outline" onClick={() => { setBrowsePath(path); setSourceManifest(quiz?.filePath ?? ""); }}>
            <span className="pdf-extracted-image-preview"><FolderOpen size={48} /></span>
            <span>{quiz?.title ?? name}</span>
          </ui.Button>;
        })}</div>}
      {loading ? (
        <ui.PageLoading label={copy.loading} className="pdf-extracted-image-loading" />
      ) : extraction?.images.length ? (
        <div className="pdf-extracted-image-grid">
          {extraction.images.map((image) => {
            const selectedIndex = selected.findIndex((item) => item.id === image.id);
            return (
              <ExtractedImageThumbnail
                key={image.id}
                manifestPath={sourceManifest}
                image={image}
                selected={selectedIndex >= 0}
                selectedOrder={selectedIndex >= 0 && !targetReference && !selectImage ? selectedIndex + 1 : undefined}
                copy={copy}
                onSelect={(event) => setSelected((current) => {
                  if (targetReference || selectImage) return [image];
                  if (!event.metaKey && !event.ctrlKey) return [image];
                  const currentIndex = current.findIndex((item) => item.id === image.id);
                  return currentIndex >= 0
                    ? current.filter((_, index) => index !== currentIndex)
                    : [...current, image];
                })}
              />
            );
          })}
        </div>
      ) : !error && sourceManifest ? (
        <ui.EmptyState scope="section" title={copy.empty} />
      ) : null}
    </ui.DialogFrame>
  );
}
