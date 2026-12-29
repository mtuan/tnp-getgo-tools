import { useContext, useRef, useState } from "react";
import { TIME_MINUTES, normalizedTimeAnswer, timeAnswerFromParts, timeAnswerParts, timeHours, tidyTimePart, typedTimePart, type QuizTimeFormat, type TimeAnswerParts } from "@tnp/getgo-logics/domain";
import { InputSelect } from "../../../shared/ui/InputSelect";
import { SegmentedControl } from "../../../shared/ui/SegmentedControl";
import { PhoneTimeAnswer } from "./PhoneTimeAnswer";
import { QuestionTestPhoneContext } from "./question-test-size";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const PERIODS = ["AM", "PM"].map(value => ({ value, label: value }));
const options = (values: readonly string[]) => values.map(value => ({ value, label: value }));

/**
 * A time: hour and minute to type or choose from a list and, for a 12-hour time, AM or PM. It follows the GetGo app's
 * TimeAnswerInput: at phone size, one box that opens the device's picker.
 */
export function TimeAnswer({ value, timeFormat, locale = "en", copy = (locale === "vi" ? vi : en).questionTest, disabled = false, autoFocus = false, onChange }: {
  /** 24-hour, "20:05", or empty. */
  value: string;
  timeFormat?: QuizTimeFormat;
  locale?: "en" | "vi";
  copy?: Pick<typeof en.questionTest, "timeHour" | "timeMinute" | "timePeriod" | "timeList" | "timePlaceholder">;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Gets an empty text until every part is picked. */
  onChange(value: string): void;
}) {
  const phone = useContext(QuestionTestPhoneContext);
  const [picked, setPicked] = useState(() => ({ parts: timeAnswerParts(value, timeFormat), value, timeFormat }));
  // The parts stay while the time is incomplete; a value or style set from outside replaces them.
  const outside = picked.timeFormat !== timeFormat || normalizedTimeAnswer(picked.value) !== normalizedTimeAnswer(value);
  const parts = outside ? timeAnswerParts(value, timeFormat) : picked.parts;
  if (outside) setPicked({ parts, value, timeFormat });
  const update = (change: Partial<TimeAnswerParts>) => {
    const next = { ...parts, ...change };
    const answer = timeAnswerFromParts(next, timeFormat);
    setPicked({ parts: next, value: answer, timeFormat });
    if (answer !== value) onChange(answer);
  };
  const boxes = { hour: useRef<HTMLInputElement>(null), minute: useRef<HTMLInputElement>(null) };
  const box = (part: "hour" | "minute", label: string, values: readonly string[]) => <div className="time-answer-part">
    <span aria-hidden="true">{label}</span>
    <InputSelect ref={boxes[part]} value={parts[part]} selected={tidyTimePart(parts[part], part, timeFormat)} options={options(values)}
      listLabel={`${copy.timeList}: ${label}`} disabled={disabled} autoFocus={autoFocus && part === "hour"} inputMode="numeric" autoComplete="off"
      placeholder="--" aria-label={label} onFocus={event => event.target.select()}
      onValueChange={(next, chosen) => {
        const typed = typedTimePart(next, part, timeFormat);
        if (!typed) return;
        update({ [part]: typed.value });
        if (part === "hour" && (chosen ? !parts.minute : typed.complete && typed.value.length > parts.hour.length)) boxes.minute.current?.focus();
      }}
      onKeyDown={event => {
        if (part === "hour" && event.key === ":" && parts.hour) { event.preventDefault(); boxes.minute.current?.focus(); }
        if (part === "minute" && event.key === "Backspace" && !parts.minute) { event.preventDefault(); boxes.hour.current?.focus(); }
      }}
      onBlur={event => {
        const tidy = tidyTimePart(event.target.value, part, timeFormat);
        if (tidy !== parts[part]) update({ [part]: tidy });
      }} />
  </div>;
  if (phone) return <PhoneTimeAnswer value={value} timeFormat={timeFormat} placeholder={copy.timePlaceholder} disabled={disabled} onChange={onChange} />;
  return <div className="time-answer">
    {box("hour", copy.timeHour, timeHours(timeFormat))}
    <b aria-hidden="true">:</b>
    {box("minute", copy.timeMinute, TIME_MINUTES)}
    {timeFormat === "12h" && <SegmentedControl value={parts.period} options={PERIODS} ariaLabel={copy.timePeriod} disabled={disabled}
      onValueChange={period => update({ period: period as TimeAnswerParts["period"] })} />}
  </div>;
}
