<script lang="ts">
  import { type Snippet, tick } from "svelte";

  import type { Locale } from "#lib/paraglide/runtime.js";
  import Button from "$ui/shared/button.svelte";

  import { type LegalUpdate, legalUpdateLabels } from "./legal-dates.js";

  let {
    id,
    locale,
    update,
    englishTitle,
    translatedTitle,
    notice,
    children,
  }: {
    id:
      | "privacy-policy-content"
      | "terms-document"
      | "community-guidelines-content";
    locale: Locale;
    update?: LegalUpdate;
    englishTitle: string;
    translatedTitle: string;
    notice: {
      title: string;
      statement: string;
      viewEnglish: string;
      viewTranslation: string;
    };
    children: Snippet<[english: boolean]>;
  } = $props();

  const guidelines = $derived(id === "community-guidelines-content");
  let toggled = $state(false);
  const english = $derived(
    locale === "en" || (guidelines ? toggled : !toggled),
  );
  const language = $derived(english ? "en" : locale);
  const dateSeparator = $derived(
    ["ja", "zh-hans", "zh-hant"].includes(language) ? "" : " ",
  );
  const showNotice = $derived(guidelines || !english);

  async function toggleTranslation(event: MouseEvent) {
    const button = event.currentTarget;
    toggled = !toggled;
    await tick();
    if (button instanceof HTMLElement) {
      button.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }
</script>

<h1 lang={language} dir={english ? "ltr" : undefined}>
  {english ? englishTitle : translatedTitle}
</h1>

{#if locale !== "en"}
  <div
    lang={locale}
    aria-live="polite"
    class={[
      "mt-6 space-y-4",
      showNotice &&
        "rounded-xl border border-primary-lighter bg-primary-lightest p-5",
    ]}
  >
    {#if showNotice}
      <aside
        aria-labelledby="translation-notice-title"
        class="space-y-2 text-ink-dark"
      >
        <h2 id="translation-notice-title" class="text-lg font-bold">
          {notice.title}
        </h2>
        <p class="leading-6">{notice.statement}</p>
      </aside>
    {/if}
    <Button
      type="button"
      variant="outline"
      size="control"
      class="max-w-full scroll-mb-4 text-start"
      aria-controls={id}
      aria-pressed={guidelines ? english : undefined}
      onclick={toggleTranslation}
    >
      <span class="whitespace-normal"
        >{english ? notice.viewTranslation : notice.viewEnglish}</span
      >
    </Button>
  </div>
{/if}

<article
  {id}
  lang={language}
  dir={english ? "ltr" : undefined}
  class="
    mt-8 leading-7 text-ink-dark
    [&_a]:text-primary-dark [&_a]:underline [&_a]:underline-offset-4
    [&_a:hover]:decoration-2
    [&_address]:not-italic
    [&_h2]:mb-4 [&_h2]:text-title-sm [&_h2]:font-bold [&_h2]:text-ink-darkest
    [&_h3]:mt-7 [&_h3]:mb-3 [&_h3]:text-title-xs [&_h3]:font-semibold
    [&_h4]:mt-5 [&_h4]:font-bold
    [&_li]:my-2
    [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:ps-6
    [&_ol[type=a]]:[list-style:lower-alpha_outside]
    [&_p]:my-4
    [&_section]:mt-10
    [&_table]:w-full [&_table]:min-w-md [&_table]:text-start [&_table]:text-sm/6
    [&_td]:border-t [&_td]:border-sky-lighter [&_td]:p-3 [&_td]:align-top
    [&_td_p]:my-1
    [&_th]:bg-sky-lightest [&_th]:p-3 [&_th]:text-start
    [&_ul]:my-4 [&_ul]:list-disc [&_ul]:ps-6
  "
>
  {#if update}
    <p>
      <strong>{legalUpdateLabels[language]}</strong>{dateSeparator}<time
        datetime={update.iso}
        >{english ? update.english : update.translated}</time
      >
    </p>
  {/if}
  {@render children(english)}
</article>
