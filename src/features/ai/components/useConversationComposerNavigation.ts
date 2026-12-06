import { useEffect, useRef, useState } from "react";

export function useConversationComposerNavigation({ value, history, commandCount, onValueChange }: {
  value: string;
  history: readonly string[];
  commandCount: number;
  onValueChange(value: string): void;
}) {
  const [selectedCommandIndex, setSelectedCommandIndex] = useState(0);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const historyDraft = useRef("");

  useEffect(() => { setSelectedCommandIndex(0); }, [value, commandCount]);

  const selectAdjacentCommand = (direction: -1 | 1) => {
    if (!commandCount) return false;
    setSelectedCommandIndex(current => (current + direction + commandCount) % commandCount);
    return true;
  };

  const navigateHistory = (direction: -1 | 1, input: HTMLTextAreaElement) => {
    if (input.selectionStart !== input.selectionEnd) return false;
    if (direction < 0 && input.selectionStart !== 0) return false;
    if (direction > 0 && input.selectionEnd !== input.value.length) return false;
    if (direction < 0) {
      const current = historyIndex ?? history.length;
      if (current <= 0) return false;
      if (historyIndex === null) historyDraft.current = value;
      const next = current - 1;
      setHistoryIndex(next);
      onValueChange(history[next]);
      window.requestAnimationFrame(() => input.setSelectionRange(0, 0));
      return true;
    }
    if (historyIndex === null) return false;
    const next = historyIndex + 1;
    const nextValue = next < history.length ? history[next] : historyDraft.current;
    setHistoryIndex(next < history.length ? next : null);
    onValueChange(nextValue);
    window.requestAnimationFrame(() => input.setSelectionRange(nextValue.length, nextValue.length));
    return true;
  };

  return {
    selectedCommandIndex,
    selectAdjacentCommand,
    navigateHistory,
    resetHistory: () => setHistoryIndex(null),
  };
}
