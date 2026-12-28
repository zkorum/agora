<script lang="ts">
  import imgBpifrance from "#lib/assets/partners/bpifrance.png?enhanced";
  import imgDevconnect from "#lib/assets/partners/devconnect.jpg?enhanced";
  import imgEu from "#lib/assets/partners/eu.png?enhanced";
  import imgFrance2030 from "#lib/assets/partners/france2030.png?enhanced";
  import imgFrenchTech from "#lib/assets/partners/ft_blanc.png?enhanced";
  import imgGcc from "#lib/assets/partners/gcc.png?enhanced";
  import imgLyfeCatalyst from "#lib/assets/partners/lyfe-catalyst.png?enhanced";
  import imgNgi from "#lib/assets/partners/ngi.png?enhanced";
  import imgRarimo from "#lib/assets/partners/rarimo.png?enhanced";
  import imgStationf from "#lib/assets/partners/stationf.png?enhanced";
  import imgTechSocialCohesion from "#lib/assets/partners/techandsocialcohesion.png?enhanced";
  import imgTournesol from "#lib/assets/partners/tournesol.png?enhanced";
  import imgUnesco from "#lib/assets/partners/unesco.png?enhanced";
  import * as m from "#lib/paraglide/messages.js";
  import SectionHeading from "$ui/landing/section-heading.svelte";

  const partners = [
    {
      src: imgEu,
      alt: "European Union",
      href: "https://research-and-innovation.ec.europa.eu/funding/funding-opportunities/funding-programmes-and-open-calls/horizon-europe_en",
    },
    { src: imgNgi, alt: "NGI", href: "https://ngi.eu/" },
    {
      src: imgFrance2030,
      alt: "France 2030",
      href: "https://www.info.gouv.fr/grand-dossier/france-2030",
    },
    {
      src: imgFrenchTech,
      alt: "French Tech",
      href: "https://www.frenchtech-grandparis.com/",
    },
    {
      src: imgStationf,
      alt: "Station F",
      href: "https://stationf.co/",
    },
    {
      src: imgBpifrance,
      alt: "Bpifrance",
      href: "https://www.bpifrance.fr/",
    },
    {
      src: imgUnesco,
      alt: "UNESCO",
      href: "https://www.unesco.org/",
    },
    {
      src: imgGcc,
      alt: "GCC",
      href: "https://www.gccofficial.org/",
    },
    {
      src: imgDevconnect,
      alt: "Devconnect",
      href: "https://devconnect.org/",
    },
    {
      src: imgTechSocialCohesion,
      alt: "Council on Technology and Social Cohesion",
      href: "https://www.techandsocialcohesion.org/",
    },
    { src: imgTournesol, alt: "Tournesol", href: "https://tournesol.app/" },
    {
      src: imgLyfeCatalyst,
      alt: "Lyfe Catalyst",
      href: "https://lyfe-catalyst.org/",
    },
    { src: imgRarimo, alt: "Rarimo", href: "https://rarimo.com/" },
  ];
</script>

<section
  id="partners"
  class="
    scroll-mt-24 px-4 py-20
    sm:px-8
  "
>
  <div class="mx-auto max-w-280">
    <SectionHeading label={m.partners_intro()} class="mb-8 text-center" />

    <div
      class="
        flex flex-wrap items-center justify-center gap-6
        sm:gap-10
      "
    >
      {#each partners as partner (partner.alt)}
        <a
          href={partner.href}
          aria-label={partner.alt}
          target="_blank"
          rel="external noopener noreferrer"
          class="
            group grid min-h-11 place-items-center rounded-md
            focus-visible:outline-2 focus-visible:outline-offset-4
            focus-visible:outline-primary-base
          "
        >
          <enhanced:img
            src={partner.src}
            alt=""
            class="
              h-10 w-auto max-w-32 object-contain opacity-70 grayscale
              group-hover:opacity-100 group-hover:grayscale-0
              group-focus-visible:opacity-100 group-focus-visible:grayscale-0
              motion-safe:transition-[opacity,filter]
            "
          />
        </a>
      {/each}
    </div>
  </div>
</section>
