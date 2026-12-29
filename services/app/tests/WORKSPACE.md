# Workspace browser checks

Use the [test commands](../README.md#testing) for the corresponding Playwright
configurations. Use the normal routes and substitute HTTP responses at the
network boundary when testing failures.

## Drafts, previews and participant history

- Close the activity while writing a statement, save the draft, and reload.
  Use the same statement button to reopen the text without onboarding. Check that
  publishing stays disabled and discarding requires confirmation.
- On the signed facilitator project page, create a draft and reopen its bookmark
  after saving. Check that publication resolves that bookmark to the published
  activity. **Duplicate as draft** and **Duplicate draft** open an independent draft
  in the same project using the saved setup and organizer seeds. Source links,
  participant submissions and results are not copied.
- **New activity** offers Gathering, Mapping and Prioritizing. Switch a
  Prioritizing draft between Pairwise, Best–Worst and Quadratic voting. Save
  and reopen the same bookmark to check statement order and linked sources.
- Drop a draft save reply. **Check again** checks the save receipt; **Check
  status** refreshes a linked activity. Once the save is confirmed, a failed
  Setup refresh should retry only that read. Verify a single write throughout.
- Open **Preview** for each of the five methods. Check staged edits,
  desktop and mobile layouts, and return focus. Practice votes, statements,
  responses and survey answers disappear on close and must never reach the
  live API, History or community results.
- Stage a published edit. Move between Setup, Moderation (including QV reports),
  Analysis and Settings. Check that **Done** returns to the opening tab,
  leaving the activity prompts, and **Save** reviews all staged changes together.
  QV ranking changes stay in Preview until saved separately under Analysis in
  Activity settings. **Calculate rankings** uses the saved configuration.
- `/history` shows projects and activities opened in the participant view.
  Guests keep visits in tab memory; signing in starts the account’s separate
  cross-device History. Each destination expires 30 days after its last visit,
  independently of other visits. There is no destination count limit.
  Fastify resolves current content and derives **Participated** from existing
  contributions, including pending submissions and partial survey answers.
  Skips, rejections and withdrawals do not qualify. A project survey answer
  counts only for a separately visited project, never for a sibling activity.
  Check unlisted parent links with and without a separate invitation visit.

## Notifications and account settings

- On live participant pages the bell opens saved email preferences after login.
  Verify an email before subscribing. Onboarding asks only for the project
  default; cancelling does not save a choice. Check that activity overrides
  survive project changes, **Follow project** restores inheritance, and a
  global pause preserves every choice. Check **Settings → Email updates** for
  saved refusals and unavailable subscriptions. Delivered manage, unsubscribe
  and report links work without signing in.
- `/notifications` shows a private API inbox for signed-in accounts and known
  guests. Anonymous visitors see no Notifications link; a direct inbox visit
  offers login. Opening or refreshing the inbox leaves alerts unread. Check
  the **All** overview, then open **Action required** for pending reviews and
  invitations. Search for a project or activity beyond the first page, select
  it and switch tabs. Check that tab counts reflect the selection while the
  navigation badge still counts the entire inbox. Clear the selection. In
  **Project updates**, use project headings to fold and unfold groups.
  In both **All** and **Project updates**, expand a large project with **Show
  more** once. Scroll until older updates load inside the card. **Show less**
  should stay within reach and return to the first three rows. Open a Mapping
  alert to see the exact statement. Only that alert should become read. Use **Mark as
  read** on a linked alert and verify you stay in the inbox. Repeat on a
  notice without a destination, then use **Mark all as read** in **Personal**.
  Check that pending actions and unread project updates remain. The Add email
  reminder stays pinned in **Personal** without increasing the badge.
- A signed-in account menu shows the username and its avatar. Select the
  identity to open **Settings → Account details** in the current workspace
  (`?settings=account`); Back returns to the underlying page. Email and
  masked phone numbers are displayed as text, not editable fields. **Change
  username** changes only the signed-in user's name. **Add email** and **Add
  phone number** verify the missing credential inside the same Settings
  dialog. Phone verification uses the same searchable country picker, validated
  number field and code input as phone sign-in. Typing an international prefix
  such as `+34` selects its country before the whole number is valid. A shared
  prefix such as `+1` needs more digits to distinguish its destinations.
  Back from the code returns
  to the number; Cancel returns to Account details. Existing credentials
  cannot be replaced.
  Settings never signs in, registers or recovers an account through verification.
  Uncertain submissions are checked by signed read.
- **Active sessions** and **My reports** open separate views in the same
  Settings dialog. Back returns focus to the link in Account details. Loading
  more reports keeps earlier results visible, including when a page needs a
  retry. **Log out** ends the current session; **Delete account** opens the
  deletion review.
- Language settings separate the display language used by the interface
  from the languages the account understands. Only registered users can edit
  spoken languages. Anonymous visitors and known guests can use the display
  language picker and legal links.

## Organizations and project ownership

- Open `/organizations` from the account menu and verify the membership list,
  roster, invitation and role controls with different accounts. Check that
  a denied read clears the previous account's content.
- Verify **Create a project** at `/manage` with a signed account. Fastify
  supplies eligible owners and the account's default. Check that ownership
  is stored separately from public credits.
- Delivered organization membership invitations at
  `/invitations/[invitationId]` use Fastify, including historical UUID links.
  Signing in keeps the same address. Only the verified recipient can review
  the offer, and only explicit acceptance activates membership.
- **Profile and images** uses the signed Fastify editor. An organization admin
  can edit the original text, translations, logo and cover. Leaving with edits
  offers to discard them; images are uploaded only on Save.
- In signed **Project settings**, check managing organizations and pending
  ownership offers separately from public credits. Verify direct addition for
  an organization you administer, invitation and cancellation for another,
  and protection of the last owner. From an owner row, open the editable
  profile or Members for an organization you administer, or the public
  profile for another organization. Both header and browser Back should
  return focus to the originating link or menu button, including in a
  filtered **View all** list. Reload to confirm changes independently of
  saving project details. A private project from an earlier session must never
  appear as a project of the next account.
- Project ownership invitations appear under **My Organizations → Invitations**
  through the signed API. An invitation by handle fixes the recipient
  organization. An invitation by email lets the verified recipient choose
  an organization they administer or create one from the review. Sign-in and
  creation return to the same invitation without selecting an organization
  or accepting. Check that existing owners are disabled, and that the
  recipient can decline with no organization. Acceptance grants ownership to the
  recipient organization without adding members. With no explicit public
  credits, all current managing organizations appear as Project Owners.
  Adding even one explicit credit replaces that default list.

## Public pages and email updates

- Explore uses the generated Fastify client and TanStack Query for project
  shelves and search, and for the organization shelf, directory and public
  profiles in every build. Project pages use the current listed public address.
- Check that sharing a standalone activity does not include a private parent
  invitation. Reporting uses the signed abuse-report API with the displayed
  statement’s version and a registered account.
- Facilitator **Email updates** uses the signed Fastify composer and sent
  history. The project toolbar opens the project composer, a published
  activity toolbar suggests an editable audience, and **Activity settings**
  fixes the audience to that activity. Unsent edits are guarded on exit. If a
  send reply is lost, the app checks sent history without sending again.

## Translation recovery

On participant project and standalone activity pages, switching between two
available text versions is local. **Show translation** requests a missing
version only on an explicit click. Pending work keeps the original readable;
the control checks the same page, including its locale and reader identity,
after a request or lost reply. Automatic checks stop after a short bounded
series; reconnect and **Check again** only read, never resubmit. An unindexed
activity card can switch supplied summaries but cannot request a translation.
The anonymous SSR page can remain visible while a known reader's preferences
load; it does not populate that reader's query cache.
