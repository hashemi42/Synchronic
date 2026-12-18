"use client";

import { useId } from "react";

type Props<T extends string> = {
  legend: string;
  /** "tabs" underlines the choice, as the steps of the time dock; "pill" is a boxed group. */
  variant?: "pill" | "tabs";
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
};

const LOOK = {
  pill: {
    group: "flex rounded-[2px] border border-edge p-0.5",
    option:
      "h-8 rounded-[1px] px-3 text-[0.8125rem] font-medium text-ink-2 hover:bg-paper-3 has-checked:bg-ink has-checked:text-paper-2 has-disabled:hover:bg-transparent",
  },
  tabs: {
    group: "flex gap-x-4 sm:gap-x-[1.125rem]",
    option:
      "h-7 px-px text-[0.8125rem] text-ink-3 hover:text-ink has-checked:font-semibold has-checked:text-ink has-checked:shadow-[inset_0_-1.5px_0_var(--color-ink)]",
  },
} as const;

/**
 * A radio group drawn as a segmented control or a row of tabs. Selection is solid ink or an
 * underline with weight, never colour alone (A-3).
 */
export function Segmented<T extends string>({ legend, value, options, onChange, variant = "pill" }: Props<T>) {
  const name = useId();
  const look = LOOK[variant];
  return (
    <fieldset className={look.group}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={`flex cursor-pointer items-center has-disabled:cursor-not-allowed has-disabled:text-edge has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink ${look.option}`}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            disabled={option.disabled}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
