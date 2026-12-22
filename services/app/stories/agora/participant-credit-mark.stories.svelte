<script module lang="ts">
  import { defineMeta } from "@storybook/addon-svelte-csf";

  import ParticipantCreditMark from "$components/agora/participant-credit-mark.svelte";

  import sheeosLogo from "../../static/images/partners/sheeos.png";
  import agoraLogo from "../../static/images/small_logo_agora.png";

  const { Story } = defineMeta({
    title: "Agora/Participant credit mark",
    component: ParticipantCreditMark,
    parameters: { controls: { disable: true } },
  });
  const sizes = ["compact", "summary", "default", "detail", "tile"] as const;
  const examples = [
    { label: "Wide", credit: { name: "SheEOs", image: sheeosLogo } },
    { label: "Square", credit: { name: "Agora", image: agoraLogo } },
    { label: "Initials", credit: { name: "River Council" } },
  ];
</script>

<Story name="Logo sizes" asChild>
  <div class="@container/credits w-full overflow-x-auto">
    <table class="border-separate border-spacing-4 text-center text-sm">
      <thead>
        <tr>
          <th scope="col">Size</th>
          {#each examples as { label } (label)}
            <th scope="col">{label}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each sizes as size (size)}
          <tr>
            <th scope="row" class="text-start">{size}</th>
            {#each examples as { label, credit } (label)}
              <td><ParticipantCreditMark {credit} {size} /></td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</Story>
