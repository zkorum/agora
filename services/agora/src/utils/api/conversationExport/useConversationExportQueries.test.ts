import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import { expect, it, vi } from "vitest";
import { createApp, effectScope, nextTick, ref } from "vue";

import {
  useDeleteExportMutation,
  useExportHistoryQuery,
} from "./useConversationExportQueries";

const viewer = ref({ kind: "viewer", userId: "alice" });
const deleteExport = vi.fn();
const history = [{ exportSlugId: "first" }, { exportSlugId: "second" }];

vi.mock("src/utils/query/viewerScope", () => ({
  useViewerQueryScope: () => viewer,
}));
vi.mock("./conversationExport", () => ({
  useBackendConversationExportApi: () => ({
    fetchExportHistory: () => Promise.resolve(history),
    deleteExport,
  }),
}));

it("filters stale history only for the viewer who confirmed deletion", async () => {
  const client = new QueryClient();
  const app = createApp({});
  app.use(VueQueryPlugin, { queryClient: client });
  const scope = effectScope();
  try {
    await app.runWithContext(() =>
      scope.run(async () => {
        const conversationSlugId = "conversation";
        const query = useExportHistoryQuery({ conversationSlugId });
        const mutation = useDeleteExportMutation();
        const request = { conversationSlugId, exportSlugId: "first" };
        await query.refetch();
        deleteExport.mockRejectedValueOnce(new Error("offline"));
        await expect(mutation.mutateAsync(request)).rejects.toThrow("offline");
        expect(query.data.value).toEqual(history);
        await mutation.mutateAsync(request);
        expect(query.data.value).toEqual([history[1]]);
        await query.refetch();
        expect(query.data.value).toEqual([history[1]]);
        viewer.value = { kind: "viewer", userId: "bob" };
        await nextTick();
        await query.refetch();
        expect(query.data.value).toEqual(history);
      })
    );
  } finally {
    scope.stop();
    client.clear();
    client.unmount();
  }
});
