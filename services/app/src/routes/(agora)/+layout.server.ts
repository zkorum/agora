import { readPublicDocument } from "$server/read-public-document.js";

import type { LayoutServerLoad } from "./$types.js";

export const load: LayoutServerLoad = async (event) => {
  // Only the first HTML document needs server data. Don't register URL or
  // parameter dependencies that would block later navigations on __data.json.
  if (event.isDataRequest) return { document: undefined };
  const document = await event.untrack(() => readPublicDocument(event));
  event.locals.publicDocument = !!document?.seo;
  event.locals.documentStatus = document?.status;
  return { document };
};
