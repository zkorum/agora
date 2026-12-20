<script module lang="ts">
  import imgBlockchainHR from "#lib/assets/partners/blockchain-for-human-rights.png?enhanced";
  import imgBpifrance from "#lib/assets/partners/bpifrance.png?enhanced";
  import imgDevconnect from "#lib/assets/partners/devconnect.jpg?enhanced";
  import imgEu from "#lib/assets/partners/eu.png?enhanced";
  import imgFrance2030 from "#lib/assets/partners/france2030.png?enhanced";
  import imgFrenchTech from "#lib/assets/partners/ft_blanc.png?enhanced";
  import imgGcc from "#lib/assets/partners/gcc.png?enhanced";
  import imgNgi from "#lib/assets/partners/ngi.png?enhanced";
  import imgRarimo from "#lib/assets/partners/rarimo.png?enhanced";
  import imgSaveMyIdentity from "#lib/assets/partners/save-my-identity.png?enhanced";
  import imgStationf from "#lib/assets/partners/stationf.png?enhanced";
  import imgTechSocialCohesion from "#lib/assets/partners/techandsocialcohesion.png?enhanced";
  import imgUnesco from "#lib/assets/partners/unesco.png?enhanced";
  import imgVillededemain from "#lib/assets/partners/villededemain.png?enhanced";
  import * as m from "#lib/paraglide/messages.js";
  import { newTabTarget } from "$ui/shared/link-target.js";
  import Text from "$ui/shared/text.svelte";

  const partners = [
    {
      src: imgVillededemain,
      alt: "Ville de Demain",
      href: "https://www.ville-demain.com/",
    },
    {
      src: imgEu,
      alt: "European Union",
      href: "https://research-and-innovation.ec.europa.eu/funding/funding-opportunities/funding-programmes-and-open-calls/horizon-europe_en",
    },
    {
      src: imgSaveMyIdentity,
      alt: "Save My Identity",
      href: "https://savemyidentity.org/",
    },
    {
      src: imgRarimo,
      alt: "Rarimo",
      href: "https://rarimo.com/",
    },
    {
      src: imgBlockchainHR,
      alt: "Blockchain for Human Rights",
      href: "https://bchain4hr.com/",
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
  ];
</script>

<section class="w-full px-6 py-12">
  <Text size="sm" class="mb-8 text-center text-muted-foreground">
    {m.partners_intro()}
  </Text>

  <ul
    class="
      mx-auto flex max-w-280 flex-wrap items-center justify-center gap-8
      sm:gap-12
    "
  >
    {#each partners as partner (partner.href)}
      <li class="max-w-full">
        <a
          href={partner.href}
          target={newTabTarget()}
          rel="external noopener noreferrer"
          aria-label={partner.alt}
          class="
            block rounded-sm
            focus-visible:outline-2 focus-visible:outline-offset-2
            focus-visible:outline-primary-base
          "
        >
          <enhanced:img
            src={partner.src}
            alt=""
            loading="lazy"
            class="
              h-12 w-auto object-contain opacity-70 grayscale transition-all
              hover:opacity-100 hover:grayscale-0
              sm:h-10
            "
          />
        </a>
      </li>
    {/each}
  </ul>
</section>
