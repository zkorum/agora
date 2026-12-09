<script lang="ts">
  import type { Snippet } from "svelte";

  type BodySize = "lg" | "base" | "sm" | "xs";
  type TitleSize = "title-lg" | "title-md" | "title-sm";
  type TextWeight = "regular" | "medium" | "semibold" | "bold";
  type BodyLeading = "tight" | "none";
  type Props = {
    weight?: TextWeight;
    element?: "p" | "span" | "h1" | "h2" | "h3" | "h4" | "div";
    class?: string;
    children: Snippet;
  } & (
    | { size?: BodySize; leading?: BodyLeading }
    | { size: TitleSize; leading?: never }
  );

  let props: Props = $props();

  const sizeClasses: Record<BodySize | TitleSize, string> = {
    "title-lg": "text-title-lg",
    "title-md": "text-title-md",
    "title-sm": "text-title-sm",
    lg: "text-lg",
    base: "text-base",
    sm: "text-sm",
    xs: "text-xs",
  };

  const bodyLeadingClasses: Record<BodySize, Record<BodyLeading, string>> = {
    lg: {
      tight: "leading-tight-lg",
      none: "leading-none-lg",
    },
    base: {
      tight: "leading-tight-base",
      none: "leading-none-base",
    },
    sm: {
      tight: "leading-tight-sm",
      none: "leading-none-sm",
    },
    xs: {
      tight: "leading-tight-xs",
      none: "leading-none-xs",
    },
  };

  const weightClasses: Record<TextWeight, string> = {
    regular: "font-normal",
    medium: "font-medium",
    semibold: "font-semibold",
    bold: "font-bold",
  };
  const classes = $derived([
    "tracking-ui",
    sizeClasses[props.size ?? "base"],
    weightClasses[props.weight ?? "regular"],
    props.leading && bodyLeadingClasses[props.size ?? "base"][props.leading],
    props.class,
  ]);
</script>

<svelte:element this={props.element ?? "p"} class={classes}>
  {@render props.children()}
</svelte:element>
