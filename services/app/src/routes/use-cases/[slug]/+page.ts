import { error, redirect } from "@sveltejs/kit";

import * as m from "#lib/paraglide/messages.js";
import { localizeHref } from "#lib/paraglide/runtime.js";
import { jpegPreview } from "#lib/seo.js";
import { useCases } from "$components/landing/use-case-content.js";

import type { EntryGenerator, PageLoad } from "./$types.js";

export const prerender = true;

export const entries: EntryGenerator = () => [
  ...useCases.map(({ slug }) => ({ slug })),
  { slug: "public-consultations" },
  { slug: "policymaking" },
];

export const load: PageLoad = ({ params }) => {
  if (params.slug === "public-consultations") {
    redirect(308, localizeHref("/use-cases/civic-engagement"));
  }
  if (params.slug === "policymaking") {
    redirect(308, localizeHref("/use-cases/policy-and-research"));
  }

  const useCase = useCases.find(({ slug }) => slug === params.slug);
  if (!useCase) error(404);

  const label = useCase.label();
  return {
    useCase,
    seo: {
      canonicalPath: `/use-cases/${useCase.slug}`,
      title: `${label} · ${m.brand_name()}`,
      socialTitle: label,
      ...jpegPreview({
        path: `/share/resources/${useCase.slug}.jpg`,
        alt: label,
      }),
      description: useCase.description(),
      ogType: "website",
    },
  };
};
