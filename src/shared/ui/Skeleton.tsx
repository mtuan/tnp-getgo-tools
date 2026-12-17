import type { CSSProperties } from "react";

/**
 * A placeholder with the geometry of what will replace it, so nothing shifts when the content loads.
 * - `text`: one line of the surrounding text (1lh tall), as wide as a typical value.
 * - `control`: a button or select, at the shared control height.
 * - `icon`: an icon button, square at the control height.
 * Give it the `label` of what is loading when it is the only sign that something is; screen readers announce it.
 */
export function Skeleton({ shape = "text", width, label, className = "" }: {
  shape?: "text" | "control" | "icon";
  width?: CSSProperties["width"];
  label?: string;
  className?: string;
}) {
  return <span className={`ui-skeleton ui-skeleton-${shape} ${className}`.trim()} style={width === undefined ? undefined : { width }}
    role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
