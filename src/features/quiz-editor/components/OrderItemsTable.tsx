import type { ReactNode } from "react";
import { EditTable } from "../../../shared/ui/EditTable";
import { emptyOrderItem, type OrderItemDraft } from "../domain/input-answer-draft";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

/** The items an answer is picked from. The ticked rows are right; when the order counts, from top to bottom. */
export function OrderItemsTable({ items, ordered, languages, locale, markdown, onChange }: {
  items: OrderItemDraft[];
  ordered: boolean;
  languages: Array<"en" | "vi">;
  locale: "en" | "vi";
  /** A Markdown field for one text of an item. */
  markdown(value: string, label: string, onChange: (value: string) => void): ReactNode;
  onChange(items: OrderItemDraft[]): void;
}) {
  const copy = (locale === "vi" ? vi : en).inputAnswerEditor;
  return <EditTable<OrderItemDraft>
    ariaLabel={copy.items}
    rows={items}
    columns={[
      { key: "used", dataKey: "used", title: ordered ? copy.itemPosition : copy.right, width: 84, field: { name: "used", type: "checkbox" },
        renderEdit: ({ row, rowIndex, onChange: change }) => <span className="order-item-used">
          <input type="checkbox" checked={row.used} aria-label={copy.useItem.replace("{number}", String(rowIndex + 1))}
            onChange={event => change("used", event.target.checked)} />
          {ordered && row.used && <b>{items.slice(0, rowIndex + 1).filter(item => item.used).length}</b>}
        </span> },
      ...languages.map(language => {
        const key = language === "en" ? "textEn" as const : "textVn" as const;
        const label = languages.length > 1 ? `${copy.item} (${language === "en" ? copy.english : copy.vietnamese})` : copy.item;
        return { key, dataKey: key, title: label, field: { name: key, type: "text" as const },
          renderEdit: ({ row, onChange: change }: { row: OrderItemDraft; onChange(field: keyof OrderItemDraft, value: unknown): void }) =>
            markdown(row[key], label, value => change(key, value)) };
      }),
    ]}
    reorderable
    onRowsReorder={onChange}
    // An item with another text is another item, so it gets its own value again.
    onRowChange={(index, field, value) => onChange(items.map((item, position) => position !== index ? item
      : field === "used" ? { ...item, used: value === true } : { ...item, [field]: String(value), value: undefined }))}
    onRowAdd={() => onChange([...items, emptyOrderItem()])}
    addLabel={copy.addItem}
    {...(items.length > 2 ? { onRowDelete: (index: number) => onChange(items.filter((_, position) => position !== index)) } : {})}
  />;
}
