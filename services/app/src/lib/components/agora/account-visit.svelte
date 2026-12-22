<script lang="ts">
  import { useQueryClient } from "@tanstack/svelte-query";
  import { onMount } from "svelte";

  import { postApiV1ParticipantHistoryRecord } from "#lib/api/generated/sdk.gen.js";
  import type { PostApiV1ParticipantHistoryRecordData } from "#lib/api/generated/types.gen.js";
  import { getWorkspaceProjects } from "$state/agora/workspace-projects.svelte.js";

  import { getProjectManagementSession } from "./project-management-session.js";
  let { target }: { target: PostApiV1ParticipantHistoryRecordData["body"] } =
    $props();
  const session = getProjectManagementSession();
  const workspace = getWorkspaceProjects();
  const cache = useQueryClient();
  async function record() {
    const { userId, client } = session;
    const visit = target;
    if (
      !client ||
      !userId ||
      !workspace.participationHistory.claimAccountVisit(
        visit.kind === "project" ? visit.projectIdentity : undefined,
      )
    )
      return;
    try {
      const { data } = await postApiV1ParticipantHistoryRecord({
        client,
        body: visit,
        throwOnError: true,
      });
      if (!data.confirmed || session.userId !== userId) return;
      if (visit.kind === "activity") {
        const navigation = {
          queryKey: ["participant-project-navigation", userId],
        };
        await cache.cancelQueries(navigation);
        if (session.userId !== userId) return;
        void cache.invalidateQueries(navigation);
      }
      await cache.invalidateQueries({
        queryKey: ["participant-history", userId],
      });
      if (session.userId !== userId) return;
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("participant-history");
        channel.postMessage("refresh");
        channel.close();
      }
    } catch {
      return;
    }
  }
  onMount(() => {
    void record();
  });
</script>
