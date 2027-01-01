<script lang="ts">
  import photoNicolas from "#lib/assets/team/nicolas.png?enhanced";
  import photoYuting from "#lib/assets/team/yuting.png?enhanced";
  import * as m from "#lib/paraglide/messages.js";
  import { localizeHref } from "#lib/paraglide/runtime.js";
  import { snapshot } from "$app/navigation";
  import SectionHeading from "$ui/landing/section-heading.svelte";
  import ExternalTextLink from "$ui/shared/external-text-link.svelte";
  import GradientLink from "$ui/shared/gradient-link.svelte";
  import GradientText from "$ui/shared/gradient-text.svelte";
  import Text from "$ui/shared/text.svelte";

  const members = [
    {
      id: "yuting",
      photo: photoYuting,
      name: () => m.team_yuting_name(),
      role: () => m.team_yuting_role(),
      profileUrl: "https://www.linkedin.com/in/yuting-jiang-zkorum/",
    },
    {
      id: "nicolas",
      photo: photoNicolas,
      name: () => m.team_nicolas_name(),
      role: () => m.team_nicolas_role(),
      profileUrl: "https://bsky.app/profile/nicobao.dev",
    },
  ];

  const contributorsHref = $derived(localizeHref("/contribute#people"));

  function getContributorsLink() {
    return document.querySelector<HTMLAnchorElement>(
      `#team a[href="${contributorsHref}"]`,
    );
  }

  snapshot({
    id: "landing-team-contributors",
    capture: () => getContributorsLink() === document.activeElement,
    restore: (wasFocused) => {
      if (wasFocused) {
        getContributorsLink()?.focus({ preventScroll: true });
      }
    },
  });
</script>

<section id="team" class="scroll-mt-24">
  <div class="mx-auto max-w-[1120px]">
    <SectionHeading label={m.team_label()} />

    <div
      class="
        flex flex-col items-center justify-center gap-12
        md:flex-row md:items-start
      "
    >
      {#each members as member (member.id)}
        <div class="flex w-full max-w-80 flex-col">
          <div class="relative">
            <enhanced:img
              src={member.photo}
              alt=""
              loading="lazy"
              class="aspect-square w-full rounded-2xl object-cover"
            />
            <div
              class="
                pointer-events-none absolute inset-0 rounded-2xl
                bg-portrait-tint mix-blend-screen
              "
            ></div>
          </div>
          <div class="mt-6 px-6">
            <Text size="lg" weight="medium" element="h3">
              <ExternalTextLink
                href={member.profileUrl}
                class="
                  text-brand-purple transition-opacity
                  hover:opacity-80
                "
              >
                <GradientText class="underline decoration-brand-purple">
                  <bdi>{member.name()}</bdi>
                </GradientText>
              </ExternalTextLink>
            </Text>
            <Text size="base" class="mt-1 text-secondary-foreground">
              {member.role()}
            </Text>
          </div>
        </div>
      {/each}
    </div>
    <div class="mx-auto mt-10 max-w-2xl text-center">
      <Text size="base">{m.team_contributors_intro()}</Text>
      <Text size="base" class="mt-2">
        <GradientLink href={contributorsHref} class="font-medium" underline>
          {m.team_contributors_link()}
        </GradientLink>
      </Text>
    </div>
  </div>
</section>
