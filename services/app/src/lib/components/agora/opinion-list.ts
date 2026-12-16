/** Keep the first page's order. An off-page target stays at the top even
 * when Load more reaches its normal position. */
export function opinionList<Item>({
  pages,
  key,
  target,
}: {
  pages: readonly { items: readonly Item[] }[];
  key: (item: Item) => string | undefined;
  target: Item | undefined;
}) {
  const items = new Map<string, Item>();
  const slug = target && key(target);
  if (target && slug && !pages[0]?.items.some((item) => key(item) === slug))
    items.set(slug, target);
  for (const page of pages) {
    for (const item of page.items) {
      const id = key(item);
      if (id) items.set(id, item);
    }
  }
  return items;
}
