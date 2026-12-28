<script lang="ts">
  import jeanLouPhoto from "#lib/assets/team/lyfe-jean-lou.jpg?enhanced";
  import * as m from "#lib/paraglide/messages.js";
  import LandingAction from "$ui/landing/landing-action.svelte";
  import PageHeading from "$ui/landing/page-heading.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import { newTabTarget } from "$ui/shared/link-target.js";
  import Text from "$ui/shared/text.svelte";

  const jeanLou = {
    id: "jean-lou",
    name: "Jean-Lou Fourquet",
    label: m.contribute_people_facilitation,
    href: "https://www.linkedin.com/in/jean-lou-fourquet",
    photo: jeanLouPhoto,
    story: m.contribute_people_jean_lou,
  };
  const puja = {
    id: "puja",
    name: "Puja Ohlhaver",
    label: m.contribute_people_research,
    href: "https://pujaohlhaver.com/",
    initials: "PO",
    story: m.contribute_people_puja,
  };
  const featured = [jeanLou, puja];
  const people = [
    {
      name: "Bestian Tang",
      label: m.contribute_people_translation,
      href: "https://github.com/bestian",
    },
    {
      name: "Christophe Bruchansky",
      label: m.contribute_people_ai_integration,
      href: "https://github.com/bruchansky",
    },
    {
      name: "Christophe Gauthier",
      label: m.contribute_people_community,
      href: "https://www.linkedin.com/in/christophe1gauthier/",
    },
    {
      name: "François Taddei",
      label: m.contribute_people_community,
      href: "https://www.learningplanetinstitute.org/en/bio/francois-taddei/",
    },
    {
      name: "Gaëtan Séverac",
      label: m.contribute_people_facilitation,
      href: "https://www.linkedin.com/in/gaetansev",
    },
    {
      name: "George Charnley",
      label: m.contribute_people_design,
      href: "https://www.georgecharnley.com/agora",
    },
    {
      name: "hanaan",
      label: m.contribute_people_ml,
      href: "https://github.com/zkorum/agora/commit/57eb7b960b109d43c76490ed9a5c0e7338a71953",
    },
    jeanLou,
    {
      name: "Michael Bäcklund",
      label: m.contribute_people_community,
      href: "https://www.linkedin.com/in/michael-b%C3%A4cklund/",
    },
    {
      name: "patcon",
      label: m.contribute_people_ml,
      href: "https://github.com/patcon",
    },
    {
      name: "Phoebe Choudy-Lartisant",
      label: m.contribute_people_ml,
      href: "https://github.com/veratek",
    },
    puja,
    {
      name: "Takeru Fukushima",
      label: m.contribute_people_development_translation,
      href: "https://github.com/takeruhukushima",
    },
    {
      name: "Tony Elkington",
      label: m.contribute_people_community,
      href: "https://www.linkedin.com/in/tony-elkington/",
    },
  ];
</script>

<section
  class="
    px-4 pt-8 pb-20 wrap-anywhere
    sm:px-8
  "
>
  <div class="mx-auto max-w-[1120px]">
    <div
      class="
        rounded-3xl p-6 gradient-secondary
        sm:p-12
      "
    >
      <PageHeading title={m.contribute_heading()} />
      <Text size="title-sm" class="mt-4 max-w-152">
        {m.contribute_intro()}
      </Text>
    </div>

    <div
      id="contribute-options"
      class="
        mt-8 grid scroll-mt-24 gap-6
        md:grid-cols-2
      "
    >
      <section
        class="
          flex flex-col items-start rounded-2xl border border-border p-6
          sm:p-8
        "
      >
        <Text element="h2" size="title-sm" weight="bold">
          {m.contribute_build_heading()}
        </Text>
        <Text size="base" class="mt-3">
          {m.contribute_build_description()}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {m.contribute_build_requirements()}
        </Text>
        <div class="mt-auto w-full">
          <LandingAction
            href="https://github.com/zkorum/agora/blob/main/CONTRIBUTING.md"
            variant="soft"
            label={m.contribute_guide()}
          />
        </div>
      </section>

      <section
        class="
          flex flex-col items-start rounded-2xl border border-border p-6
          sm:p-8
        "
      >
        <Text element="h2" size="title-sm" weight="bold">
          {m.contribute_research_heading()}
        </Text>
        <Text size="base" class="mt-3">
          {m.contribute_research_description()}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {m.contribute_research_request()}
        </Text>
        <div class="mt-auto w-full">
          <LandingAction
            href="mailto:hello@zkorum.com?subject=Research%20collaboration%20with%20Agora"
            variant="soft"
            label={m.contribute_research_contact()}
          />
        </div>
      </section>
    </div>

    <section
      id="people"
      aria-labelledby="contribute-people-heading"
      class="mt-12 scroll-mt-24"
    >
      <h2 id="contribute-people-heading" class="text-title-sm font-bold">
        <GradientText>{m.contribute_people_heading()}</GradientText>
      </h2>
      <ul
        class="
          mt-8 grid gap-x-10 gap-y-9
          lg:grid-cols-2
        "
      >
        {#each featured as person (person.name)}
          <li
            id={person.id}
            class="
              flex scroll-mt-28 flex-col gap-4
              sm:flex-row sm:items-start
            "
          >
            {#if "photo" in person}
              <div
                class="
                  size-40 shrink-0 overflow-hidden rounded-2xl
                  bg-primary-lightest
                "
              >
                <enhanced:img
                  src={person.photo}
                  alt=""
                  sizes="160px"
                  loading="lazy"
                  class="size-full object-cover object-center"
                />
              </div>
            {:else}
              <div
                aria-hidden="true"
                class="
                  grid size-40 shrink-0 place-items-center rounded-2xl
                  bg-primary-lightest text-3xl font-medium text-primary-dark
                "
              >
                <bdi>{person.initials}</bdi>
              </div>
            {/if}
            <div>
              <h3 class="text-lg font-semibold text-ink-darkest">
                <bdi>{person.name}</bdi>
              </h3>
              <p class="text-sm text-primary-dark">{person.label()}</p>
              <p class="mt-2 text-base text-secondary-foreground">
                {person.story()}
              </p>
              <p class="mt-2 text-base text-secondary-foreground italic">
                {m.contribute_people_prompt()}
              </p>
            </div>
          </li>
        {/each}
      </ul>
      <h2 class="mt-12 text-title-sm font-semibold text-ink-darkest">
        {m.contribute_people_all()}
      </h2>
      <p class="mt-1 text-sm text-secondary-foreground">
        {m.contribute_people_order()}
      </p>
      <ul
        class="
          mt-8 grid gap-x-8 gap-y-7
          sm:grid-cols-2
          lg:grid-cols-3
        "
      >
        {#each people as person (person.name)}
          <li class="text-lg font-medium text-ink-darkest">
            <a
              href={person.href}
              target={newTabTarget()}
              rel="noopener noreferrer"
              class="
                inline-flex items-center gap-1.5
                hover:underline
              "
            >
              <bdi>{person.name}</bdi>
              <span
                class="
                  icon-[lucide--arrow-up-right] size-4 shrink-0
                  text-secondary-foreground
                "
                aria-hidden="true"
              ></span>
            </a>
            <p class="mt-1 text-base font-normal text-secondary-foreground">
              {person.label()}
            </p>
          </li>
        {/each}
      </ul>
      <p class="mt-10 text-center">
        {m.contribute_people_invitation()}
        <GradientLink href="#contribute-options" underline>
          {m.contribute_people_link()}
        </GradientLink>
      </p>
    </section>
  </div>
</section>
