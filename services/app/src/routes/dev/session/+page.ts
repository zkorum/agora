import { error } from "@sveltejs/kit";

import { dev } from "$app/env";

import type { PageLoad } from "./$types.js";

export const prerender = false;

export const load: PageLoad = () => {
  if (!dev) error(404, "Not found");

  return {
    seo: {
      title: "Session | Agora development",
      description: "Check this browser’s device login status.",
      ogType: "website",
    },
  };
};
