import { useEffect, useRef } from "react"
import { isGenerateShortcut } from "./generate-shortcut"

/**
 * Cmd+G / Ctrl+G clicks the button that makes another version of a dynamic question. Put the returned ref on that button.
 * Nothing happens when the button could not be clicked: not shown, disabled, busy, or behind a dialog.
 */
export function useGenerateShortcut() {
  const buttonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (!isGenerateShortcut(event) || event.defaultPrevented || event.repeat || event.isComposing) return
      // The code editor uses the same keys for "find next".
      if (event.target instanceof Element && event.target.closest(".monaco-editor")) return
      const button = buttonRef.current
      if (!button || button.disabled || button.closest("[inert]") || button.getClientRects().length === 0) return
      const topDialog = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).at(-1)
      if (topDialog && !topDialog.contains(button)) return
      event.preventDefault()
      button.click()
    }
    window.addEventListener("keydown", keyDown)
    return () => window.removeEventListener("keydown", keyDown)
  }, [])
  return buttonRef
}
