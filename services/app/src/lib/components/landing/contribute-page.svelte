<script lang="ts">
  import { landingCopy } from "$components/landing/landing-copy.js";
  import jeanLouPhoto from "#lib/assets/team/lyfe-jean-lou.jpg?enhanced";
  import GradientButton from "$ui/shared/gradient-button.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  interface Person {
    name: string;
    label: string;
    href?: string;
    photo?: typeof jeanLouPhoto;
    story?: string;
  }

  const people: Person[] = [
    { name: "Christophe Gautier", label: "Community" },
    {
      name: "François Taddei",
      label: "Community",
      href: "https://www.learningplanetinstitute.org/en/bio/francois-taddei/",
      story:
        "François turned to Agora to help people explore which of their hopes for the future could coexist.",
    },
    {
      name: "Gaëtan Séverac",
      label: "Facilitation",
      href: "https://www.linkedin.com/in/gaetansev",
      story:
        "Gaëtan co-led the #BloquonsTout consultation with Jean-Lou Fourquet during the strikes in France. In two weeks, 242 people cast more than 7,500 votes to identify demands they shared.",
    },
    {
      name: "George Charnley",
      label: "Code & Design",
      href: "https://www.georgecharnley.com/agora",
      story:
        "George led a design sprint to test how people would take part in Agora. He developed a shared design system so developers could use the same colors, spacing and typography across screens.",
    },
    {
      name: "hanaan",
      label: "Code & Design",
      href: "https://github.com/zkorum/agora/commit/57eb7b960b109d43c76490ed9a5c0e7338a71953",
    },
    {
      name: "Jean-Lou Fourquet",
      label: "Facilitation",
      href: "https://www.linkedin.com/in/jean-lou-fourquet",
      photo: jeanLouPhoto,
      story:
        "Jean-Lou helps fund and develop Agora features he uses in his facilitation work.",
    },
    {
      name: "Lê Nguyên Hoang",
      label: "Research",
      href: "https://arxiv.org/abs/2211.01179",
      story:
        "Lê co-authored the research behind Solidago, the open-source scoring system Agora uses for pairwise and best–worst voting. It combines participants’ comparisons into a shared ranking of proposals.",
    },
    {
      name: "Lena Slachmuijlder",
      label: "Community",
      href: "https://www.techandsocialcohesion.org/",
    },
    {
      name: "patcon",
      label: "Code & Design",
      href: "https://github.com/patcon",
    },
    {
      name: "Puja Ohlhaver",
      story:
        "Puja advises us on mechanism design and the political economy of building digital commons.",
      label: "Research",
      href: "https://pujaohlhaver.com/",
    },
    {
      name: "Tony Elkington",
      label: "Community",
      href: "https://www.linkedin.com/in/tony-elkington/",
    },
  ];

  const featuredNames = ["Jean-Lou Fourquet", "Puja Ohlhaver"];
  const featured = featuredNames.map((name) =>
    people.find((person) => person.name === name),
  );
</script>

<section class="px-4 pt-8 pb-20 sm:px-8">
  <div class="mx-auto max-w-[1120px]">
    <div class="rounded-3xl gradient-secondary p-6 sm:p-12">
      <Text element="h1" size="title-lg" weight="bold">
        <GradientText>{landingCopy.contribute_heading}</GradientText>
      </Text>
      <Text size="title-sm" class="mt-4 max-w-[38rem]">
        {landingCopy.contribute_intro}
      </Text>
    </div>

    <div
      id="contribute-options"
      class="mt-8 grid scroll-mt-24 gap-6 md:grid-cols-2"
    >
      <section
        class="flex flex-col items-start rounded-2xl border border-border p-6 sm:p-8"
      >
        <Text element="h2" size="title-sm" weight="bold">
          {landingCopy.contribute_build_heading}
        </Text>
        <Text size="base" class="mt-3">
          {landingCopy.contribute_build_description}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {landingCopy.contribute_build_requirements}
        </Text>
        <GradientButton
          href="https://github.com/zkorum/agora/blob/main/CONTRIBUTING.md"
          variant="soft"
        >
          {landingCopy.contribute_guide}
        </GradientButton>
      </section>

      <section
        class="flex flex-col items-start rounded-2xl border border-border p-6 sm:p-8"
      >
        <Text element="h2" size="title-sm" weight="bold">
          {landingCopy.contribute_research_heading}
        </Text>
        <Text size="base" class="mt-3">
          {landingCopy.contribute_research_description}
        </Text>
        <Text size="sm" class="mt-3 mb-6 text-secondary-foreground">
          {landingCopy.contribute_research_request}
        </Text>
        <GradientButton
          href="mailto:hello@zkorum.com?subject=Research%20collaboration%20with%20Agora"
          variant="soft"
        >
          {landingCopy.contribute_research_contact}
        </GradientButton>
      </section>
    </div>

    <section
      id="people"
      aria-labelledby="contribute-people-heading"
      class="mt-12 scroll-mt-24"
    >
      <h2 id="contribute-people-heading" class="text-xl font-bold tracking-title-sm">
        <GradientText>{landingCopy.contribute_people_heading}</GradientText>
      </h2>
      <ul class="mt-8 grid gap-x-10 gap-y-9 md:grid-cols-2">
        {#each featured as person}{#if person}
            <li class="flex flex-col gap-4 sm:flex-row sm:items-start">
              {#if !person.photo}
                <div
                  aria-hidden="true"
                  class="grid size-40 shrink-0 place-items-center rounded-2xl bg-primary-lightest text-3xl font-medium text-primary-dark"
                >
                  {person.name
                    .split(" ")
                    .map((part) => part[0])
                    .join("")}
                </div>
              {:else}
                <div
                  class="size-40 shrink-0 overflow-hidden rounded-2xl bg-primary-lightest"
                >
                  <enhanced:img
                    src={person.photo}
                    alt=""
                    sizes="160px"
                    loading="lazy"
                    class="size-full object-cover object-center"
                  />
                </div>
              {/if}
              <div>
                <h3 class="text-lg font-semibold text-ink-darkest">
                  {person.name}
                </h3>
                <p class="text-sm text-primary-dark">{person.label}</p>
                {#if person.story}<p
                    class="mt-2 text-base text-secondary-foreground"
                  >
                    {person.story}
                  </p>{/if}
                <p class="mt-2 text-base text-secondary-foreground italic">
                  {landingCopy.contribute_people_quote_placeholder}
                </p>
              </div>
            </li>
          {/if}{/each}
      </ul>
      <h2 class="mt-12 text-xl font-semibold tracking-title-sm text-ink-darkest">
        {landingCopy.contribute_people_all}
      </h2>
      <p class="mt-1 text-sm text-secondary-foreground">
        {landingCopy.contribute_people_order}
      </p>
      <ul class="mt-8 grid gap-x-8 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
        {#each people as person (person.name)}
          <li class="text-lg font-medium text-ink-darkest">
            {#if person.href}
              <a
                href={person.href}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex items-center gap-1.5 hover:underline"
              >
                {person.name}
                <span
                  class="icon-[lucide--arrow-up-right] size-4 shrink-0 text-secondary-foreground"
                  aria-hidden="true"
                ></span>
              </a>
            {:else}
              <span>{person.name}</span>
            {/if}
            <p class="mt-1 text-base font-normal text-secondary-foreground">
              {person.label}
            </p>
          </li>
        {/each}
      </ul>
      <p class="mt-10 text-center">
        {landingCopy.contribute_people_invitation}{" "}
        <GradientLink href="#contribute-options" underline
          >{landingCopy.contribute_people_link}</GradientLink
        >
      </p>
    </section>
  </div>
</section>
