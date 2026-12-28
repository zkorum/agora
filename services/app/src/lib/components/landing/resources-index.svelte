<script lang="ts">
  import agoraBgGradient from "#lib/assets/agora-bg-gradient.png";
  import resourcesHeroIllustration from "#lib/assets/resources-hero-illustration.png";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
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
  let selectedType = $state<ResourceFilter>("all");

  const resourceFilters: { label: string; value: ResourceFilter }[] = $derived([
    { label: m.resources_filter_all(), value: "all" },
    { label: m.resources_filter_vision(), value: "vision" },
    { label: m.resources_filter_case_studies(), value: "case-study" },
    { label: m.resources_filter_guides(), value: "guide" },
    { label: m.resources_filter_tech(), value: "tech" },
  ]);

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

  function getCategoryLabel(type: ResourceType): string {
    switch (type) {
      case "case-study":
        return m.resources_category_case_study();
      case "guide":
        return m.resources_category_guide();
      case "tech":
        return m.resources_category_tech();
      case "vision":
        return m.resources_category_vision();
    }
  }

  function getPostCategory(post: ResourcePostMeta): string {
    return getCategoryLabel(post.type);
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
          onclick={() => (selectedType = filter.value)}
          class="
            inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm
            font-semibold transition-colors
            hover:border-primary-base hover:bg-sky-lightest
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

    <div class="flex flex-col gap-16">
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
