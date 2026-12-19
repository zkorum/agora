<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import ErrorState from "$ui/shared/error-state.svelte";

  import { manageHref } from "./management-navigation.js";
</script>

<div role="status">
  <ErrorState
    missing
    title={m.management_unavailable_title()}
    description={m.management_unavailable_description()}
    href={manageHref()}
    label={m.management_go_to_projects()}
  />
</div>
