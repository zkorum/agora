# routes/

SvelteKit file-based routing. URL structure maps to folder structure.

## Structure

```
routes/
  +page.svelte        # Landing page (/)
  activity-preview/   # Isolated frame for draft and published activity editors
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
      project/[projectSlugId]/ # Facilitator project and email updates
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

## Back and Forward

- Push a history entry for a distinct destination or submitted search.
  Replace incremental filter changes. Give links localized destinations
  that work on direct entry, reload and opening in a new tab.
- Use the app's Back link to retrace a known same-tab visit so browser
  Forward still works. Use [workspace history](../lib/components/agora/workspace-history.ts)
  and evidence from the current flow. `history.length` and the account's
  History list cannot identify the previous entry. Without evidence, replace
  the current entry with the route's safe localized fallback.
- Restore the returning entry's filters, loaded rows, scroll position and
  keyboard opener when still authorized. Keep private invitation links,
  credentials and unsent input out of `history.state`.
- Follow the [dialog history rules](../lib/ui/README.md#moving-between-dialog-views).
  When an editor guards navigation, staying or failing to save preserves
  the URL and edits. After save or discard, resume the intended navigation
  once. Forward must never repeat a submission.

Examples: [participant History](../../tests/participation-history.test.ts)
and [filtered Projects](../../tests/session-recovery.test.ts).

## Sharing

Share feature compositions in `$components/` and presentation in `$ui/`.
