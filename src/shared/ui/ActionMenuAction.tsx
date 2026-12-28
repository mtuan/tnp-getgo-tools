import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, type ButtonColor } from "./Button";

/** Set by an ActionMenu for its children: the open menu's element (null while closed), and how to close it. */
export const ActionMenuContext = createContext<{ element: HTMLElement | null; close(): void } | null>(null);

/**
 * A header action that owns its state or dialog. On its own it is an icon button; as a child of an ActionMenu it is a
 * labelled menu item instead, and stays mounted while the menu is closed so its dialog can stay open.
 */
export function ActionMenuAction({ label, title = label, icon, color = "primary", className = "", attention = false, pressed, loading = false, disabled = false, onSelect }: {
  label: string;
  title?: string;
  icon: ReactNode;
  color?: ButtonColor;
  className?: string;
  /** Has a state the person should notice: marked with a dot, on the closed menu's button too. */
  attention?: boolean;
  pressed?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onSelect(): void;
}) {
  const menu = useContext(ActionMenuContext);
  if (!menu) return <Button variant="icon" color={color} className={className} title={title} aria-label={label}
    aria-pressed={pressed} icon={icon} loading={loading} disabled={disabled} onClick={onSelect} />;
  return <>
    {/* Keeps the action's state in the header while the menu is closed, for the dot and for card styles. */}
    <span hidden className={`ui-action-menu-state${attention ? " has-attention" : ""} ${className}`.trim()} />
    {menu.element && createPortal(<button type="button" role="menuitem" tabIndex={-1} title={title === label ? undefined : title}
      className={color === "danger" ? "ui-action-menu-item-danger" : ""} disabled={disabled || loading}
      onClick={event => {
        event.stopPropagation();
        menu.close();
        onSelect();
      }}>
      {icon}
      <span>{label}</span>
      {attention && <span className="ui-action-menu-dot" aria-hidden="true" />}
    </button>, menu.element)}
  </>;
}
