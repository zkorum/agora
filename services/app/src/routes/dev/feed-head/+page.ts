import { error } from "@sveltejs/kit";

import { dev } from "$app/env";

import type { PageLoad } from "./$types.js";

export const prerender = false;

export const load: PageLoad = () => {
  if (!dev) error(404, "Not found");

  return {
    seo: {
      title: "Feed head | Agora development",
      description: "Inspect the newest conversations in the anonymous feed.",
      ogType: "website",
    },
  };
};
