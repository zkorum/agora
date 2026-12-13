import { redirect } from "@sveltejs/kit";

import { localizeHref } from "#lib/paraglide/runtime.js";

import type { PageLoad } from "./$types.js";

export const load: PageLoad = ({ url }) => {
  redirect(307, localizeHref(`/manage${url.search}`));
};
