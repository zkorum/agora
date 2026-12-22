# Agora glossary

Headings give the canonical terms to use when writing code. **Other code names**
records existing synonyms, marking historical names where relevant; **UI**
gives the visible wording used in i18n. A historical name is not necessarily
ambiguous or a candidate for renaming.

Names are scoped by meaning: different labels can name one concept, and the same
UI label can name different concepts. Apply normal casing and pluralization.

## Conversations and contributed content

### conversation

A structured participation exercise.

- Other code names: `activity*`.
- UI: activity (EN); activité (FR).

### linkedConversation

A source conversation whose contributions are carried into a follow-up
conversation. The follow-up owns its copies and retains credit to the source.

- UI: linked activity (EN).

### duplicate

Start an independent, same-type conversation draft from the settings and
organizer seed content of a draft or published conversation. Content adopted
as a seed from a linked conversation is copied without its source relationship.

- UI: Duplicate (EN).

### polis

A conversation that maps agreement and disagreement through opinion votes and
analysis of voting patterns.

- Other code names: `mapping`.
- UI: Mapping (EN).

### votingPresentation

How a Mapping conversation presents statements for voting: `list` or
`one_at_a_time`. This is independent of the order in which statements appear.

- UI: List view (also All at once in Setup) / One at a time (EN).

### gathering

A conversation collecting free-text responses using a fixed response format.

- UI: Gathering (EN).

### gatheringMode

Whether a Gathering starts a new response collection or an amendment round based
on copied responses from an earlier Gathering. Only amendment rounds can
restrict contributions to participants whose responses were selected.

### gatheringResponseFormat

The ordered, frozen collection of fields used for Gathering responses.

### gatheringField

One text field's identity, label, order and validation rules within a Gathering
response format.

### opinion

A proposition in the Polis flow on which participants agree, disagree or pass.
It is distinct from a prioritization item or a free-text feedback comment.

- Other code names: `comment` (historical).
- UI: statement (EN); proposition (FR).

### prioritizationItem

Content evaluated through comparisons or QV. It remains distinct from a Polis
opinion even when both have the same UI label.

- Other code names: `item` (within prioritization); `rankingItem*`.
- UI: statement (EN); proposition (FR).

### seedOpinion

An organizer-supplied opinion used to seed a Polis conversation, rather than
added through the participant contribution flow. “Seed” describes origin, not
another entity type or necessarily AI-generated content.

- UI: seed statement (EN); Seed on moderation cards.

### draftSeedSlugId

The immutable identifier of a seed statement in a saved Mapping draft. The
published opinion created from it has a separate `opinionSlugId`.

### draftSeedItemSlugId

The immutable identifier of an organizer seed item in a saved Prioritizing
draft. The published item has its own identity.

### seedItem

An organizer-supplied prioritization item used as seed content, rather than
added through the participant contribution flow.

- Other code names: shared `seedOpinions` inputs; `qvStatements`.
- UI: seed statement or statement to rank (EN), according to the flow.

### seedSuggestion

AI-proposed text that an organizer can add to editable seed content. Acceptance
does not itself publish an opinion/item, and this is not a generic name for
participant content awaiting moderation.

- UI: AI suggestions (EN); suggestion within this AI-authoring context.

### preModeration

Facilitator review of a participant's proposed contribution before it is
published. It is distinct from moderation of content already published.

- UI setting: Moderation → Review statements and responses before publishing (EN).

### contributionSubmission

A proposed contribution or revision sent for pre-moderation. It does not
represent a ballot, vote or survey answer.

### opinionSubmission

A Mapping submission proposing a new opinion or a revision to a published one.

### prioritizationItemSubmission

A submission proposing a new prioritization item or a revision to a published
one in an activity that accepts participant items.

### gatheringResponseSubmission

A submission proposing a complete Gathering response or a revision to a
published response.

### submissionStatus

The state of a contribution submission: `pending`, `approved`, `rejected` or
`withdrawn`. Moderation History shows rejected submissions alongside moved
contributions, but only the latter were published for participation.

## Prioritization, comparison methods and rankings

### prioritization

A participation process for establishing relative priorities among items through
comparisons or QV. Its conversation-family value is `prioritizing`.

- Other code names: `ranking` (historical conversation type).
- UI: Prioritizing (EN).

### comparison

Preference tasks involving sets of options. The family includes BWS and binary
pairwise; its discriminator is `comparisons`.

- Other code names: broad `maxdiff*` feature naming (historical).

### comparisonMethod

The choice of comparison method: BWS or binary pairwise.

- Other code names: `rankingMode`, `RankingMode`.

### comparisonConversationConfig

Settings specific to the comparison branch of prioritization, not QV.

- Other code names: `rankingConversationConfig*`.

### comparisonCandidate

An item presented among the options in a comparison task. `candidateSet` names
the collection of presented candidates, not a separate item entity.

- Other code names: `candidate` within a comparison task.

### bws

Best–worst scaling: selecting the most and least preferred options from a set.
This participant method is distinct from the MaxDiff statistical model.

- Other code names: `maxdiff` (historical feature name); `best-worst`.
- UI: Best–worst scaling (BWS) (EN).

### pairwise

Binary pairwise comparison: selecting the preferred option from two options.
This is not the graded pairwise judgment that also expresses preference strength.

- UI: Pairwise comparison (EN).

### qv

Quadratic voting: expressing numerical support or opposition with quadratic
vote costs.

- Other code names: `creditVoting*` in the current configuration/worker namespace.
- UI: Quadratic voting (EN).

### rankingRule

The rule used to turn participants’ prioritization inputs into a community
ranking. For example, the raw QV rule ranks items by the sum of signed votes.

### pluralVoting

Agora’s QV-specific [ranking rule](#rankingrule) that uses Connection-Oriented
Cluster Match (COCM) to recognize support and opposition across selected
groups. It uses the same submitted allocations as the raw tally.

- UI: Plural Voting (EN).

### rankingOption

A choice of community ranking for one activity. Raw votes and a facilitator’s
named Plural Voting rankings are options; the default is the preferred option
to display, not a different set of ballots.

- Other code names: `prioritization_ranking_option` (stored named options only;
  Raw is implicit).
- UI: ranking (EN, as in “Add ranking”); Raw votes (EN, the raw option).

### rankingSource

One single-choice question or Mapping used by a named Plural Voting ranking.
A question groups participants by the option they chose; a Mapping uses their
[opinion group](#opiniongroup) assignments in that Mapping result. A linked
Mapping’s survey questions and its opinion groups are independent sources.

- Other code names: `prioritization_ranking_source` (database).
- UI: Group sources (EN): Project survey, This activity’s survey, Linked
  Mapping’s survey, and Mapping opinion groups.

### ranking

An ordering of items by preference or priority, or computing that ordering.
This is not the generic name for the entire prioritization family; existing
`ranking*` names also occur in configuration and item contexts listed above.

### MaxDiff (statistical model)

A maximum-difference statistical choice model for estimating preferences from
best–worst selections, not an umbrella name for all comparison methods.

- Code: accurate mathematical names such as `JointMaxDiffLearning`.

## Participant choices and responses

### gatheringResponse

A stable contributed-response identity within one Gathering conversation,
whether participant-authored or organizer-supplied seed content.

- UI: response (EN).

### gatheringResponseContent

One immutable, complete saved version of a Gathering response.

### gatheringAnswer

The text entered for one Gathering field in a particular response-content version.

### vote (Polis)

One participant's agree, disagree or pass choice on one opinion. This is not a
comparison answer or the numerical votes assigned in a QV allocation.

### pass

A recorded choice on a Polis opinion, distinct from an unanswered opinion or a
cancelled vote.

- Other code names: `unsure`.
- UI: Unsure (EN); Incertain (FR).

### comparisonAnswer

One task's recorded preference, including the presented options and chosen
best/worst options.

- Other code names: `maxdiff_comparison` (historical).

### comparisonResponse

A participant's resumable collection of comparison answers and progress. It is
not necessarily complete and is not contributed content.

- Other code names: `maxdiff_result` (historical).

### surveyResponse

A participant’s progress through one project or activity survey. A project
response is shared across its activities; each activity response is independent.

- Code: `survey_response`.

### surveyAnswer

The recorded response to one question: an answer or, for an optional question,
an explicit skip. A skip is a response without a selected option or written
answer; no response has been recorded for a question the participant never reached.

- Code: `survey_answer`; `project_survey_answer` (historical).
- UI: answer (EN, as in “Review your answers”). Use “skipped” only for a
  recorded skip; [pass](#pass) is a vote on a Mapping statement.

### survey selection

One option chosen in a [survey answer](#surveyanswer), with any text the
participant added to that choice. Selecting a removed choice again creates a
new selection.

- Code: `survey_answer_option`.

### qvResponse

A participant's whole accepted set of QV allocations, not unsubmitted local edits.

### ballot (QV)

A participant's QV allocations considered together as one set. A ballot describes
the choices themselves; a QV response is the saved participation record.

### qvAllocation

One item's assignment within a QV ballot, identifying the item and the numerical
votes assigned. It is not the credit cost, the whole ballot or a comparison answer.

### votes (QV)

The signed integer quantity assigned to an item: positive for support, negative
for opposition, and zero for neither. Its magnitude is not a credit cost or a
count of participants.

### credits

The budget units used to pay for QV choices. An item's cost is its votes squared;
the ballot's total cost is the sum of those costs.

### opposition

Negative QV vote quantities expressing opposition to an item, distinct from
categorical disagreement on a Polis opinion.

## Identity and participation

### user

A global application identity. The same user can facilitate, participate, or do
both depending on the context; these product roles are not separate user types.

### conversationParticipant

A participation identity scoped to one conversation, distinct from the global
user identity to which it may be linked.

- UI: participant in the context of a conversation.

### hardAccount

A registered user identity backed by an account credential, currently email,
phone or passport verification. Having a hard account does not by itself mean
being logged in or satisfying strong verification.

- Other code names: registered user; `isRegistered`.

### softAccount

A guest user identity, with or without a soft identifier. It is still a global
user identity, not merely an unknown visitor or a conversation-local participant.

- Other code names: guest; `isGuest`.
- UI: guest (EN).

### softIdentifier

An identifier that can recognize a soft account without making it a hard account.
The retired event-ticket verification was an example, not a current requirement
for guest participation.

### isKnown

Whether the requesting device is recognized and associated with an available
user identity. This does not establish hard-account status, an active login or
verification strength.

### isLoggedIn

Whether the requesting device has an active login to a hard account. A soft
account's ability to participate is not called a logged-in state in this contract.

### verification

Evidence established by checking a particular credential or proof. Verification
kind and strength (strong/weak) are distinct from hard/soft account status and
login status; “verified” alone does not identify which requirement has been met.

### emailVerification

Verification of an email credential. It can establish a hard account but does
not satisfy strong verification.

### strongVerification

The participation requirement satisfied by phone or passport verification.
It does not mean every credential sufficient to establish a hard account, nor
does it imply that email has been verified.

### participationMode

The account or verification requirement for participating in a conversation:
guest participation, an account, email verification or strong verification.
It is separate from discovery and permission to view content.

### participationModeSettingsSource

Whether a conversation inherits the project's current participation mode
(`project_inherited`) or uses its own explicit setting (`conversation_override`).
The effective participation mode is the requirement that applies, not its source.

### facilitator

A user organizing or managing a participation exercise. This product role is not
a separate identity or an organization membership role, and does not by itself
specify permissions.

## Organizations, ownership and attribution

### organization

An organizational identity with its own profile and memberships. For
organization-published content, its profile supplies the public identity;
individual users act on its behalf.

- UI: organization (EN).

### personal organization

An [organization](#organization) automatically provisioned for a user, with that
user as its initial Admin. It has its own organization ID even when its display
name matches the user’s username.

### organizationHandle

The organization's unique public name in Svelte. The handle shown as
`@river_council` is also the slug in `/explore/organizations/river_council`.
It is separate from the display name, an account's username, and the legacy
organization slug used by Vue.

### project

A grouping of related conversations administered through owning organizations.
Every Svelte activity belongs to a project, including activities in an
auto-provisioned project. Vue's legacy “No project” option uses those same
project records.

- UI: project (EN).

### autoProvisionedForOrganizationId

The organization for which a project was automatically created. Several projects
can share this origin. Current ownership determines access. Vue uses the origin
and current ownership to preserve legacy participant presentation.

### legacyVueDefaultForOrganizationId

The organization whose new Vue “No project” activities go to this project.
Only one active project can serve that purpose for each organization.

### projectOrganizationOwnership

An administrative ownership relationship between a project and an organization.
Users exercise control through their roles and capabilities in owning
organizations, not merely through public credit or authorship.

This is distinct from an `"owner"`-labelled view-access level, which describes
permission to view restricted information rather than an ownership relationship.

### projectOrganizationAttribution

Public credit for either an Agora organization or an externally represented
organization, never an individual account. Attribution does not itself grant
application management permissions.

- UI: Project Owners, Sponsors and Partners (EN). The public `project_owner`
  attribution role is distinct from administrative ownership.

### projectOwnershipInvitation

An offer from an owning organization to share ownership of a project. The
sender names an organization or invites a verified email recipient to choose
one they administer. Acceptance grants ownership to that organization, not
membership to the person acting on its behalf.

### projectContact

The contact for participant questions about a particular project. An email
address alone can identify the contact; a person's name and organization
affiliation are optional. An affiliation does not imply administrative ownership
or public attribution. Different projects may use different contact addresses
for the same organization. The contact email also receives replies to project
email updates.

- UI: project contact / Contact email (EN).

### author

The identity responsible for contributed content or a recorded action, distinct
from administrative ownership. In existing opinion and vote records, `authorId`
identifies a global user.

### createdByUserId

The global user who performed a creation operation, where explicitly recorded.
This is action provenance, not the public organization identity or proof of
current ownership.

### organizationRole

A user's membership role in a particular organization: admin, manager or
moderator. The same role name does not imply site-wide authority.

### organizationInvitation

An offer sent to an email address to join one organization in a specified role.
It grants no membership or permissions until the verified recipient accepts.
This is distinct from a [project ownership invitation](#projectownershipinvitation)
delivered by email.

### capability

Permission to perform a specific operation in an organization or project scope.
Organization membership roles supply capability bundles; public attribution and
the product label “facilitator” are not permission grants.

### isSiteModerator

Site-wide moderation authority, distinct from the moderator role in one
organization.

### isSiteOrgAdmin

Site-wide organization-administration authority, distinct from being an admin
member of one organization or a site moderator.

## Conversation lifecycle and visibility

### conversationDraft

An unpublished creation draft, distinct from an existing conversation and from
unsaved edits to a participant's response.

### draftSlugId

The stable seven-character address of a conversation draft. Draft access
requires authorization. Publication creates a separate `conversationSlugId`.

### published conversation

A conversation created for access through its participation flow. Publication
does not imply indexing, unrestricted participation or completed analysis.

### isClosed

Whether a conversation has been closed to participation. Closure is distinct
from a moderation lock and does not by itself mean result calculation is complete.

### lock (conversation moderation)

A moderation action that blocks participation, independently of whether the
conversation has been closed.

### directoryVisibility

Whether an organization or project is `listed` or `unlisted` in public
directories. An unlisted project stays accessible through its
[permanent link](#projectslugid) and any [custom link](#publicslug-project).

- UI: Listed in Explore (EN, project); Référencé dans Explorer (FR).
  “Publish project” lists the project, distinct from publishing a conversation.

### projectSlugId

The permanent seven-character ID shared by a project's management address and
permanent participant link (`/project/p_abcdefg`). It is separate from
the internal `projectId` and the public project slug. Anyone with it can open the participant overview;
management requires authorization.

### publicSlug (project)

The optional custom address segment in `/project/river-park` and
`/project/river-park/activity/xyz1234`. It works independently of listing.
Renaming or removing it releases the old slug for reuse. Permanent links stay valid.

### sourceVersion (project)

The UUID of the project content row a visitor saw. It identifies the owning
project, but isn't an invitation or a revision token: edits can update the
same row.

- Other code names: `projectIdentity` (History), `expectedIdentity`
  (project search and pagination).

### isIndexed

A conversation's saved preference for public discovery, distinct from its
project's `directoryVisibility` and its own `participationMode`.

- Other code names: `isPrivate` (inverse in legacy Vue creation and edit forms).
- UI: List this activity publicly when the project is listed (EN, Activity Settings); Public / Private
  (EN, legacy Vue). “Private” means unindexed, not access restricted.

### effectiveConversationIndexing

Whether a published conversation is discoverable through its project. This
requires both a listed project and `isIndexed` set to true; unlisting the
project does not change the saved preference.

- Other code names: `isIndexed` (participant project card DTO, effective value).

### shareWhenClosed

A conversation preference that lets visitors open a closed activity from
the project page even when it is unlisted. It does not change indexing,
participation requirements or results permissions.

### opinionModeration

An active moderation decision on an opinion: move or hide. Moderating an opinion
is distinct from deleting its content or moving it to another conversation.

### move (opinion moderation)

A moderation action excluding an opinion from new votes and new analysis inputs
while keeping it publicly readable in the same conversation's moderation history.

- Facilitator workspace UI: Moderate (EN); Modérer (FR). Undo moderation reverses
  the decision from Moderation History. The Vue app calls the action Move (EN);
  Déplacer (FR).

### hide (opinion moderation)

A moderation action hiding an opinion from ordinary participants and excluding
it from new votes and new analysis inputs. Site moderators can inspect hidden
opinions; hiding is not deletion.

- UI: Hide (EN); Masquer (FR).

### accountHiddenAt

Account-lifecycle exclusion of contributed content or responses from current
display or inputs. It is separate from a moderation decision or deletion marker.

### deleted

A resource no longer available as an active application record. Logical deletion
does not imply physical erasure of all stored data or numerical snapshots.

- Other code names: resource-specific `deletedAt`, `isDeleted` or retired
  `currentContentId`.

### survey withdrawal

Removal of a survey response from live use, distinct from deleting an account
or erasing retained checkpoint evidence.

- UI: Withdraw response (EN, survey flow).

## Counting and results

### analysisCheckpoint

A named reference in a conversation's analysis history. A historical
checkpoint identifies a fixed result, not the conversation's current result.

### closing checkpoint

The stable `analysisCheckpoint` for a finalized close. It follows that close's
completed Closing result while current and identifies a fixed result after reopening.

- Checkpoint reason: `conversation_closed`.

### analysisInputMode

The input basis for the current result of a finalized close: **Closing inputs**
(`closing`) use inputs retained at that close; **Live inputs** (`live`) use
currently eligible inputs.

- Other code names: `closedAnalysisInputMode` (shared DTO).
- UI: Closing inputs / Live inputs (EN).
- **Requested mode** is the facilitator's choice; **served mode** is the mode
  that produced the result currently shown.
- A Mapping's **default for future closes** is captured when the activity
  closes. It is separate from the mode a particular close requests or serves.

### participantIndex (retained analysis inputs)

A participant's local number within retained analysis inputs. It connects
numerical inputs from the same participant without being their global `userId`
or their `conversationParticipant` identity.

- Other code names: `local_participant_index` (Python worker).

### participantCount

The number of participants represented in the specified statistics or result
scope, not visitors, organization members or every identity ever associated with
the conversation. Live and captured-result counts can differ.

### voteCount

A method-specific display count: recorded opinion choices for Polis or comparison
answers for comparisons. It is not a count of QV vote units or credits.

### totalParticipantCount / totalVoteCount

Broader source counts than the corresponding analysis-eligible counts, where that
method distinguishes them. “Total” does not mean an unfiltered, all-time history
including deleted or detached sources.

### qvCalculation

Computation of QV results from captured eligible saved ballots for a particular
closure. Saving a response is separate from its inclusion in a calculation or
the availability of that calculation's results.

### qvInputSnapshot

The captured items, ballots and calculation rules used for one QV result.
It is numerical evidence for that result, not the current editable response set.

### coverage (Plural Voting)

The extent to which the ballots counted in a ranking can be grouped using
each selected source and all the sources together. It describes the ballots in
that ranking, not participation in the survey or Mapping as a whole.

- Code: `coverage` on a calculated Plural ranking; `PluralCoverage` is its public TypeScript type. The worker’s `PluralCoverage` is the internal calculation summary.
- UI: Group coverage (EN). See the [credit-voting worker guide](services/credit-voting-worker/README.md) for disclosure rules.

### score (comparisons)

A model-derived preference value for an item, scoped to a participant or a
community result. Its numerical scale is distinct from rank, participant counts
and QV credits.

### displayScore

A comparison score transformed onto a fixed zero-to-one presentation scale.
Formatting it as a percentage does not make it a participant-support percentage.

- Other code names: some API `score` and `snapshotScore` fields carry this
  display-scale value rather than the raw model score.

### rank

An item's position in an ordering, not its score or support percentage.
Equal net Raw vote totals share a rank, as do equal displayed Plural scores within
the same ranking; display order does not break a tie.

### supportUnits

The sum of positive QV votes for an item in a result. This is not credits spent
or the number of supporting participants.

### oppositionUnits

The sum of magnitudes of negative QV votes for an item in a result.
It is nonnegative and distinct from Polis disagreement.

### netUnits

QV support units minus opposition units for an item. This signed quantity
determines its **Raw votes** rank; Plural Voting ranks items by adjusted score.

### adjustedScore (Plural Voting)

An item’s adjusted support minus its adjusted opposition in one Plural Voting
ranking. It is not a count of participants, votes or credits.

- UI: Adjusted score (EN).

### supportingParticipantCount / opposingParticipantCount

The numbers of included participants assigning positive or negative QV votes to
an item, respectively. Each participant contributes one to the applicable count,
regardless of vote magnitude.

## Opinion-group analysis

### opinionGroup

A group of participants formed from similar voting patterns in a Mapping.
Participating in a Mapping does not by itself mean the participant was assigned
to an opinion group; choosing the same survey answer does not form an opinion group.

- Other code names: `cluster*` in analysis/API vocabulary; “cluster” also remains
  a valid mathematical term when discussing clustering.
- UI: Opinion Group (EN).

### opinionGroupCandidate

A candidate grouping solution for an analysis snapshot, potentially containing
several opinion groups. It is not an individual group or a comparison candidate.

### groupAwareConsensusAgree

An opinion’s agreement score across the groups in one opinion-group candidate.
The report sorts this score directly; the Analysis **Approved** list also
accounts for how many participants voted on the opinion.

- UI: Most approved first (EN, report sort).

## Languages

### displayLanguage

The preferred language for the application interface, also used when resolving
preferred content presentation. It is not the language in which every contributed
text was written.

- Other code names: `preferredDisplayLanguage` makes the preference explicit.

### renderedDisplayLanguage

The language actually rendering the interface, which may temporarily fall back
without changing the preferred display language.

### spokenLanguages

Languages the user declares they speak, used as a signal of which originals they
can understand. This is not a list of desired translation destinations or a
verified proficiency assessment.

### sourceLanguage

The language of the original content, which may be detected or unknown.
Its identification does not guarantee that the interface or translation system
supports that language.

### sourceLanguageCode

The recognized, normalized language code attributed to original content.
It can be absent even when a detector supplied a raw language value.

### sourceRawLanguageCode

The detector's raw language value, retained separately from its recognized,
normalized code. It is not a user preference or a translation destination.

### targetLanguage

A language selected for content localization or translation. It can match the
source language, requiring no translation; being a configured target does not
guarantee that a translated version exists.

### preferredContentLanguage

The language selected for content lookup from the display preference, configured
content languages and defaults. It neither guarantees translation availability
nor determines whether the original or a translation is ultimately shown.

### localizedContentDisplayMode

Whether a content block shows its original or translated version. This is
separate from language selection; understood source languages and translation
availability influence the initial mode.

For project content, `original` display mode can show a manual localization,
a separately authored language variant. The authored original is the base
text that a facilitator opens for editing.

### projectLanguageSettings

The project's automatic translation choice and additional target languages.
They apply to authored content throughout the project. Each activity and
contribution has its own detected source language.

### multilingualSetting

The effective project translation settings returned to activity readers.
`languageSettingsSource` historically distinguished activity overrides from
project settings.

### effectiveTargetLanguageCodes

The deduplicated destinations for automatic translation of authored content:
the project default and additional languages when enabled, otherwise none.
AI group descriptions have a separate translation policy.

## API layers

### API controller

The HTTP boundary for an Agora API operation. It handles the request and
response and delegates application work to an API service.

- Other code names: route handler.

### API service

The application layer that implements an Agora API operation independently of
its HTTP route. It owns the operation's rules and coordinates persistence and
other side effects.

### API DTO

The request or response shape of an API operation, defined around what its
callers send or need to receive. A DTO may combine or omit stored fields and
does not correspond one-to-one with a database row.
