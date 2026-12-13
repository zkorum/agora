<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import Button from "$ui/shared/button.svelte";

  import {
    getStatementRemoval,
    type RemovalReview,
  } from "./statement-removal.js";

  let { body, content, removed }: Omit<RemovalReview, "trigger"> = $props();
  const review = getStatementRemoval();
</script>

<Button
  variant="quiet"
  size="control"
  onclick={(event: MouseEvent & { currentTarget: HTMLElement }) => {
    event.stopPropagation();
    review({ body, content, removed, trigger: event.currentTarget });
  }}>{m.authoring_delete_statement()}</Button
>
