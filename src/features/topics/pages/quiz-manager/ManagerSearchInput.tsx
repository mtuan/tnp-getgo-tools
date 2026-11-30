import { Search } from "lucide-react";

export function ManagerSearchInput({
  value,
  label,
  placeholder,
  onValueChange,
}: {
  value: string;
  label: string;
  placeholder: string;
  onValueChange(value: string): void;
}) {
  return <label className="manager-search ui-page-header-control">
    <Search size={17} />
    <input
      aria-label={label}
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
      placeholder={placeholder}
    />
  </label>;
}
