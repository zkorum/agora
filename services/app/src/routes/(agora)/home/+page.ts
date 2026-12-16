import { redirect } from "@sveltejs/kit";

import { manageHref } from "$components/agora/management-navigation.js";

import type { PageLoad } from "./$types.js";

export const load: PageLoad = ({ url }) => {
  redirect(307, `${manageHref()}${url.search}`);
};
