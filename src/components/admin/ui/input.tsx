"use client";

import React from "react";
import { CustomSelect } from "@/components/ui/custom-select";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
}

export function Input({
  label,
  error,
  helperText,
  leftIcon,
  className = "",
  id,
  ...props
}: InputProps) {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-zinc-300"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leftIcon && (
          <div className="absolute left-3 text-zinc-400 pointer-events-none flex items-center justify-center">
            {leftIcon}
          </div>
        )}
        <input
          id={inputId}
          className={`w-full bg-zinc-950/70 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            leftIcon ? "pl-9" : ""
          } ${error ? "border-rose-500 focus:ring-rose-500/50" : ""} ${className}`}
          {...props}
        />
      </div>
      {error ? (
        <p className="text-xs text-rose-400">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-zinc-500">{helperText}</p>
      ) : null}
    </div>
  );
}

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export function Textarea({
  label,
  error,
  helperText,
  className = "",
  id,
  ...props
}: TextareaProps) {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-zinc-300"
        >
          {label}
        </label>
      )}
      <textarea
        id={inputId}
        className={`w-full bg-zinc-950/70 border border-zinc-800 rounded-lg px-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all resize-y min-h-[90px] ${
          error ? "border-rose-500 focus:ring-rose-500/50" : ""
        } ${className}`}
        {...props}
      />
      {error ? (
        <p className="text-xs text-rose-400">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-zinc-500">{helperText}</p>
      ) : null}
    </div>
  );
}

export interface SelectProps {
  label?: string;
  error?: string;
  options: { label: string; value: string | number }[];
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (event: { target: { value: string } }) => void;
  onValueChange?: (value: string) => void;
  className?: string;
  id?: string;
  disabled?: boolean;
}

export function Select({
  label,
  error,
  options,
  value,
  defaultValue,
  onChange,
  onValueChange,
  className = "",
  id,
  disabled,
}: SelectProps) {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);
  const normalizedOptions = options.map((o) => ({
    value: String(o.value),
    label: o.label,
  }));
  const currentValue = String(
    value ?? defaultValue ?? normalizedOptions[0]?.value ?? ""
  );

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-zinc-300"
        >
          {label}
        </label>
      )}
      <CustomSelect
        id={inputId}
        value={currentValue}
        disabled={disabled}
        ariaLabel={label}
        onChange={(next) => {
          onValueChange?.(next);
          onChange?.({ target: { value: next } });
        }}
        options={normalizedOptions}
        className="w-full"
        triggerClassName={`bg-zinc-950/70 border-zinc-800 rounded-lg py-2 text-sm text-zinc-100 ${
          error ? "border-rose-500" : ""
        } ${className}`}
      />
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
