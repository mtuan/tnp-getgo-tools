import type { ReactNode } from "react";

export function ConversationTurn({ request, children }: {
  request: ReactNode;
  children: ReactNode;
}) {
  return <section className="question-ai-turn">
    <div className="question-ai-user">{request}</div>
    <div className="question-ai-assistant">{children}</div>
  </section>;
}
