import { tick } from "svelte";

// These collections render links in lists or tables, not feed articles.
export async function loadMoreLinks({
  event,
  load,
}: {
  event: MouseEvent;
  load: () => Promise<unknown>;
}) {
  const button = event.currentTarget;
  const collection =
    button instanceof HTMLElement
      ? button.closest("section, [data-paged-links]")
      : null;
  const links = collection?.getElementsByTagName("a");
  const firstNew = links?.length ?? 0;
  await load();
  await tick();
  if (
    collection?.isConnected &&
    (document.activeElement === button ||
      document.activeElement === document.body)
  )
    links?.item(firstNew)?.focus();
}
