import { QuestionAssetInput } from "./QuestionAssetInput";

export function AssetListField({
  value,
  manifestPath,
  suggestedName,
  itemLabel,
  addLabel,
  disabled = false,
  onChange,
}: {
  value: unknown;
  manifestPath: string;
  suggestedName: string;
  itemLabel: string;
  addLabel: string;
  disabled?: boolean;
  onChange(value: string[]): void;
}) {
  const assets = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.startsWith("asset:"))
    : [];
  const update = (index: number, nextValue: string) => {
    const next = [...assets];
    if (nextValue) next[index] = nextValue;
    else next.splice(index, 1);
    onChange(next);
  };
  return <div className="schema-asset-list" aria-disabled={disabled || undefined}>
    {assets.map((asset, index) => <QuestionAssetInput
      key={`${asset}-${index}`}
      manifestPath={manifestPath}
      suggestedName={`${suggestedName}${index ? `-${index + 1}` : ""}`}
      value={asset}
      label={itemLabel.replace("{number}", String(index + 1))}
      disabled={disabled}
      onChange={(nextValue) => update(index, nextValue)}
    />)}
    <QuestionAssetInput
      key="new-asset"
      manifestPath={manifestPath}
      suggestedName={`${suggestedName}${assets.length ? `-${assets.length + 1}` : ""}`}
      label={addLabel}
      disabled={disabled}
      onChange={(nextValue) => { if (nextValue) onChange([...assets, nextValue]); }}
    />
  </div>;
}
