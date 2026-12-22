<script lang="ts">
  import { prefersReducedMotion } from "svelte/motion";

  import {
    formatAmount,
    formatExactAmount,
  } from "$logic/shared/format-amount.js";

  let {
    amount,
    exact = false,
    scope,
  }: { amount: number; exact?: boolean; scope?: string } = $props();

  const text = $derived(
    exact ? formatExactAmount(amount) : formatAmount(amount),
  );
  let previous: { amount: number; text: string; scope?: string } | undefined;

  function animateAmount(current: HTMLElement) {
    const from = previous;
    previous = { amount, text, scope };
    const outgoing = current.previousElementSibling;
    if (
      !outgoing ||
      !from ||
      from.scope !== scope ||
      from.amount === amount ||
      from.text === text
    )
      return;

    const reduced = prefersReducedMotion.current;
    outgoing.textContent = from.text;
    const fade = { duration: reduced ? 120 : 160, easing: "ease" };
    const exit = outgoing.animate({ opacity: [1, 0] }, fade);
    const animations = [exit, current.animate({ opacity: [0, 1] }, fade)];
    if (!reduced) {
      const offset = amount > from.amount ? 70 : -70;
      const slide = { duration: 180, easing: "cubic-bezier(.22,1,.36,1)" };
      animations.push(
        outgoing.animate(
          { transform: ["none", `translateY(${-offset}%)`] },
          slide,
        ),
        current.animate(
          { transform: [`translateY(${offset}%)`, "none"] },
          slide,
        ),
      );
    }
    exit.onfinish = () => {
      outgoing.replaceChildren();
    };
    return () => {
      exit.onfinish = null;
      for (const animation of animations) animation.cancel();
      outgoing.replaceChildren();
    };
  }
</script>

<span
  class="
    relative inline-grid overflow-hidden align-middle leading-[1.1] tabular-nums
  "
>
  <bdi
    aria-hidden="true"
    class="pointer-events-none absolute inset-0 opacity-0 select-none"
  ></bdi>
  <bdi {@attach animateAmount}>{text}</bdi>
</span>
