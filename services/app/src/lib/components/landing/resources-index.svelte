<script lang="ts">
  import { onMount } from "svelte";

  import agoraBgGradient from "#lib/assets/agora-bg-gradient.png";
  import resourcesHeroIllustration from "#lib/assets/resources-hero-illustration.png";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import { goto, snapshot } from "$app/navigation";
  import { page } from "$app/state";
  import { comparisonMessages } from "$components/landing/faq-comparison-content.js";
  import type {
    ResourcePostMeta,
    ResourceType,
  } from "$logic/landing/resource-types.js";
  import { formatAmount } from "$logic/shared/format-amount.js";
  import { formatResourceDate } from "$logic/shared/resource-date.js";
  import Button from "$ui/shared/button.svelte";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  import ExampleCounts from "./example-counts.svelte";
  import { caseStudySource } from "./example-source.js";

  type ResourceFilter = ResourceType | "all";

  interface Props {
    posts: ResourcePostMeta[];
  }

  let { posts }: Props = $props();
  let results: HTMLDivElement;
  snapshot({
    id: "resource-results",
    capture: () => {
      const link = results.querySelector<HTMLAnchorElement>("a:focus");
      if (!link) return;
      return { href: link.href, kind: link.dataset.resourceLink };
    },
    restore: (opener) => {
      if (!opener) return;
      Array.from(results.querySelectorAll("a"))
        .find(
          (link) =>
            link.href === opener.href &&
            link.dataset.resourceLink === opener.kind &&
            link.getClientRects().length > 0,
        )
        ?.focus({ preventScroll: true });
    },
  });
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });

  const comparison = $derived(comparisonMessages[getLocale()]);

  const resourceFilters: { label: string; value: ResourceFilter }[] = $derived([
    { label: m.resources_filter_all(), value: "all" },
    { label: m.resources_filter_vision(), value: "vision" },
    { label: m.resources_filter_case_studies(), value: "case-study" },
    { label: m.resources_filter_guides(), value: "guide" },
    { label: comparison.filterLabel, value: "comparison" },
    { label: m.resources_filter_tech(), value: "tech" },
  ]);

  function categoryFor(type: ResourceFilter): string {
    return type === "comparison" ? "comparisons" : type;
  }

  const category = $derived(
    mounted ? page.url.searchParams.get("category") : null,
  );
  const selectedType = $derived(
    resourceFilters.find((filter) => categoryFor(filter.value) === category)
      ?.value ?? "all",
  );

  function selectType(type: ResourceFilter) {
    const url = new URL(page.url.href);
    if (type === "all") url.searchParams.delete("category");
    else url.searchParams.set("category", categoryFor(type));
    void goto(url, { replace: true, reset: false, state: page.state });
  }

  function findFeaturedPost(
    postList: ResourcePostMeta[],
  ): ResourcePostMeta | undefined {
    return (
      postList.find((post) => post.slug === "facilitation-guide") ?? postList[0]
    );
  }

  const featuredPost = $derived(findFeaturedPost(posts));
  const filteredPosts = $derived(
    selectedType === "all"
      ? posts
      : posts.filter((post) => post.type === selectedType),
  );

  function getPostCategory(post: ResourcePostMeta): string {
    switch (post.type) {
      case "case-study":
        return m.resources_category_case_study();
      case "comparison":
        return comparison.categoryLabel;
      case "guide":
        return m.resources_category_guide();
      case "tech":
        return m.resources_category_tech();
      case "vision":
        return m.resources_category_vision();
    }
  }

  function getFilterCount(type: ResourceFilter): number {
    return type === "all"
      ? posts.length
      : posts.filter((post) => post.type === type).length;
  }

  function getFeaturedLabel(post: ResourcePostMeta): string {
    return m.resources_highlighted_category({
      category: getPostCategory(post),
    });
  }

  function getFormattedDate(date: Date): string {
    return formatResourceDate({ date, locale: getLocale() });
  }
</script>

<div
  class="
    bg-resource-surface px-4 pb-24
    sm:px-8
  "
>
  {#if featuredPost}
    <section
      class="
        relative mx-auto min-h-[560px] max-w-[1376px] overflow-hidden
        rounded-3xl
        lg:min-h-[445px]
      "
    >
      <img
        src={agoraBgGradient}
        alt=""
        class="absolute inset-0 size-full object-cover"
      />
      <div
        aria-hidden="true"
        class="
          absolute inset-0
          bg-[linear-gradient(270.64deg,transparent_43.6%,rgb(255_255_255/70%)_99.47%)]
        "
      ></div>
      <img
        src={resourcesHeroIllustration}
        alt=""
        class="absolute inset-0 size-full rounded-3xl object-cover opacity-60"
      />

      <article
        class="
          relative z-10 m-6 flex max-w-[539px] flex-col gap-8 rounded-2xl
          bg-white/80 p-6 wrap-anywhere
          sm:m-10
          lg:ms-14 lg:mt-11
        "
      >
        <div class="flex flex-col gap-2">
          <Text size="base" weight="bold" element="p">
            <GradientText>{getFeaturedLabel(featuredPost)}</GradientText>
          </Text>
          <Text
            size="title-lg"
            weight="medium"
            element="h1"
            class="
              hyphens-auto
              max-sm:text-title-md
            "
          >
            <GradientText>{featuredPost.title}</GradientText>
          </Text>
        </div>

        <Text size="lg" leading="none" class="max-w-[491px] text-ink-base">
          {featuredPost.description}
        </Text>

        <div
          class="
            flex flex-col gap-4
            sm:flex-row sm:items-center sm:justify-between
          "
        >
          <GradientButton
            href={localizeHref(`/resources/${featuredPost.slug}`)}
            size="sm"
            class="w-fit"
          >
            {m.blog_read_more()}
          </GradientButton>
          <Text
            size="base"
            weight="semibold"
            element="span"
            class="text-ink-light"
          >
            {getFormattedDate(featuredPost.date)}
          </Text>
        </div>
      </article>
    </section>
  {/if}

  <section
    class="
      mx-auto mt-24 max-w-[1120px]
      lg:mt-[112px]
    "
  >
    <Text size="base" weight="bold" class="mb-14 text-center">
      <GradientText>{m.resources_recent()}</GradientText>
    </Text>

    <div
      class="
        mb-14 flex flex-wrap justify-center gap-3
        sm:gap-4
      "
      role="group"
      aria-label={m.resources_filter_label()}
    >
      {#each resourceFilters as filter (filter.value)}
        <Button
          variant="unstyled"
          type="button"
          aria-pressed={selectedType === filter.value}
          onclick={() => {
            selectType(filter.value);
          }}
          class="
            inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2
            rounded-full border px-4 py-2 text-sm font-semibold wrap-anywhere
            transition-colors
            hover:border-primary-base hover:bg-sky-lightest
            focus-visible:ring-2 focus-visible:ring-primary-base
            focus-visible:ring-offset-2
            aria-pressed:border-primary-base aria-pressed:bg-sky-lightest
            aria-pressed:text-primary-base
          "
        >
          <span>{filter.label}</span>
          <span
            class="rounded-full bg-white/80 px-2 py-0.5 text-xs text-ink-light"
          >
            {formatAmount(getFilterCount(filter.value))}
          </span>
        </Button>
      {/each}
    </div>

    <div bind:this={results} class="flex flex-col gap-16">
      {#each filteredPosts as post (post.slug)}
        {@const source = caseStudySource(post.slug)}
        <article
          class="
            grid items-center gap-8
            lg:grid-cols-[minmax(0,533px)_1fr] lg:gap-[51px]
          "
        >
          <a
            href={localizeHref(`/resources/${post.slug}`)}
            data-resource-link="thumbnail"
            class="
              group block aspect-533/248 overflow-hidden rounded-2xl
              bg-resource-placeholder
            "
            aria-label={post.title}
          >
            <img
              src={post.thumbnail}
              alt=""
              class="
                size-full object-cover opacity-60 transition-transform
                duration-300
                group-hover:scale-105
              "
            />
          </a>

          <div class="flex min-h-[248px] flex-col justify-between gap-8">
            <div class="flex flex-col items-start gap-4">
              <span
                class="
                  rounded-[32px] bg-sky-lightest px-3 py-2 text-sm/[14px]
                  font-semibold text-primary-base
                "
              >
                <GradientText angle={135}>{getPostCategory(post)}</GradientText>
              </span>

              <Text size="title-sm" weight="medium" element="h2">
                <a
                  href={localizeHref(`/resources/${post.slug}`)}
                  data-resource-link="title"
                  class="
                    transition-opacity
                    hover:opacity-80
                  "
                >
                  <GradientText>{post.title}</GradientText>
                </a>
              </Text>

              <Text size="lg" leading="none" class="text-ink-base">
                {post.description}
              </Text>
              {#if source}
                <div class="text-primary-dark">
                  <ExampleCounts {source} />
                </div>
              {/if}
            </div>

            <div
              class="
                flex flex-col gap-4
                sm:flex-row sm:items-center sm:justify-between
              "
            >
              <GradientButton
                href={localizeHref(`/resources/${post.slug}`)}
                size="sm"
                class="w-fit"
              >
                {m.blog_read_more()}
              </GradientButton>
              <Text size="base" element="span" class="text-ink-base">
                {getFormattedDate(post.date)}
              </Text>
            </div>
          </div>
        </article>
      {/each}
    </div>
  </section>
</div>
