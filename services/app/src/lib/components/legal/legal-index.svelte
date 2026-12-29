<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { type Locale, localizeHref } from "#lib/paraglide/runtime.js";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";

  import type { legalTranslations } from "./index.i18n.js";
  import { privacyTopics } from "./privacy/topics.js";

  let { content }: { content: (typeof legalTranslations)[Locale] } = $props();

  const documents = [
    { path: "/legal/privacy", label: m.settings_privacy_policy },
    { path: "/legal/terms", label: m.settings_terms_of_service },
    { path: "/legal/guidelines", label: m.settings_community_guidelines },
  ];
</script>

{#snippet entry(path: string, label: string)}
  <li>
    <a
      href={localizeHref(path)}
      class="
        flex items-center justify-between gap-4 rounded-xl px-5 py-4
        font-semibold text-ink-dark
        hover:bg-primary-lightest hover:text-primary-dark
        focus-visible:outline-primary-base
      "
    >
      {label}
      <span
        aria-hidden="true"
        class="
          icon-[lucide--chevron-right] size-5 shrink-0 text-primary-base
          rtl:rotate-180
        "
      ></span>
    </a>
  </li>
{/snippet}

<h1>{content.title}</h1>
<nav
  aria-label={content.title}
  class="
    mt-8 space-y-5
    [&_ul]:divide-y [&_ul]:divide-sky-lighter [&_ul]:rounded-xl [&_ul]:border
    [&_ul]:border-sky-lighter
  "
>
  <ul>
    {#each documents as document (document.path)}
      {@render entry(document.path, document.label())}
    {/each}
  </ul>
  <ul>
    {#each privacyTopics as topic (topic)}
      {@render entry(`/legal/privacy#${topic}`, content[topic])}
    {/each}
  </ul>
</nav>

<section
  class="
    mt-12 space-y-3 leading-7 text-ink-dark
    [&_a]:text-primary-dark [&_a]:underline [&_a]:underline-offset-4
  "
>
  <h2 class="text-title-sm font-bold">{content.publisher}</h2>
  <ExternalTextLink
    href="https://annuaire-entreprises.data.gouv.fr/entreprise/zkorum-984736173"
    ><bdi dir="ltr">ZKorum SAS</bdi></ExternalTextLink
  >
  <address lang="fr" class="not-italic">
    <bdi dir="ltr">99 avenue Achille Peretti</bdi><br />
    <bdi dir="ltr">92200 Neuilly-sur-Seine, France</bdi>
  </address>
  <p>
    {content.capital}: <bdi dir="ltr">10&nbsp;000&nbsp;€</bdi><br />
    <bdi lang="fr" dir="ltr">SIREN : 984&nbsp;736&nbsp;173</bdi><br />
    <bdi lang="fr" dir="ltr">TVA : FR05984736173</bdi>
  </p>
  <a href="mailto:legal@zkorum.com" dir="ltr">legal@zkorum.com</a>
</section>
