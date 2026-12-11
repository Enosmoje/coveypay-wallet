"use client";

import { forwardRef } from "react";

/**
 * 4 to 6 digit PIN field. Normal PIN and Safety PIN go in the same box and
 * behave identically, so nobody watching can tell which was typed.
 */
export const PinInput = forwardRef<
  HTMLInputElement,
  { value: string; onChange: (v: string) => void; label?: string; id?: string; autoFocus?: boolean; onEnter?: () => void }
>(function PinInput({ value, onChange, label = "PIN", id = "pin", autoFocus, onEnter }, ref) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        pattern="[0-9]*"
        maxLength={6}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && value.length >= 4) onEnter?.();
        }}
        className="h-14 w-full rounded-xl border border-slate-300 bg-white text-center font-mono text-2xl tracking-[0.5em] text-slate-900 focus:border-lagoon-600 focus:outline-none focus:ring-2 focus:ring-lagoon-500/30"
      />
    </div>
  );
});
