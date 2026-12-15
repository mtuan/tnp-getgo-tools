# Modal, Drawer, Dropdown, and Overlay Guidelines

- Use shared compound modal/overlay primitives; do not create isolated page-specific overlay systems.
- Use a responsive editor placement, centered placement for focused tasks/decisions, and fullscreen only for immersive editors.
- Choose the smallest size that fits without cramped wrapping.
- Provide obvious localized close/cancel paths; preserve Escape, backdrop close, and focus restoration unless intentionally blocked.
- Trap focus inside modals and return it to the initiating control after close.
- Keep headers and footers usable while content scrolls.
- For CRUD editors, keep Delete alone on the left and Cancel plus Save/Create on the right. During save or confirmed delete, show the shared loading state and prevent backdrop, Escape, or repeated actions from interrupting the operation.
- Close a CRUD modal/drawer only after persistence succeeds and its caller has reconciled the returned canonical data in place. On failure, keep it open and preserve the form state.
- Render overlays and dropdown menus through a document-level portal so transformed ancestors and scroll containers cannot clip them or alter layout.
- Position portaled menus from their trigger and update placement on scroll/resize. Opening a menu must not change form height or scroll range.
- Place every floating element (popover, dropdown menu, picker, tooltip) before its first paint: measure and set its position in `useLayoutEffect`, never `useEffect`, or render it hidden until it is placed. Otherwise it shows for one frame at its default spot (usually the top-left corner) and visibly jumps. Prefer the shared `Popover` and `useSelectDropdown`, which already do this; a new floating component that positions itself must follow the same rule.
- A floating element that opens another portaled menu (for example a dropdown inside a popover) must treat clicks in that menu as inside, so the outer one does not close, and must stack the inner menu above itself.
- Avoid arbitrary z-index escalation and nested dialogs. Verify focus order, Escape behavior, overlay interaction, and stacking.
- Respect reduced motion and verify long translations, window resizing, and small displays.

## Modal copy

- Title: a short verb phrase naming the action, usually the same words as the button that opened it.
- Description: optional, one sentence of at most about 20 words. Say only what the person needs to decide or what happens that isn't obvious (for example "Fixes are saved and the question goes back to unreviewed"). Leave it out when the title and fields already say it.
- Never restate the title, list each field, explain how the job works internally, or describe edge cases in the description. Put a rule that matters for one field in that field's hint, and put detailed outcomes in the job report or result toast.
- Field labels are nouns of two or three words; hints are one short line shown only when they change the choice.
- Submit labels name the action ("Start job", "Save"), never "OK" or "Submit".
