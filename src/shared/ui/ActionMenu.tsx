import { ChevronDown, Dot, MoreHorizontal, type LucideIcon } from "lucide-react";
import { createPortal } from "react-dom";
import { useId, type MouseEvent, type ReactNode } from "react";
import { Button, type ButtonColor, type ButtonVariant } from "./Button";
import { TableActionButton } from "./TableActionButton";
import { useSelectDropdown } from "./Select";

export interface ActionMenuItem {
  id: string;
  label?: string;
  icon?: LucideIcon;
  trailingIcon?: LucideIcon;
  type?: "item" | "label" | "separator";
  disabled?: boolean;
  color?: "normal" | "danger";
  onSelect?(): void;
}

// ActionMenu owns the icon-slot convention: callers should provide a
// meaningful icon when one exists, while the neutral fallback keeps every
// actionable row aligned when they do not.
const DefaultActionMenuIcon = Dot;

export function ActionMenu({
  label = "Actions",
  items,
  disabled = false,
  variant = "outline",
  color = "neutral",
  iconOnly = false,
  iconButton = false,
  compact = false,
  buttonClassName = "",
  menuClassName = "",
  triggerIcon,
  triggerTabIndex,
}: {
  label?: string;
  items: ActionMenuItem[];
  disabled?: boolean;
  variant?: ButtonVariant;
  color?: ButtonColor;
  iconOnly?: boolean;
  iconButton?: boolean;
  compact?: boolean;
  buttonClassName?: string;
  menuClassName?: string;
  triggerIcon?: ReactNode;
  triggerTabIndex?: number;
}) {
  const dropdown = useSelectDropdown();
  const menuId = useId();
  const triggerProps = {
    className: buttonClassName,
    color,
    disabled,
    tabIndex: triggerTabIndex,
    "aria-label": iconOnly || iconButton || compact ? label : undefined,
    title: iconOnly || iconButton || compact ? label : undefined,
    "aria-haspopup": "menu" as const,
    "aria-controls": menuId,
    "aria-expanded": dropdown.open,
    onKeyDown: dropdown.onTriggerKeyDown,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      dropdown.setOpen((open) => {
        if (!open) dropdown.focusItem("first");
        return !open;
      });
    },
  };
  return (
    <div className="ui-action-menu-trigger" ref={dropdown.ref}>
      {iconButton ? (
        <Button {...triggerProps} variant="icon" icon={triggerIcon ?? <MoreHorizontal />} />
      ) : iconOnly ? (
        <TableActionButton {...triggerProps} variant={variant} icon={triggerIcon ?? <MoreHorizontal />} />
      ) : compact ? (
        <Button {...triggerProps} variant={variant} icon={triggerIcon ?? <MoreHorizontal />}>
          <ChevronDown size={14} />
        </Button>
      ) : (
        <Button {...triggerProps} variant={variant}>
          {triggerIcon}
          {label}
          <ChevronDown size={14} />
        </Button>
      )}
      {dropdown.open &&
        createPortal(
          <div
            id={menuId}
            ref={dropdown.menuRef}
            className={`ui-action-menu ${menuClassName}`.trim()}
            role="menu"
            onKeyDown={dropdown.onMenuKeyDown}
            style={{
              right: Math.max(
                8,
                window.innerWidth -
                  dropdown.position.left -
                  dropdown.position.width,
              ),
              top: dropdown.openUp ? "auto" : dropdown.position.top,
              bottom: dropdown.openUp ? dropdown.position.bottom : "auto",
            }}
          >
            {items.map((item) => {
              if (item.type === "separator")
                return <div className="ui-action-menu-separator" role="separator" key={item.id} />;
              if (item.type === "label")
                return (
                  <div className="ui-action-menu-label" key={item.id}>
                    {item.label}
                  </div>
                );
              const Icon = item.icon ?? DefaultActionMenuIcon;
              const TrailingIcon = item.trailingIcon;
              return (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={item.color === "danger" ? "ui-action-menu-item-danger" : ""}
                  disabled={item.disabled}
                  key={item.id}
                  onClick={() => {
                    dropdown.close(true);
                    item.onSelect?.();
                  }}
                >
                  <Icon />
                  <span>{item.label}</span>
                  {TrailingIcon && (
                    <TrailingIcon className="ui-action-menu-trailing-icon" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
