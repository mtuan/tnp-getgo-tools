import { useSyncExternalStore } from "react";

let headerTarget: HTMLElement | null = null;
const headerListeners = new Set<() => void>();
const setHeaderTarget = (target: HTMLElement | null) => {
  if (headerTarget === target) return;
  headerTarget = target;
  headerListeners.forEach(listener => listener());
};
const subscribeHeaderTarget = (listener: () => void) => {
  headerListeners.add(listener);
  return () => { headerListeners.delete(listener); };
};

/** App-header slot that a quiz tab fills with its question navigator, through a portal into `useQuizHeaderSlot()`. */
export function QuizHeaderSlot() {
  return <div className="quiz-question-navigation-actions" ref={setHeaderTarget} />;
}

export const useQuizHeaderSlot = () => useSyncExternalStore(subscribeHeaderTarget, () => headerTarget);
