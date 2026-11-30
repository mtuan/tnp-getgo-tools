import { useState } from "react";
import { ImagePlus, X } from "lucide-react";

export function FormImageControl({
  value,
  disabled,
  autoFocus,
  accept,
  maxBytes,
  previewSrc,
  onChange,
}: {
  value: unknown;
  disabled: boolean;
  autoFocus: boolean;
  accept?: string;
  maxBytes?: number;
  previewSrc?: string;
  onChange(value: string): void;
}) {
  const [dragging, setDragging] = useState(false);
  const source = typeof value === "string" ? value : "";
  const directPreview = /^(?:data:image\/|https?:\/\/)/u.test(source);
  const previewSource = directPreview ? source : previewSrc ?? "";
  const load = (file?: File) => {
    if (!file?.type.startsWith("image/") || maxBytes && file.size > maxBytes) return;
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result ?? ""));
    reader.readAsDataURL(file);
  };
  return <div className={`schema-image-field ${dragging ? "dragging" : ""}`}>
    <label
      className={`schema-image-select ${disabled ? "disabled" : ""}`}
      onDragEnter={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragOver={(event) => { event.preventDefault(); if (!disabled) event.dataTransfer.dropEffect = "copy"; }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); if (!disabled) load(event.dataTransfer.files?.[0]); }}
    >
      {previewSource ? <img src={previewSource} alt="Selected image preview" /> : <ImagePlus />}
      <span>{source.startsWith("asset:") ? source.slice("asset:".length) : source ? "Replace image" : "Select or drop image"}</span>
      <input type="file" accept={accept ?? "image/png,image/jpeg,image/webp,image/svg+xml"} disabled={disabled} autoFocus={autoFocus} onChange={(event) => { load(event.target.files?.[0]); event.currentTarget.value = ""; }} />
    </label>
    {source && <button type="button" className="schema-image-remove" disabled={disabled} aria-label="Remove selected image" title="Remove image" onClick={() => onChange("")}><X /></button>}
  </div>;
}
