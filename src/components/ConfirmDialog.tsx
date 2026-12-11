"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, Trash2, TriangleAlert, X } from "lucide-react";

export type ConfirmTone = "danger" | "warning" | "primary";

export type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
};

const TONE_ICON = {
  danger: Trash2,
  warning: TriangleAlert,
  primary: CheckCircle2,
} as const;

/** Accessible, theme-aware RTL confirmation dialog that replaces native window.confirm(). */
export function ConfirmDialog({
  options,
  onResolve,
}: {
  options: ConfirmOptions | null;
  onResolve: (accepted: boolean) => void;
}) {
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!options) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTarget = (options.tone ?? "danger") === "primary" ? confirmRef.current : cancelRef.current;
    focusTarget?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onResolve(false);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      openerRef.current?.focus();
    };
  }, [options, onResolve]);

  if (!options) return null;
  const tone = options.tone ?? "danger";
  const Icon = TONE_ICON[tone];
  const confirmClass = tone === "danger" ? "button-danger" : "button-primary";

  return (
    <div className="modal-backdrop confirm-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onResolve(false); }}>
      <div
        className="modal-card confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={options.description ? descId : undefined}
      >
        <div className="confirm-body">
          <div className={`confirm-icon confirm-icon-${tone}`} aria-hidden="true">
            <Icon size={21} strokeWidth={2} />
          </div>
          <div className="confirm-copy">
            <h2 id={titleId}>{options.title}</h2>
            {options.description && <p id={descId}>{options.description}</p>}
          </div>
          <button type="button" className="icon-button tiny confirm-close" aria-label="بستن" onClick={() => onResolve(false)}>
            <X size={17} />
          </button>
        </div>
        <div className="confirm-actions">
          <button ref={cancelRef} type="button" className="button-secondary" onClick={() => onResolve(false)}>
            {options.cancelLabel ?? "انصراف"}
          </button>
          <button ref={confirmRef} type="button" className={confirmClass} onClick={() => onResolve(true)}>
            {options.confirmLabel ?? (tone === "danger" ? "حذف" : "تأیید")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Promise-based confirmation hook returning `{ ask, dialog }`. */
export function useConfirm() {
  const [state, setState] = useState<{ options: ConfirmOptions; resolve: (value: boolean) => void } | null>(null);

  const ask = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>(resolve => {
      setState({ options, resolve });
    });
  }, []);

  const handleResolve = useCallback((accepted: boolean) => {
    setState(current => {
      current?.resolve(accepted);
      return null;
    });
  }, []);

  const dialog = <ConfirmDialog options={state?.options ?? null} onResolve={handleResolve} />;
  return { ask, dialog };
}
