import * as React from "react";

export interface SakugaTabsElement extends HTMLElement {
  selected: number;
  readonly value: string;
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
      "sakuga-tabs": React.DetailedHTMLProps<
        React.HTMLAttributes<SakugaTabsElement> & {
          label?: string;
          selected?: number | string;
        },
        SakugaTabsElement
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
