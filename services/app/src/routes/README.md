# routes/

SvelteKit file-based routing. URL structure maps to folder structure.

## Structure

```
routes/
  +page.svelte        # Landing page (/)
  activity-preview/   # Isolated frame opened by a facilitator draft editor
  (agora)/           # Product layout group (no URL prefix)
    home/, projects/ # Localized redirects to /manage
    explore/         # Public directories and search
    organizations/   # Organization management
    invitations/     # Membership and ownership invitations
    history/, notifications/
    project/[projectAddress]/ # Participant project (listed slug or invitation)
      conversation/[conversationSlugId]/ # Activity under a public project slug
    conversation/[conversationSlugId]/ # Standalone participant activity
    manage/          # Project list
      project/[projectManagementSlugId]/ # Facilitator project and email updates
      draft/[draftSlugId]/ # Draft editor
      conversation/[conversationSlugId]/ # Published activity management
  resources/          # Resources (/resources)
  blog/               # Legacy redirects to resources
```

## Rules

- Routes should be simple - just compose components from `$components/`
- Business logic belongs in components, not routes
- Routes import their feature's components from `$components/`
- Landing and resource pages prerender at build time. Application routes use
  SSR followed by client navigation. Use request-scoped `fetch` for public
  server reads; load private data after hydration.
- Declare identity requirements in route data. The layout preserves the
  requested address during sign-in. Fastify enforces access to private data.

## Sharing

Share feature compositions in `$components/` and presentation in `$ui/`.
