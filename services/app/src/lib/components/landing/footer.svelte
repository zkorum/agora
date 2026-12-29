<script lang="ts">
  import agoraIcon from "#lib/assets/agora-icon.svg";
  import agoraText from "#lib/assets/agora-text.svg";
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale, localizeHref } from "#lib/paraglide/runtime.js";
  import {
    comparisonMessages,
    comparisonPath,
  } from "$components/landing/faq-comparison-content.js";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import SocialIcons from "$ui/shared/social-icons.svelte";
  import Text from "$ui/shared/text.svelte";

  interface Props {
    showFunding?: boolean;
  }

  let { showFunding = true }: Props = $props();
</script>

<footer
  class="
    px-4 pb-8
    sm:px-8
  "
>
  <div
    class="
      relative mx-auto min-h-[236px] max-w-[1376px] overflow-hidden rounded-3xl
    "
  >
    <enhanced:img
      src="#lib/assets/hero-bg-base.png"
      alt=""
      loading="lazy"
      sizes="min(1376px, 100vw)"
      class="absolute inset-0 size-full rounded-3xl object-cover"
    />
    <div
      class="
        absolute top-0 left-0 h-[1159px] w-[1739px] scale-y-[-1] rotate-180
      "
    >
      <enhanced:img
        src="#lib/assets/hero-overlay.png"
        alt=""
        loading="lazy"
        class="size-full object-cover"
      />
    </div>
    <div
      class="
        relative z-10 flex flex-col p-4
        sm:p-8
      "
    >
      <a href={localizeHref("/")} class="flex shrink-0 items-center gap-3">
        <img src={agoraIcon} alt="" loading="lazy" class="h-[29px] w-auto" />
        <img
          src={agoraText}
          alt="Agora"
          loading="lazy"
          class="h-[25px] w-auto"
        />
      </a>

      <!-- Social icons -->
      <div class="mt-[30px]">
        <SocialIcons />
      </div>

      <Text size="sm" weight="medium" element="span" class="mt-4 wrap-anywhere">
        <GradientLink href={localizeHref(comparisonPath)} underline>
          {comparisonMessages[getLocale()].title}
        </GradientLink>
      </Text>

      <Text size="sm" weight="medium" class="mt-4">
        {m.footer_copyright()}
      </Text>

      <Text size="sm" weight="medium" element="span" class="mt-2">
        <GradientLink href={localizeHref("/legal")} underline>
          {m.legal_and_privacy()}
        </GradientLink>
      </Text>

      {#if showFunding}
        <!-- EU Funding Acknowledgement -->
        <Text size="xs" class="mt-4 max-w-md text-muted-foreground">
          {#each m.footer_eu_funding.parts() as part, i (i)}
            {#if part.type === "text"}
              {part.value}
            {:else if part.type === "markup-standalone" && part.name === "trustchain"}
              <ExternalTextLink
                href="https://trustchain.ngi.eu/"
                class="
                  underline transition-opacity
                  hover:opacity-70
                "
              >
                NGI TRUSTCHAIN
              </ExternalTextLink>
            {:else if part.type === "markup-standalone" && part.name === "sargasso"}
              <ExternalTextLink
                href="https://ngisargasso.eu/"
                class="
                  underline transition-opacity
                  hover:opacity-70
                "
              >
                NGI SARGASSO
              </ExternalTextLink>
            {/if}
          {/each}
        </Text>
      {/if}
    </div>
  </div>
</footer>
