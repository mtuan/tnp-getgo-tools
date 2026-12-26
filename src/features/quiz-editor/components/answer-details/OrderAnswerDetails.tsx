import { useState } from "react"
import { Input } from "../../../../shared/ui/Input"
import en from "../../../../shared/localization/en.json"
import vi from "../../../../shared/localization/vi.json"
import { answerFromDraft, inputAnswerDraft, orderProblem, withAnswerMode, type OrderItemDraft } from "../../domain/input-answer-draft"
import { OrderItemsTable } from "../OrderItemsTable"
import type { AnswerDetailsProps, EditableAnswer } from "./types"

/** Items picked in order. The answer is stored once the items are complete. */
export function OrderAnswerDetails({ answer, onChange, locale = "en", supportedLanguages = ["en"] }: AnswerDetailsProps) {
  const copy = (locale === "vi" ? vi : en).inputAnswerEditor
  const [draft, setDraft] = useState(() => withAnswerMode(inputAnswerDraft({ answer }), "order"))
  const problem = orderProblem(draft.items)
  const update = (items: OrderItemDraft[]) => {
    const next = { ...draft, items }
    setDraft(next)
    if (!orderProblem(items)) onChange(answerFromDraft(next, answer) as EditableAnswer)
  }
  return <div className="order-answer-details">
    <small>{copy.itemsHint}</small>
    <OrderItemsTable items={draft.items} languages={supportedLanguages} locale={locale} onChange={update}
      markdown={(value, label, change) => <Input value={value} aria-label={label} onChange={event => change(event.target.value)} />} />
    {problem && <p className="v2-inline-error" role="alert">{copy.problems[problem]} {copy.itemsIncomplete}</p>}
  </div>
}
