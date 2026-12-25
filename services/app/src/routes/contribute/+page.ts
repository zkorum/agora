import { landingCopy } from "$components/landing/landing-copy.js";


import type { PageLoad } from "./$types.js";

export const prerender = true;

export const load: PageLoad = () => ({
  seo: {
    title: landingCopy.contribute_heading,
    description: landingCopy.contribute_intro,
    ogType: "website",
  },
});
