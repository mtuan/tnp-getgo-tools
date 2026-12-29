import { Clock } from "lucide-react";
import { normalizedTimeAnswer, timeAnswerText, type QuizTimeFormat } from "@tnp/getgo-logics/domain";
import { Input } from "../../../shared/ui/Input";

/** A time as a phone shows it: one box that opens the device's own picker. It follows DeviceTimePicker in tnp-getgo-web. */
export function PhoneTimeAnswer({ value, timeFormat, placeholder, disabled, onChange }: {
  value: string;
  timeFormat?: QuizTimeFormat;
  placeholder: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  return <div className={`phone-time-answer${value ? " has-value" : ""}`}>
    <div aria-hidden="true"><span>{value ? timeAnswerText(value, timeFormat) : placeholder}</span><Clock size={20} /></div>
    {/* Invisible, on top of the box; a click anywhere on it opens the picker, as a tap does. */}
    <Input type="time" value={value} disabled={disabled} aria-label={placeholder}
      onClick={event => event.currentTarget.showPicker()}
      onChange={event => onChange(event.target.value && normalizedTimeAnswer(event.target.value.slice(0, 5)))} />
  </div>;
}
