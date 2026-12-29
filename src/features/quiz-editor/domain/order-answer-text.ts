import { isItemAnswer, isPickAnswer, type IQuizInputOption } from "@tnp/getgo-logics/domain";

type Answer = Record<string, unknown>;

const same = (left: string, right: string) => {
  const plain = (text: string) => text.replace(/[\s${}]/g, "").toLocaleLowerCase();
  return plain(left) === plain(right);
};

/**
 * The items an answer is picked from as AI gets them, by key: "#1", "#2". They are sorted by text, because the stored
 * items start with the right ones.
 */
export function orderItemKeys(answer: Answer): Record<string, IQuizInputOption> {
  const text = (option: IQuizInputOption) => option.text_en || option.text_vn || option.value;
  const items = [...answer.options as IQuizInputOption[]].sort((left, right) => text(left) < text(right) ? -1 : text(left) > text(right) ? 1 : 0);
  return Object.fromEntries(items.map((option, index) => [`#${index + 1}`, option]));
}

/** Values picked in any order, each once and in the order of the items, so two picks can be compared. */
export const pickedInOrder = (answer: Answer, values: string[]): string[] =>
  (answer.options as IQuizInputOption[]).map(option => option.value).filter(value => values.includes(value));

/**
 * The stored values of the items written by AI, as item keys, values or texts: "#2, #1", "5^273, 3^455". Undefined when
 * the answer has no items, or a part of the text is not one of them. Items to pick in any order come in their own order.
 */
export function orderValuesFromText(answer: Answer, written: string): string[] | undefined {
  if (!isItemAnswer(answer)) return undefined;
  const items = Object.entries(orderItemKeys(answer));
  const values = written.split(/[,;→]/).map(part => part.trim()).filter(Boolean).map(part =>
    (items.find(([key]) => key === part) ?? items.find(([, option]) =>
      [option.value, option.text_en, option.text_vn].some(text => text && same(text, part))))?.[1].value);
  if (!values.length || !values.every(value => value !== undefined)) return undefined;
  return isPickAnswer(answer) ? pickedInOrder(answer, values) : values;
}
