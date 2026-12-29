import { useState } from "react"
import { Form } from "../../../../shared/ui/Form"
import { Input } from "../../../../shared/ui/Input"
import en from "../../../../shared/localization/en.json"
import vi from "../../../../shared/localization/vi.json"
import { answerFromDraft, inputAnswerDraft, orderProblem, withAnswerMode, type OrderItemDraft } from "../../domain/input-answer-draft"
import { OrderItemsTable } from "../OrderItemsTable"
import type { AnswerDetailsProps, EditableAnswer } from "./types"

/** Items to pick, in order or in any order. The answer is stored once the items are complete. */
export function OrderAnswerDetails({ answer, onChange, locale = "en", supportedLanguages = ["en"] }: AnswerDetailsProps) {
  const copy = (locale === "vi" ? vi : en).inputAnswerEditor
  const [draft, setDraft] = useState(() => withAnswerMode(inputAnswerDraft({ answer }), "order"))
  const problem = orderProblem(draft.items)
  const update = (items: OrderItemDraft[], orderRequired = draft.orderRequired) => {
    const next = { ...draft, items, orderRequired }
    setDraft(next)
    if (!orderProblem(items)) onChange(answerFromDraft(next, answer) as EditableAnswer)
  }
  return <div className="order-answer-details">
    <Form fields={[{ name: "orderRequired", label: copy.pickOrderRequired, type: "checkbox" }]} values={{ orderRequired: draft.orderRequired }}
      autoFocus={false} onChange={(_name, value) => update(draft.items, value === true)} />
    <small>{draft.orderRequired ? copy.itemsHint : copy.pickItemsHint}</small>
    <OrderItemsTable items={draft.items} ordered={draft.orderRequired} languages={supportedLanguages} locale={locale} onChange={items => update(items)}
      markdown={(value, label, change) => <Input value={value} aria-label={label} onChange={event => change(event.target.value)} />} />
    {problem && <p className="v2-inline-error" role="alert">{copy.problems[problem]} {copy.itemsIncomplete}</p>}
  </div>
}
