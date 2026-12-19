# Localizing Agora

Use this guide for the Svelte app, landing page and [resource posts](src/lib/posts/README.md).
The [Inlang settings](project.inlang/settings.json) list the display locales.
English is the source. Edit `messages/<locale>.json` and `src/lib/posts/<locale>/`
directly. Leave generated Paraglide files alone.

## Choosing words

1. Check the screen, audience and action. Read the surrounding labels and
   the success, error and recovery states. Preserve who can act, what changes,
   who can see it and whether the action can be undone.
2. Use the [Agora glossary](../../GLOSSARY.md) for meaning and agreed **UI**
   wording. For example, `conversation` appears as **activity** in English
   and **activité** in French. A code identifier may use a different term.
3. Look up the same concept in the locale's existing messages. For example,
   `authoring_agree`, `authoring_disagree` and `authoring_unsure` give the
   button labels to use when explaining those choices. Reuse a message key
   only when its meaning and grammatical role match in every use.
4. Respect earlier editorial decisions, including Yuting's and Bestian's Chinese
   copy and Takeru's Japanese proofreading. Check context and history before
   changing an apparent inconsistency. Flag uncertain choices with examples.
   Preserve the voice of quotations, testimonials and bylined articles,
   including historical UI names.

### Finding existing translations

Look up these keys in the relevant [catalog](messages/) when translating
related instructions, help text or accessible labels. Adapt the wording to
the sentence, including case, gender and number.

| Concept                             | Reference keys                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| Project and activity                | `collection_project`, `collection_activity`                                         |
| Gathering, Mapping and Prioritizing | `project_detail_gathering`, `project_detail_polis`, `project_detail_prioritization` |
| Statement and seed statement        | `authoring_statement`, `participant_seed_item`                                      |
| Original response and seed response | `gather_original`, `gathering_analysis_seed`                                        |
| Opinion groups and moderation       | `polis_analysis_opinion_groups`, `moderation_section`                               |
| Quadratic voting and Plural Voting  | `draft_preview_qv`, `plural_voting`                                                 |
| Raw votes and adjusted score        | `plural_raw`, `plural_score`                                                        |

Keep an Unsure vote distinct from skipping a survey question. A person's
opinion group describes a pattern of votes; it does not imply agreement with
every statement or every member of the group.

## Locale conventions

These are defaults for addressing the reader in the interface. Short labels
can often omit the pronoun entirely.

| Locale    | Guidance                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `en`      | Use plain US English. Name the action in buttons and give a concrete next step in errors.                                                                                |
| `ar`      | Use Modern Standard Arabic, Arabic punctuation (، ؛ ؟) and natural word order. Check mixed-direction text.                                                               |
| `de`      | Use formal **Sie**, **Ihnen**, **Ihr** and corresponding verb forms. Short action labels can use the infinitive.                                                         |
| `es`      | Use **tú** forms consistently, including imperatives. Use both opening and closing question and exclamation marks.                                                       |
| `fa`      | Use polite plural forms (**شما**), Persian ی and ک, and half-spaces where required (می‌شود).                                                                             |
| `fr`      | Use **vous** and matching imperatives. Use a narrow non-breaking space (U+202F) before `? ! ;` and a non-breaking space (U+00A0) before `: %` and inside « guillemets ». |
| `he`      | Prefer natural, gender-neutral constructions where possible, especially infinitives for actions. Check punctuation around Latin names and numbers.                       |
| `hi`      | Use respectful **आप** and matching verb forms. Use the danda (।) to end ordinary sentences.                                                                              |
| `ja`      | Use polite です・ます prose, concise labels and Japanese punctuation. Omit redundant subjects and pronouns.                                                              |
| `ky`      | Use respectful **сиз** forms. Check case endings and vowel harmony, especially around inserted names and counts.                                                         |
| `ru`      | Use **вы** with plural verbs, lowercase within sentences. Check case and number agreement.                                                                               |
| `zh-hans` | Use Simplified Chinese (项目, 陈述). Prefer 你 or omit the pronoun in the UI.                                                                                            |
| `zh-hant` | Use Traditional Chinese (專案, 陳述). Prefer 你 or omit the pronoun in the UI. Check vocabulary and punctuation independently of Simplified Chinese.                     |

For the facilitator role, preserve Yuting's **引导者** (`f1ad4a9cc`) and
Bestian's Traditional Chinese **引導者** (`839a1ec9a`). An event host can
still be 主持人. Keep formal invitations distinct from everyday UI guidance.

## Writing and checking messages

- Keep sentences together so each locale can reorder words and links. Preserve
  placeholders, formatters, markup and destinations. Check interpolated text
  with realistic names and numbers. Include page titles, alt text, accessible
  names and announcements in the review.
- For links inside sentences, use named Paraglide markup such as `{#terms /}`
  in `auth_legal`. Render `.parts()` with application-owned links. The message
  controls word order and spacing, including languages that need no spaces.
- Use existing [number formatters](src/lib/logic/shared/format-amount.ts) and
  locale-aware dates. For counts, use natural labels such as “Participants: 1”
  or Paraglide variants with numeric inputs (see `gathering_analysis_totals`).
  Check zero, one and the locale's [other plural forms](https://cldr.unicode.org/index/cldr-spec/plural-rules).
- Once the wording is stable, give each reviewer the affected keys or passages,
  source meaning, relevant call sites and this guide. Ask for specific problems,
  their impact and suggested corrections. Distinguish errors from preferences.
  Recheck fixes in the affected context.
- From `services/app`, run `pnpm test:unit --run src/lib/server/landing/i18n.test.ts`
  for catalog and resource checks. For landing and resource changes, run
  `pnpm exec playwright test tests/localization.test.ts`. Run checks sequentially.
  For app changes, exercise the affected flow on a narrow screen with long
  labels and right-to-left text (`ar`, `fa`, `he`), including mixed-direction
  links, numbers and names.
