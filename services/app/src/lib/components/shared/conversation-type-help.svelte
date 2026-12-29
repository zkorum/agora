<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import { getTextDirection } from "#lib/paraglide/runtime.js";
  import HelpDialog from "$ui/shared/help-dialog.svelte";

  import ConversationTypeGuide from "./conversation-type-guide.svelte";
</script>

<HelpDialog
  title={m.conversation_guide_title()}
  dir={getTextDirection()}
  showMobileTriggerLabel
>
  <ConversationTypeGuide />
</HelpDialog>
