import { isOrderAnswer, type IQuizInputOption } from "@tnp/getgo-logics/domain";

type Answer = Record<string, unknown>;

const same = (left: string, right: string) => {
  const plain = (text: string) => text.replace(/[\s${}]/g, "").toLocaleLowerCase();
  return plain(left) === plain(right);
};

/**
 * The items of a pick-in-order answer as AI gets them, by key: "#1", "#2". They are sorted by text, because the stored
 * items start with the right ones.
 */
export function orderItemKeys(answer: Answer): Record<string, IQuizInputOption> {
  const text = (option: IQuizInputOption) => option.text_en || option.text_vn || option.value;
  const items = [...answer.options as IQuizInputOption[]].sort((left, right) => text(left) < text(right) ? -1 : text(left) > text(right) ? 1 : 0);
  return Object.fromEntries(items.map((option, index) => [`#${index + 1}`, option]));
}

/**
 * The stored values of an order written by AI, as item keys, values or texts: "#2, #1", "5^273, 3^455". Undefined when
 * the answer is not a pick-in-order one, or a part of the text is not one of its items.
 */
export function orderValuesFromText(answer: Answer, written: string): string[] | undefined {
  if (!isOrderAnswer(answer)) return undefined;
  const items = Object.entries(orderItemKeys(answer));
  const values = written.split(/[,;→]/).map(part => part.trim()).filter(Boolean).map(part =>
    (items.find(([key]) => key === part) ?? items.find(([, option]) =>
      [option.value, option.text_en, option.text_vn].some(text => text && same(text, part))))?.[1].value);
  return values.length && values.every(value => value !== undefined) ? values : undefined;
}
