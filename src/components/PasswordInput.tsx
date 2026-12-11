"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

type Props = {
  name: string;
  label: string;
  autoComplete?: string;
  autoFocus?: boolean;
  required?: boolean;
  minLength?: number;
  placeholder?: string;
};

/** Brand auth password input with show/hide eye toggle (matches rava-visual-identity §12.15 & §12.29). */
export function PasswordInput({
  name,
  label,
  autoComplete = "current-password",
  autoFocus,
  required = true,
  minLength,
  placeholder,
}: Props) {
  const [shown, setShown] = useState(false);

  return (
    <label className="field auth-field">
      <span>{label}</span>
      <div className="auth-password-wrap">
        <input
          type={shown ? "text" : "password"}
          name={name}
          required={required}
          minLength={minLength}
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          dir="ltr"
          placeholder={placeholder}
          className={shown ? "auth-input" : "auth-input auth-input-masked"}
        />
        <button
          type="button"
          className="auth-eye"
          aria-label={shown ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
          aria-pressed={shown}
          data-tip={shown ? "پنهان کردن" : "نمایش"}
          onClick={() => setShown(prev => !prev)}
        >
          {shown ? <EyeOff size={18} strokeWidth={1.8} /> : <Eye size={18} strokeWidth={1.8} />}
        </button>
      </div>
    </label>
  );
}
