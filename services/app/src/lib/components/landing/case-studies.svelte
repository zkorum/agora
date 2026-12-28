<script module lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import SectionHeading from "$ui/landing/section-heading.svelte";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import Text from "$ui/shared/text.svelte";

  import ExampleCounts from "./example-counts.svelte";
  import { caseStudySource } from "./example-source.js";

  const caseStudies = [
    {
      slug: "bloquonstout",
      title: m.casestudy_bloquonstout_title,
      date: m.casestudy_date_september_2025,
      month: "2025-09",
    },
    {
      slug: "ai-charter-workshop",
      title: m.casestudy_ai_charter_title,
      date: m.casestudy_date_september_2026,
      month: "2026-09",
    },
    {
      slug: "unesco-mil-alliance",
      title: m.casestudy_unesco_mil_title,
      date: m.casestudy_date_october_2025,
      month: "2025-10",
    },
  ];
</script>

<section id="resources" class="scroll-mt-24">
  <div class="mx-auto max-w-[1120px]">
    <SectionHeading label={m.casestudies_label()} />

    <div
      class="
        mb-8 grid grid-cols-1 gap-8
        md:grid-cols-3
      "
    >
      {#each caseStudies as { slug, title, date, month } (slug)}
        {@const source = caseStudySource(slug)}
        <article
          class="
            group relative flex min-h-64 min-w-0 flex-col justify-end
            overflow-hidden rounded-2xl bg-black
            focus-within:outline-2 focus-within:outline-offset-4
            focus-within:outline-primary-base
          "
        >
          {#if slug === "bloquonstout"}
            <enhanced:img
              src="#lib/assets/casestudy-bloquonstout.png"
              alt=""
              loading="lazy"
              sizes="(min-width: 768px) min(352px, (100vw - 8rem) / 3), (min-width: 640px) calc(100vw - 4rem), calc(100vw - 2rem)"
              class="
                absolute inset-0 size-full object-cover
                motion-safe:transition-transform motion-safe:duration-300
                motion-safe:group-hover:scale-105
              "
            />
          {:else if slug === "ai-charter-workshop"}
            <enhanced:img
              src="/static/images/resources/ai-charter-workshop.webp"
              alt=""
              loading="lazy"
              sizes="(min-width: 768px) min(352px, (100vw - 8rem) / 3), (min-width: 640px) calc(100vw - 4rem), calc(100vw - 2rem)"
              class="
                absolute inset-0 size-full object-cover saturate-60
                motion-safe:transition-transform motion-safe:duration-300
                motion-safe:group-hover:scale-105
              "
            />
            <div class="absolute inset-0 bg-brand-purple/15 mix-blend-color"
            ></div>
          {:else if slug === "unesco-mil-alliance"}
            <enhanced:img
              src="#lib/assets/casestudy-unesco-mil.jpeg"
              alt=""
              loading="lazy"
              sizes="(min-width: 768px) min(352px, (100vw - 8rem) / 3), (min-width: 640px) calc(100vw - 4rem), calc(100vw - 2rem)"
              class="
                absolute inset-0 size-full object-cover
                motion-safe:transition-transform motion-safe:duration-300
                motion-safe:group-hover:scale-105
              "
            />
          {/if}
          <div
            class="
              z-10 flex flex-col gap-2 bg-linear-to-b from-transparent
              via-black/65 via-[5rem] to-overlay-dark px-5 pt-24 pb-5
              wrap-anywhere
              lg:px-6 lg:pb-6
            "
          >
            <Text
              size="lg"
              weight="semibold"
              element="h3"
              class="
                text-white
                lg:text-xl
              "
            >
              <a
                href={localizeHref(`/resources/${slug}`)}
                class="after:absolute after:inset-0">{title()}</a
              >
            </Text>
            {#if source}
              <div class="text-white">
                <ExampleCounts {source} />
              </div>
            {/if}
            <div class="flex items-center justify-between gap-2">
              <Text size="base" element="span" class="text-white">
                <time datetime={month}>{date()}</time>
              </Text>
              <span
                class="
                  icon-[lucide--circle-arrow-right] size-6 shrink-0 text-white
                  rtl:rotate-180
                "
                aria-hidden="true"
              ></span>
            </div>
          </div>
        </article>
      {/each}
    </div>

    <div class="flex justify-center">
      <GradientButton href={localizeHref("/resources")} variant="primary">
        {m.casestudies_cta()}
      </GradientButton>
    </div>
  </div>
</section>
