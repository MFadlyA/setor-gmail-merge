"use client";

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CustomSelectOption {
  value: string;
  label: string;
}

export interface CustomSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomSelectOption[];
  icon?: React.ReactNode;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  disabled?: boolean;
  align?: "left" | "right";
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
}

export function CustomSelect({
  value,
  onChange,
  options,
  icon,
  placeholder = "Pilih...",
  ariaLabel,
  id,
  disabled = false,
  align = "left",
  className,
  triggerClassName,
  menuClassName,
}: CustomSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState<number>(() =>
    Math.max(0, options.findIndex((o) => o.value === value))
  );
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);

  const selectedOption = options.find((o) => o.value === value);

  React.useEffect(() => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx >= 0) setActiveIndex(idx);
  }, [value, options]);

  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || options.length === 0) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((prev) => (prev + delta + options.length) % options.length);
    } else if (event.key === "Enter" || event.key === " ") {
      if (open) {
        event.preventDefault();
        const opt = options[activeIndex];
        if (opt) handleSelect(opt.value);
      }
    } else if (event.key === "Home" && open) {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End" && open) {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    }
  };

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          "inline-flex w-full items-center justify-between gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/95 px-3.5 py-2 text-xs font-medium text-zinc-200 shadow-sm transition-all hover:border-zinc-700 hover:bg-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer",
          triggerClassName
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          {icon && <span className="shrink-0">{icon}</span>}
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-zinc-400 transition-transform duration-200 mr-0.5",
            open && "rotate-180 text-zinc-200"
          )}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel || placeholder}
          className={cn(
            "absolute top-full mt-1.5 min-w-full w-max max-w-[min(22rem,calc(100vw-2rem))] max-h-64 overflow-y-auto rounded-2xl border border-white/15 bg-[#12141e]/98 p-1.5 shadow-2xl backdrop-blur-xl z-50",
            align === "right" ? "right-0" : "left-0",
            menuClassName
          )}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isFocused = idx === activeIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelect(opt.value)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                  isSelected
                    ? "bg-sky-500/18 text-sky-200 font-semibold"
                    : isFocused
                      ? "bg-white/8 text-white"
                      : "text-zinc-300 hover:bg-white/6 hover:text-white"
                )}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && (
                  <Check className="size-3.5 shrink-0 text-sky-400" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
