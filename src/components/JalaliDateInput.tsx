"use client";

import DatePicker, { DateObject } from "react-multi-date-picker";
import persian from "react-date-object/calendars/persian";
import persian_fa from "react-date-object/locales/persian_fa";
import gregorian from "react-date-object/calendars/gregorian";
import gregorian_en from "react-date-object/locales/gregorian_en";
import { CalendarDays, X } from "lucide-react";
import { addDaysISO } from "@/lib/dates";

const shortcuts = [{ label: "امروز", days: 0 }, { label: "فردا", days: 1 }, { label: "۲ روز بعد", days: 2 }, { label: "هفته بعد", days: 7 }];

/** Shamsi date picker; value/onChange use Gregorian "YYYY-MM-DD" like the database. */
export function JalaliDateInput({ value, onChange, withShortcuts = false }: { value: string; onChange: (value: string) => void; withShortcuts?: boolean }) {
  const current = value ? new DateObject({ date: value, format: "YYYY-MM-DD", calendar: gregorian, locale: gregorian_en }).convert(persian, persian_fa) : null;
  return <div className="date-input">
    <div className="date-input-box">
      <DatePicker
        value={current}
        onChange={(date: DateObject | null) => onChange(date?.isValid ? new DateObject(date).convert(gregorian, gregorian_en).format("YYYY-MM-DD") : "")}
        calendar={persian} locale={persian_fa} format="dddd D MMMM YYYY"
        calendarPosition="bottom-right" placeholder="انتخاب تاریخ"
        inputClass="date-input-field" containerClassName="date-input-container" className="crm-calendar"
        editable={false}
        mapDays={({ date }) => (date.weekDay.index === 6 ? { className: "rmdp-friday" } : {})}
      />
      {value
        ? <button type="button" className="date-clear" aria-label="پاک کردن تاریخ" data-tip="پاک کردن تاریخ" onClick={() => onChange("")}><X size={14} /></button>
        : <CalendarDays size={15} className="date-trailing-icon" aria-hidden="true" />}
    </div>
    {withShortcuts && <div className="date-shortcuts">{shortcuts.map(s => {
      const iso = addDaysISO(s.days);
      return <button type="button" key={s.label} className={value === iso ? "active" : ""} onClick={() => onChange(iso)}>{s.label}</button>;
    })}</div>}
  </div>;
}
