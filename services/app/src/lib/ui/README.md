# ui/

Design system - styled wrappers around Bits UI with Tailwind.

## Structure

```
ui/
  agora/        # Controlled application views
  shared/       # Core design system (Button, Input, Dialog, Icons)
  landing/      # Landing-specific UI (if needed)
```

## Rules

- Wraps Bits UI primitives with project styling
- No business logic - only presentation
- Internal UI state is OK (open/closed, hover, focus)
- If swapping Bits UI for another library, only this folder changes
- Pass counts as numbers. At display time use [`formatAmount`](../logic/shared/format-amount.ts)
  for compact summaries and badges (e.g. `1.8K` in English), or `formatExactAmount`
  for live character counters and validation messages where every digit matters.

## Sharing

Use [`NavigationIcon`](agora/navigation-icon.svelte) for the workspace sidebar
and account menu. It preserves the SVG dimensions and handles directional
icons in right-to-left layouts.

Use [`signInEntry(isGuest)`](agora/sign-in-entry.ts) for buttons, menu items
and titles that open sign-in. Read guest status from the confirmed session:
both visitors and guests lack a signed-in user ID. The dialog uses the same
label and shows the returned hint to guests.

**Usually starts in `shared/`** - design system components are inherently reusable.
Landing-specific UI belongs in `landing/` only when it would not be useful elsewhere.

For a content byline, use [`agora/content-author.svelte`](agora/content-author.svelte).
Pass `{ username }` for a public author, or `{ name }` for a label that should
only show initials (such as an anonymous participant). Add `timestamp` in epoch
milliseconds for relative time and a localized exact-date tooltip. Callers need
no clock, avatar URL, or preformatted date. Omit the byline if authorship is
unavailable; keep organization logos in `organization-identity.svelte`.
For statements, use [`agora/statement-identity.svelte`](agora/statement-identity.svelte).
Pass the authorized `identity`. A seed without public credit or a timestamp
uses the seed avatar and translated label.

## Responsive styling and tokens

- Use Tailwind's `md` and `lg` viewport breakpoints for the workspace shell.
  Below `md` use the drawer; from `md` to `lg` default to the collapsed rail;
  from `lg` default to the expanded sidebar. The toggle stays available in both
  desktop layouts. Prefer container queries when a component adapts to its own
  available space rather than the viewport.
- Use the shared palette in `src/app.css` and Tailwind's spacing and radius
  scales. Keep genuinely component-specific geometry local.
- Text inherits Albert Sans. `text-title-xs`, `text-title-sm`, `text-title-md`,
  and `text-title-lg` are 20, 24, 32, and 48px. Use `text-panel-title` for
  facilitator sections (18px on mobile, 24px from `md`). Participant project
  and activity headings give narrow titles the full row. Keep the subscription
  bell and more-actions menu together in `titleAction`, following the activity
  status where present. Use `aspect-project-banner` for photos and previews.
- Live ballots and Preview share [OpinionCardBody](agora/opinion-card-body.svelte)
  for Mapping and [PrioritizationItemContent](agora/prioritization-item-content.svelte)
  for prioritization. Use `text-statement-vote` for full readers (18–20px),
  `text-statement` for compact result and management rows, and `text-xs` for dates.
  Gathering uses ordinary form and answer text.
- Ballot statements use 20px type with 1.5 line height at the default font size.
  `compact-ballot` (width below 48rem **or** height at most 32rem) switches
  Mapping and Pairwise to 1rem and Best–worst and QV to 0.9375rem with snug
  leading. The compact previews are five, four, two and three lines respectively
  when the columns fit. Very narrow best–worst rows stack their choices to
  accommodate enlarged text. `ExpandableText` takes its collapsed
  line count from `--preview-lines` or the `lines` prop; neither limits expanded
  content or the full statement reader. Keep the statement
  darker than its attribution; when voting is unavailable, dim the controls
  rather than the text people can still read.
- Use [AnalysisReportLayout](agora/analysis-report-layout.svelte) for the
  report navigation and sections. It owns the gap below navigation (1rem,
  or 1.25rem when the report is at least 34rem wide) and the 1.5rem between
  sections. Use [PrioritizationRankingRow](agora/prioritization-ranking-row.svelte)
  for Personal and Community rankings, with two-line excerpts in summaries.
- ESLint checks Svelte components and stories for arbitrary viewport breakpoints and
  literal color utilities. Use Tailwind variants for complex layout and
  descendant selectors for third-party markup. New scoped CSS blocks and
  inline styles fail `app-policy/use-design-system`; bind a CSS custom property
  for a runtime value and consume it in a utility.

## Loading and notifications

- Use one `shared/refresh-button.svelte` per refreshable page. It listens for
  pulls at the top of `main` and keeps the floating spinner there until the
  read completes. The button shows its own spinner for direct activation.
  Below `md` it stays accessible to screen readers and appears on keyboard
  focus. Keep local Retry actions available at every width.
- Compose `shared/skeleton.svelte` into the shape of unavailable content on
  first load. Reserve the space the real content will occupy. Keep cached
  content visible during refresh rather than replacing it with a skeleton.
- When the layout itself is unknown (for example, sign-in, empty state or
  project list on `/manage`), render the stable heading and a centered
  `LoadingStatus` from the first server render. Keep the same user-facing
  label through session discovery and the first read. On later client-side
  visits, delay the indicator by 200 ms to avoid a flash on fast reads.
  Show the empty state only after a successful read confirms it.
- During a slow internal path change, the root layout keeps the current page
  visible and shows the navigation variant of `LoadingStatus` after 200 ms.
  Landing links into the workspace show immediate feedback in the activated
  button and omit the page-level indicator.
  Same-page filters and fragments use local feedback. Respect reduced motion
  for scrolling as well as animation.
- Use `shared/loading-status.svelte` for a short check with a localized label
  next to the affected field or section. Use `shared/spinner.svelte` directly
  only when the surrounding control or status already provides the label.
  Give each loading region a single accessible status. Skeletons and spinners
  are decorative and respect reduced motion. Show a percentage only when
  progress is measurable.
- Set `loading` on the `Button` that started a save, retry or other request.
  Disable conflicting actions separately. Ordinary loading buttons retain
  focus and block repeat activation; submit and reset use native disabling.
  An unstyled button places its own spinner. Keep option discovery separate
  from submission: let people select and dismiss while choices load.
  Use `showReadRetry(query)` to keep Retry mounted when a failed first read
  returns to pending. Use the query's error directly for access decisions.
  For `InfiniteScroll`, pass `isFetching` as `busy` to prevent overlapping
  reads and `isFetchingNextPage` as `loadingMore` to show paging feedback.
- Mount one `shared/toaster.svelte` in the workspace and emit through
  `shared/toast.ts`. Use a toast for meaningful feedback that otherwise has
  no visible result. Keep form errors next to the action and do not repeat
  confirmations already shown by navigation or a dialog.

## Workspace dialog actions

Use `Dialog` with `variant="participant-action"` for responsive detail sheets.
Keep invitation notices visible when sharing. Restore focus to the trigger
on dismissal.

Anchored popups opened by touch consume the first outside tap; a second tap
can activate the page underneath. This follows the opening pointer, not viewport
width. In the popup portal, put `shared/anchored-popup-overlay.svelte` before
the content, one layer below it. It uses [Bits UI’s Popover.Overlay](https://bits-ui.com/docs/components/popover#overlay-component)
for popovers and a transparent hit surface for DropdownMenu, Select and Combobox.
Only the editable combobox control needs a hole in the surface. Let Bits handle
dismissal, Escape and focus; do not cancel `onInteractOutside` or intercept page
clicks. Modal dialogs and sheets keep their own overlays.

Use the shared `Button` with `size="control"` for routine create, save, and
cancel actions. Use the shared `Dialog` action footer insets rather than padding
individual buttons or assigning them fixed widths.

### Moving between dialog views

- **Successive views share one dialog.** Use `internal` on a child `Dialog` or
  `EditorDialog`. It reuses the enclosing dialog's overlay and focus scope on
  mobile and desktop, and works standalone when opened directly. Keep the
  same dialog mounted through loading, retry, and success, as in the linked
  activity picker. Header Back names the parent view; it
  returns focus to the row that opened the detail, or a suitable fallback if
  the row is gone. Close dismisses the whole dialog. Completing a preview can
  offer that same return action without opening another sheet.
- **Workspace views can use the opener's dialog.** If the view must live
  outside the editor, use `createDialogHostContext` to register the opener's
  dialog while mounted. Pass its `host` to the internal view. Use
  `internal="routed"` when the URL already owns that step, as in AI usage.
- **A sequence of questions uses form navigation.** Keep Back and Next in
  the dialog footer so they stay visible while the answers scroll. Show
  progress above the questions. Editing a single answer uses Cancel and Save,
  with header Back returning to My answers.
- **An unsaved-changes decision pauses navigation.** `EditorDecisionDialog`
  uses `internal="decision"` to keep the editor mounted without adding a
  history entry. Back, Escape and Close return to editing. Let
  `editor-dialog.svelte` replay an attempted navigation after save or discard.

Choose browser history separately from presentation. An anchored menu on
desktop can become a sheet on mobile without becoming a new destination.
Use a shallow entry when browser Back should dismiss a visit and reveal the
same underlying page. The route or feature owns a typed `App.PageState` marker;
keep inputs, practice votes and survey answers out of history. An internal
step such as a survey question need not create another entry. Use a URL when
a user should be able to open the destination directly or reload into it.
Keep routing out of `shared/dialog.svelte`.

### Help me choose

Project and activity settings use [the same participation field](../components/agora/participation-mode-field.svelte).
Its guide compares the four modes in the order shown in the select.
Activity settings also let facilitators inherit the project default.

Use `shared/help-dialog.svelte` for the comparison.
The feature supplies the comparison content. In a single-view guide the dialog
keeps the localized acknowledgment visible below the scrollable body.
Dismissing help returns users to their current choice without saving it.
Use `shared/help-comparison-card.svelte` for each option. It places the icon
beside the heading and the explanation below. Activity methods can add a local,
interactive example.
For Mapping, render the same list, one-at-a-time view and vote controls as the
participant preview. When two examples cannot fit side by side in the dialog,
use the shared tabs to show one full-width example rather than stacking lists.
Keep example votes and position until the dialog closes, including when
switching tabs or resizing. Trying an example never submits a vote or changes
the draft’s display setting.

The Prioritizing guide opens with three method descriptions and marks the method
currently selected in Setup. Each row opens the participant ballot on its own,
full-screen on mobile. Back returns to the method list and keeps practice votes
until the guide closes. Finishing an example offers a return to the method
list. Browser Back dismisses the whole guide to Setup. Forward or a reload
of the open guide shows the list again with no practice votes. Choosing a
method for the activity happens in Setup.

## Rich text

Use `shared/rich-text-editor.svelte` for supported HTML documents (including
Prioritizing items), not plain-text titles. It loads Tiptap on the client and shares its formatting controls between
the roomy inline toolbar and the compact selection bubble. Use the
`agora-rich-text` utility for matching content typography; it does not sanitize
HTML. The feature that owns the field validates the HTML and renders only
sanitized output.

## Selection controls

Use `CollectionToolbar` for a searchable list with a layout switch. Pass one
`collectionFilter` per independent criterion, with the unfiltered choice first.
The list owns the selected values and applies changes immediately. For lists
with custom controls such as sorting, place `CollectionFilters` in a wrapping
flex row. Both versions show removable chips for active criteria.

Use `Tabs` for separate content panels. Keep frequently switched queues with
counts visible using `SegmentedControl` with `appearance="underline"`. Use
the neutral pill for mode switches and the list appearance for radio choices.

Use `shared/setting-row.svelte` for a labelled on/off setting with explanatory
text. The whole row is one switch, including the icon and padding. Do not add
a click handler around it: pointer and keyboard input should toggle the same
control exactly once. Disabled rows remain readable but cannot change.

Use `shared/selection-card.svelte` for an immediate action button or a native radio choice with a
rich heading and description. The card owns the input and its accessible
name and description. Use the same `name` within a group and keep the
`fieldset`, layout, and selected value in the owning component. Pass
`checked` and `onselect` to each card, and don't put interactive content
in its heading or description. Activity methods use the same visible radio and
selection colors as the project activity picker.

### Form labels

Use `field-label.svelte` inside an associated label for the shared required `*`
convention. Optional labels have no suffix. `Field` derives its marker from the
active native input/textarea's `required`; Select and Combobox derive it from
`rootProps.required`. The decorative marker is hidden from assistive technology;
the control's native required/ARIA semantics remain authoritative.

### Local image selection

`shared/image-picker.svelte` is a controlled `File | undefined` picker with
choose/replace/remove actions, native keyboard/file selection, format/size
feedback and a temporary local preview. It checks whether a candidate can be
decoded before replacing the current file. Both candidate decoding and the
preview attachment revoke their temporary object URLs when no longer needed.

It never uploads files, writes storage, or converts local object URLs into
persisted image paths. Feature owners retain selected File state separately from
any existing image URL, and must add a real upload integration before promising
saved images. Until upload is available, project credits accept HTTPS image URLs
only. The shared picker's Storybook demonstrates local preview behavior.

Use `shared/select.svelte` for non-searchable choices and
`shared/combobox.svelte` for searchable choices. Both support single and multiple
selection. Keep the selection mode correlated with its value/callback types;
do not pass scalar-or-array values alongside an unrelated Boolean flag.

- Use `field` presentation for forms/settings and `compact` for short toolbar or
  navigation controls. Field menus follow the trigger width; compact menus stay
  readable without stretching their trigger.
- Keep canonical option values separate from labels and search text. Changing a
  search query must not change committed selection or hide its selected label.
- Pass rich presentation through the supported snippets, not domain-specific
  branches inside the primitives. Search aliases and descriptions belong to the
  caller's option metadata.
- Keep fetching, authorization, retries and persisted selection rules in feature
  components. Shared controls only own presentation, filtering and interaction.
- Use Bits UI's selection, keyboard, typeahead, pointer and dismissal behavior.
  Do not rebuild it with menus, native key handlers or DOM positioning code.
- Preserve explicit direction and complete styling across portals. Overlay
  layering must not depend on whether a trigger is compact or full-width.
- Multi-select chips/removal buttons must not nest interactive controls inside a
  trigger button or listbox option. Compact summaries may show a selected count.

The initial responsive surface is an anchored, viewport-constrained popup with
44px option targets. A mobile bottom-sheet presentation is a separate enhancement,
not a reason to introduce another modal for every field.

Selector stories use the real wrappers. Browser checks cover geometry, keyboard
selection, filtering, multiple values, disabled options, external value updates,
RTL and popups inside dialogs.

### Contract and composition

- `items` accepts readonly `SelectItem<Value>` records and retains additional
  caller metadata in rendering snippets. Option IDs must be unique, non-empty
  strings; the empty string is reserved for absence at the Bits UI boundary.
- `type="single"` requires `value: Value | undefined`; `type="multiple"` requires
  `value: Value[]`. Both support `bind:value` or `onValueChange`.
- A single choice cannot be deselected by choosing it again unless `clearable`
  is enabled. `rootProps.required` suppresses clearing.
- `rootProps`, `contentProps`, `portalProps` and trigger/input props remain
  separate. Wrapper-owned values/items/disabled/open state cannot be overridden
  through `rootProps`. Trigger/input props also exclude owned direction and
  disabled state. Put field names and required validation in `rootProps`, not on
  the Combobox's search input; submitted values must be identifiers, not queries.
- Pass visible `label`, `hint` and `error`, or an accessible label through
  `triggerProps` (Select) / `inputProps` (Combobox). Field headings do not
  automatically label an unrelated control.
- Pass `dir` explicitly when the widget's direction differs from the default.
  It also configures the portalled floating layer.
- `status` can present loading or a supplied error message. Status menus remain
  openable, but cannot select cached options. Request/retry behavior stays in the
  owning feature.
- Pass `disabled` to the wrapper during pending form mutations. A disabled
  ancestor fieldset alone does not disable portalled options.
- Disabled options cannot be chosen or toggled through the list, including by
  pointer highlight followed by keyboard selection. Existing unavailable
  selections remain displayed; explicit chip removal/clearing can remove them
  when the overall control is enabled.

Named selectors participate in native required validation and submit canonical
IDs. Multiple selections use repeated entries under the same field name. An
empty required multiple Combobox has a narrow validation-only fallback for Bits
UI 2.18's missing empty validation input; that control has no name and contributes
no submitted value.

**Reset is owner-controlled.** Do not rely on native `form.reset()` alone to
restore a controlled selector model: single and multiple Bits bindings do not
establish identical initial-selection defaults. The owning form should prevent
the reset's default behavior and explicitly restore its bound values. No generic
selector should invent a feature's reset/default-selection policy.

Use `itemLabel` for rich option content, `leading` for a selected item's mark,
and `selectionLabel` for a custom summary. In the Combobox, its input still owns
search text; rich presentation must not replace or interfere with Bits' input
events and accessibility attributes.

Examples and interactive states are in **Shared / Select** and
**Shared / Combobox** in Storybook.
