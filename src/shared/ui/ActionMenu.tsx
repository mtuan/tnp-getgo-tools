import { ChevronDown, MoreHorizontal, type LucideIcon } from "lucide-react";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from "react";
import { Button, type ButtonColor, type ButtonVariant } from "./Button";
import { ActionMenuContext } from "./ActionMenuAction";
import { TableActionButton } from "./TableActionButton";
import { useSelectDropdown } from "./Select";

export interface ActionMenuItem {
  id: string;
  label?: string;
  /** Secondary text shown under the label, such as a status. */
  description?: string;
  /** A Lucide icon, or another icon component such as a brand logo. */
  icon?: LucideIcon | ComponentType<{ className?: string }>;
  trailingIcon?: LucideIcon;
  type?: "item" | "label" | "separator";
  disabled?: boolean;
  color?: "normal" | "danger";
  onSelect?(): void;
}

/** Props for a caller-drawn trigger (`renderTrigger`), such as a collapsed sidebar entry. */
export interface ActionMenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  tabIndex?: number;
  "aria-label": string;
  "aria-haspopup": "menu";
  "aria-controls": string;
  "aria-expanded": boolean;
  onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void;
  onClick(event: MouseEvent<HTMLButtonElement>): void;
}

// Every item should carry a meaningful icon. An item without one keeps an empty, same-size slot so rows
// stay aligned; no placeholder glyph is drawn.
const EmptyActionMenuIcon = () => <span className="ui-action-menu-icon-slot" aria-hidden="true" />;

export function ActionMenu({
  label = "Actions",
  items = [],
  children,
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
  placement = "below",
  openOnHover = false,
  focusFirstOnClick = true,
  renderTrigger,
  onOpen,
}: {
  label?: string;
  items?: ActionMenuItem[];
  /** ActionMenuAction components, listed after `items`: actions that own their state or dialog. */
  children?: ReactNode;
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
  /** "right" opens the menu beside the trigger (a flyout), top-aligned and kept inside the viewport. */
  placement?: "below" | "right";
  /** Also opens on pointer hover, and closes shortly after the pointer leaves both trigger and menu. */
  openOnHover?: boolean;
  /** A click on the trigger also focuses (highlights) the first item; false where that reads as already chosen. */
  focusFirstOnClick?: boolean;
  /** Draws a custom trigger instead of the shared Button; spread the props onto a <button>. */
  renderTrigger?(props: ActionMenuTriggerProps): ReactNode;
  onOpen?(): void;
}) {
  const dropdown = useSelectDropdown();
  const menuId = useId();
  const [menuElement, setMenuElement] = useState<HTMLDivElement | null>(null);
  const { menuRef, setOpen, triggerRef } = dropdown;
  const attachMenu = useCallback((element: HTMLDivElement | null) => {
    menuRef.current = element;
    setMenuElement(element);
  }, [menuRef]);
  const childMenu = useMemo(() => ({
    element: menuElement,
    close: () => {
      setOpen(false);
      triggerRef.current?.focus();
    },
    triggerRef,
  }), [menuElement, setOpen, triggerRef]);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [sideTop, setSideTop] = useState<number | null>(null);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  // Placed before paint, like the shared dropdown, so the flyout never shows at a default spot first.
  useLayoutEffect(() => {
    if (!dropdown.open || placement !== "right") return setSideTop(null);
    const height = dropdown.menuRef.current?.offsetHeight ?? 0;
    const triggerTop = dropdown.ref.current?.getBoundingClientRect().top ?? dropdown.position.top;
    setSideTop(Math.max(8, Math.min(triggerTop, window.innerHeight - height - 8)));
  }, [dropdown.open, dropdown.position, dropdown.menuRef, dropdown.ref, placement]);
  const hoverProps = openOnHover ? {
    onMouseEnter: () => {
      window.clearTimeout(hoverTimer.current);
      if (!dropdown.open) onOpen?.();
      dropdown.setOpen(true);
    },
    onMouseLeave: () => {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = window.setTimeout(() => dropdown.setOpen(false), 160);
    },
  } : {};
  const triggerProps = {
    ref: dropdown.triggerRef,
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
      if (!dropdown.open) onOpen?.();
      dropdown.setOpen((open) => {
        if (!open && focusFirstOnClick) dropdown.focusItem("first");
        return !open;
      });
    },
  };
  return (
    <div className="ui-action-menu-trigger" ref={dropdown.ref} {...hoverProps}>
      {renderTrigger ? renderTrigger({
        ref: dropdown.triggerRef,
        tabIndex: triggerTabIndex,
        "aria-label": label,
        "aria-haspopup": "menu",
        "aria-controls": menuId,
        "aria-expanded": dropdown.open,
        onKeyDown: event => {
          if (event.key === "ArrowRight" && placement === "right") {
            event.preventDefault();
            dropdown.setOpen(true);
            dropdown.focusItem("first");
            return;
          }
          dropdown.onTriggerKeyDown(event);
        },
        onClick: event => {
          // A hover-opened menu stays open on click (moving focus into it) instead of toggling shut.
          if (openOnHover && dropdown.open) {
            event.stopPropagation();
            dropdown.focusItem("first");
            return;
          }
          triggerProps.onClick(event);
        },
      }) : iconButton ? (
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
      {children && <ActionMenuContext.Provider value={childMenu}>{children}</ActionMenuContext.Provider>}
      {dropdown.open &&
        createPortal(
          <div
            id={menuId}
            ref={attachMenu}
            className={`ui-action-menu ${placement === "right" ? "ui-action-menu-side" : ""} ${menuClassName}`.trim()}
            role="menu"
            aria-label={label}
            onKeyDown={event => {
              if (placement === "right" && event.key === "ArrowLeft") {
                event.preventDefault();
                dropdown.close(true);
                return;
              }
              dropdown.onMenuKeyDown(event);
            }}
            {...hoverProps}
            style={placement === "right" ? {
              left: dropdown.position.left + dropdown.position.width + 8,
              top: sideTop ?? dropdown.position.top,
              visibility: sideTop === null ? "hidden" : undefined,
            } : {
              // The viewport without its scrollbar, so the menu's right edge meets the trigger's.
              right: Math.max(
                8,
                document.documentElement.clientWidth -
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
              const Icon = item.icon ?? EmptyActionMenuIcon;
              const TrailingIcon = item.trailingIcon;
              return (
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={item.color === "danger" ? "ui-action-menu-item-danger" : ""}
                  disabled={item.disabled}
                  key={item.id}
                  onClick={event => {
                    // The menu is portaled, but React still bubbles its clicks to the trigger's ancestors: a
                    // clickable table row must not also open when one of its menu items is chosen.
                    event.stopPropagation();
                    dropdown.close(true);
                    item.onSelect?.();
                  }}
                >
                  <Icon />
                  {item.description ? <span className="ui-action-menu-item-text"><span>{item.label}</span><small>{item.description}</small></span> : <span>{item.label}</span>}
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
