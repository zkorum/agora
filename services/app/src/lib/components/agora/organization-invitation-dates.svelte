<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { formatExactTime } from "$logic/shared/relative-time.js";

  let { createdAt, expiresAt }: { createdAt: number; expiresAt: number } =
    $props();
  const locale = $derived(getLocale());
</script>

{#snippet date(label: string, timestamp: number)}
  <div class="flex flex-wrap items-baseline gap-x-1.5">
    <dt class="font-medium">{label}</dt>
    <dd>
      <time datetime={new Date(timestamp).toISOString()}>
        {formatExactTime({ timestamp, locale })}
      </time>
    </dd>
  </div>
{/snippet}

<dl
  class="
    grid gap-x-4 gap-y-1 text-sm text-ink-light
    sm:flex sm:flex-wrap
  "
>
  {@render date(m.org_invitation_sent(), createdAt)}
  {@render date(m.org_invitation_expires(), expiresAt)}
</dl>
