import * as React from "react";

export interface SakugaToggleElement extends HTMLElement {
  checked: boolean;
  disabled: boolean;
  value: string;
}

export interface SakugaButtonElement extends HTMLElement {
  disabled: boolean;
  done: (hold?: number) => void;
  impact: () => void;
}

export interface SakugaSliderElement extends HTMLElement {
  value: string;
  readonly valueAsNumber: number;
  disabled: boolean;
}

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "sakuga-toggle": React.DetailedHTMLProps<
        React.HTMLAttributes<SakugaToggleElement> & {
          label?: string;
          name?: string;
          value?: string;
          disabled?: boolean;
        },
        SakugaToggleElement
      >;
      "sakuga-button": React.DetailedHTMLProps<
        React.HTMLAttributes<SakugaButtonElement> & {
          variant?: "primary" | "secondary";
          type?: "button" | "submit";
          disabled?: boolean;
        },
        SakugaButtonElement
      >;
      "sakuga-slider": React.DetailedHTMLProps<
        React.HTMLAttributes<SakugaSliderElement> & {
          label?: string;
          name?: string;
          value?: string | number;
          min?: string | number;
          max?: string | number;
          step?: string | number;
          unit?: string;
          disabled?: boolean;
        },
        SakugaSliderElement
      >;
    }
  }
}
