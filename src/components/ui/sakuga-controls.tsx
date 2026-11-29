"use client";

import * as React from "react";
import type {
  SakugaButtonElement,
  SakugaSliderElement,
  SakugaTabsElement,
} from "@/types/sakuga";

export interface SakugaTabOption {
  value: string;
  label: string;
}

export interface SakugaTabsProps {
  label: string;
  options: SakugaTabOption[];
  value: string;
  onValueChange: (value: string, index: number) => void;
  className?: string;
  style?: React.CSSProperties;
}

export function SakugaTabs({
  label,
  options,
  value,
  onValueChange,
  className,
  style,
}: SakugaTabsProps) {
  const elRef = React.useRef<SakugaTabsElement | null>(null);
  const onChangeRef = React.useRef(onValueChange);

  React.useEffect(() => {
    onChangeRef.current = onValueChange;
  }, [onValueChange]);

  const selectedIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value)
  );

  React.useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const handleChange = (event: Event) => {
      const detail = (
        event as CustomEvent<{ index?: number; value?: string; label?: string }>
      ).detail;
      const idx =
        typeof detail?.index === "number" ? detail.index : Number(el.selected || 0);
      const val =
        typeof detail?.value === "string"
          ? detail.value
          : options[idx]?.value ?? "";
      onChangeRef.current(val, idx);
    };

    el.addEventListener("change", handleChange);
    return () => {
      el.removeEventListener("change", handleChange);
    };
  }, [options]);

  React.useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const sync = () => {
      if (el.selected !== selectedIndex) {
        el.selected = selectedIndex;
      }
    };

    sync();
    let cancelled = false;
    if (typeof customElements !== "undefined" && !customElements.get("sakuga-tabs")) {
      customElements.whenDefined("sakuga-tabs").then(() => {
        if (!cancelled) sync();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedIndex]);

  return (
    <sakuga-tabs
      ref={elRef}
      label={label}
      selected={selectedIndex}
      className={className}
      style={style}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </sakuga-tabs>
  );
}

export interface SakugaButtonHandle {
  done: (hold?: number) => void;
}

export interface SakugaButtonProps {
  children: React.ReactNode;
  variant?: "primary" | "secondary";
  type?: "button" | "submit";
  disabled?: boolean;
  onClick?: (event: MouseEvent) => void;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
}

export const SakugaButton = React.forwardRef<SakugaButtonHandle, SakugaButtonProps>(
  function SakugaButton(
    {
      children,
      variant,
      type = "button",
      disabled = false,
      onClick,
      className,
      style,
      title,
    },
    forwardedRef
  ) {
    const elRef = React.useRef<SakugaButtonElement | null>(null);
    const onClickRef = React.useRef(onClick);

    React.useEffect(() => {
      onClickRef.current = onClick;
    }, [onClick]);

    React.useImperativeHandle(
      forwardedRef,
      () => ({
        done(hold?: number) {
          elRef.current?.done?.(hold);
        },
      }),
      []
    );

    React.useEffect(() => {
      const el = elRef.current;
      if (!el) return;

      const handleClick = (event: MouseEvent) => {
        if (el.disabled) return;
        onClickRef.current?.(event);
      };

      el.addEventListener("click", handleClick);
      return () => {
        el.removeEventListener("click", handleClick);
      };
    }, []);

    React.useEffect(() => {
      const el = elRef.current;
      if (!el) return;

      const sync = () => {
        if (Boolean(el.disabled) !== Boolean(disabled)) {
          el.disabled = Boolean(disabled);
        }
      };

      sync();
      let cancelled = false;
      if (typeof customElements !== "undefined" && !customElements.get("sakuga-button")) {
        customElements.whenDefined("sakuga-button").then(() => {
          if (!cancelled) sync();
        });
      }
      return () => {
        cancelled = true;
      };
    }, [disabled]);

    return (
      <sakuga-button
        ref={elRef}
        variant={variant}
        type={type}
        title={title}
        className={className}
        style={style}
      >
        {children}
      </sakuga-button>
    );
  }
);

export interface SakugaSliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  name?: string;
  hideValueBubble?: boolean;
  onValueInput?: (value: number) => void;
  onValueChange?: (value: number) => void;
  className?: string;
  style?: React.CSSProperties;
}

export function SakugaSlider({
  label,
  value,
  min = 0,
  max = 100,
  step = 0.1,
  unit = "",
  disabled = false,
  name,
  hideValueBubble = false,
  onValueInput,
  onValueChange,
  className,
  style,
}: SakugaSliderProps) {
  const elRef = React.useRef<SakugaSliderElement | null>(null);
  const draggingRef = React.useRef(false);
  const onInputRef = React.useRef(onValueInput);
  const onChangeRef = React.useRef(onValueChange);

  React.useEffect(() => {
    onInputRef.current = onValueInput;
    onChangeRef.current = onValueChange;
  }, [onValueInput, onValueChange]);

  React.useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const readNumericValue = () => {
      const parsed = Number(el.value);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    const handlePointerDown = () => {
      draggingRef.current = true;
    };
    const handlePointerUp = () => {
      draggingRef.current = false;
    };
    const handleInput = () => {
      const next = readNumericValue();
      onInputRef.current?.(next);
    };
    const handleChange = () => {
      draggingRef.current = false;
      const next = readNumericValue();
      onChangeRef.current?.(next);
    };

    el.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    el.addEventListener("input", handleInput);
    el.addEventListener("change", handleChange);

    return () => {
      el.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      el.removeEventListener("input", handleInput);
      el.removeEventListener("change", handleChange);
    };
  }, []);

  React.useEffect(() => {
    const el = elRef.current;
    if (!el) return;

    const applyBubbleVisibility = () => {
      if (!hideValueBubble || !el.shadowRoot) return;
      if (!el.shadowRoot.querySelector("style[data-sakuga-hide-val]")) {
        const s = document.createElement("style");
        s.setAttribute("data-sakuga-hide-val", "1");
        s.textContent = ".val { display: none !important; }";
        el.shadowRoot.appendChild(s);
      }
    };

    const sync = () => {
      applyBubbleVisibility();
      const safeMax = Number.isFinite(max) && max > min ? max : min + 1;
      el.setAttribute("min", String(min));
      el.setAttribute("max", String(safeMax));
      el.setAttribute("step", String(step));
      el.setAttribute("unit", unit);
      if (Boolean(el.disabled) !== Boolean(disabled)) {
        el.disabled = Boolean(disabled);
      }
      if (!draggingRef.current) {
        const cur = Number(el.value);
        if (!Number.isFinite(cur) || Math.abs(cur - value) > 0.05) {
          el.value = String(Math.max(min, Math.min(safeMax, value)));
        }
      }
    };

    sync();
    let cancelled = false;
    if (typeof customElements !== "undefined" && !customElements.get("sakuga-slider")) {
      customElements.whenDefined("sakuga-slider").then(() => {
        if (!cancelled) sync();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [value, min, max, step, unit, disabled, hideValueBubble]);

  const mergedStyle: React.CSSProperties = hideValueBubble
    ? { marginTop: 0, ...style }
    : { ...style };

  return (
    <sakuga-slider
      ref={elRef}
      label={label}
      name={name}
      min={min}
      max={Number.isFinite(max) && max > min ? max : min + 1}
      step={step}
      unit={unit}
      className={className}
      style={mergedStyle}
    />
  );
}
