<script lang="ts">
  import * as m from "#lib/paraglide/messages.js";
  import LiteYoutube from "$components/shared/lite-youtube.svelte";
</script>

<section>
  <div class="mx-auto max-w-[1120px]">
    <div class="aspect-video overflow-hidden rounded-2xl">
      <LiteYoutube
        videoid="FHpcdHiyCXw"
        videotitle={m.video_title()}
        poster="/images/resources/ethprague-broad-listening.jpg"
      />
    </div>
  </div>
</section>
