import { type Locale, locales } from "#lib/paraglide/runtime.js";

import { ar } from "./comparison/ar.js";
import { de } from "./comparison/de.js";
import { en } from "./comparison/en.js";
import { es } from "./comparison/es.js";
import { fa } from "./comparison/fa.js";
import { fr } from "./comparison/fr.js";
import { he } from "./comparison/he.js";
import { hi } from "./comparison/hi.js";
import { ja } from "./comparison/ja.js";
import { ky } from "./comparison/ky.js";
import { ru } from "./comparison/ru.js";
import { zhHans } from "./comparison/zh-hans.js";
import { zhHant } from "./comparison/zh-hant.js";
import type {
  FaqComparison,
  FaqComparisonAvailability,
  FaqComparisonRow,
  FaqComparisonValue,
  FaqItem,
} from "./faq-content.js";

export const comparisonSlug = "agora-vs-polis";
export const comparisonPath = `/resources/${comparisonSlug}`;

export interface ComparisonSection {
  id: string;
  title: string;
  icon: string;
  table: FaqComparison;
  note?: { heading: string; detail: string };
}

export const comparisonMessages: Readonly<Record<Locale, typeof en>> = {
  ar,
  de,
  en,
  es,
  fa,
  fr,
  he,
  hi,
  ja,
  ky,
  ru,
  "zh-hans": zhHans,
  "zh-hant": zhHant,
};

const yes = { kind: "yes" } satisfies FaqComparisonValue;
const no = { kind: "no" } satisfies FaqComparisonValue;
const notApplicable = { kind: "notApplicable" } satisfies FaqComparisonValue;
const supported = (text: string): FaqComparisonValue => ({ kind: "yes", text });
const caveat = (text: string): FaqComparisonValue => ({ kind: "caveat", text });
const paid = (text: string): FaqComparisonValue => ({ kind: "paid", text });
const text = (value: string): FaqComparisonValue => ({
  kind: "text",
  text: value,
});
const count = (value: number): FaqComparisonValue => ({
  kind: "count",
  count: value,
});
const availability = (
  status: FaqComparisonAvailability,
): FaqComparisonValue => ({
  kind: "availability",
  status,
});

function row([feature, agora, polis]: [
  feature: string,
  agora: FaqComparisonValue,
  polis: FaqComparisonValue,
]): FaqComparisonRow {
  return { feature, values: [agora, polis] };
}

function comparisonRows(c: typeof en) {
  const availabilityLabels = {
    planned: c.planned,
    comingSoon: c.comingSoon,
    previouslyAvailable: c.previouslyAvailable,
    onRequest: c.onRequest,
  };
  const table = (rows: FaqComparisonRow[]): FaqComparison => ({
    availability: availabilityLabels,
    paidPlan: c.paidPlan,
    notApplicable: c.notApplicable,
    limitation: c.limitation,
    firstColumnLabel: c.feature,
    columns: ["Agora", "Pol.is"],
    rows,
  });
  const mapping = row([c.map, yes, yes]);
  const design = row([
    c.interfaceAssessment,
    text(c.agoraDesign),
    text(c.polisDesign),
  ]);
  const moderationEffect = row([
    c.excluded,
    supported(c.remainingVotes),
    caveat(c.removedVotes),
  ]);
  const gathering: FaqComparisonRow = {
    ...row([c.ideas, yes, no]),
    kind: "gathering",
  };
  const opinionMapping: FaqComparisonRow = { ...mapping, kind: "polis" };
  const prioritizing: FaqComparisonRow = {
    ...row([c.rank, yes, no]),
    kind: "prioritizing",
  };
  const projects = {
    ...row([c.projectSummary, yes, no]),
    label: c.projectLabel,
    target: "community",
    icon: "icon-[lucide--folders]",
  };
  const rights = {
    ...row([c.rightsSummary, yes, no]),
    label: c.rightsLabel,
    icon: "icon-[lucide--user-round-check]",
    target: "privacy",
  };
  const analysis = {
    ...moderationEffect,
    label: c.consistencyLabel,
    icon: "icon-[lucide--refresh-cw]",
    target: "moderation",
  };
  return {
    table,
    design,
    gathering,
    opinionMapping,
    prioritizing,
    projects,
    rights,
    analysis,
    mapping,
    moderationEffect,
  };
}

export function getComparisonFaq(locale: Locale): FaqItem {
  const messages = comparisonMessages[locale];
  const rows = comparisonRows(messages);
  return {
    question: messages.question,
    answer: messages.answer,
    comparison: rows.table([
      rows.gathering,
      rows.opinionMapping,
      rows.prioritizing,
      rows.projects,
      rows.rights,
      rows.analysis,
    ]),
  };
}

export function getComparison(locale: Locale) {
  const c = comparisonMessages[locale];
  const rows = comparisonRows(c);
  const { table } = rows;
  const multilingual = row([c.multilingualSummary, yes, yes]);
  return {
    ...c,
    summary: table([
      { ...rows.gathering, target: "gathering", groupHeading: c.activity },
      { ...rows.opinionMapping, target: "mapping" },
      { ...rows.prioritizing, target: "prioritization" },
      {
        ...rows.design,
        groupHeading: c.participationTitle,
        label: c.design,
        icon: "icon-[lucide--smartphone]",
        target: "design",
      },
      {
        ...row([
          c.verificationSummary,
          text(c.verificationMethods),
          text(c.proSignIn),
        ]),
        label: c.verification,
        icon: "icon-[lucide--key-round]",
        target: "access",
      },
      {
        ...row([c.moderationSummary, yes, yes]),
        label: c.moderationLabel,
        icon: "icon-[lucide--shield-check]",
        target: "facilitation",
      },
      rows.rights,
      rows.analysis,
      {
        ...multilingual,
        label: c.multilingual,
        icon: "icon-[lucide--languages]",
        target: "languages",
      },
      { ...rows.projects, groupHeading: c.sharedTitle },
      {
        ...row([c.organizationSummary, yes, no]),
        label: c.organizationLabel,
        target: "organizations",
        icon: "icon-[lucide--building-2]",
      },
      {
        ...row([
          c.communicationSummary,
          supported(c.writtenUpdates),
          caveat(c.alerts),
        ]),
        target: "communication",
        label: c.communicationLabel,
        icon: "icon-[lucide--mail]",
      },
      {
        ...row([c.surveySummary, yes, no]),
        label: c.surveyTitle,
        target: "surveys",
        icon: "icon-[lucide--clipboard-list]",
      },
    ]),
    gatheringItems: [c.ideas, c.forms, c.revisions, c.reuseIdeas],
    prioritizingItems: [
      c.importItems,
      c.pairwise,
      c.bestWorst,
      c.quadratic,
      c.plural,
    ],
    mappingSections: [
      {
        id: "visualization",
        title: c.mapping,
        icon: "icon-[lucide--network]",
        table: table([
          rows.mapping,
          row([c.single, yes, yes]),
          row([c.uninterruptedVoting, yes, yes]),
          row([c.list, yes, no]),
          row([c.listUpdates, yes, notApplicable]),
          row([c.personal, yes, no]),
          row([c.visual, text(c.groupView), text(c.jointView)]),
          row([c.visibility, text(c.timing), text(c.toggle)]),
          row([c.division, text(c.ranked), text(c.distribution)]),
          row([c.uncertainty, no, yes]),
          row([c.importance, no, yes]),
          row([c.agreement, yes, yes]),
          row([c.rejection, yes, no]),
        ]),
      },
      {
        id: "algorithms",
        title: c.algorithms,
        note: { heading: c.groupExample, detail: c.otherVotes },
        icon: "icon-[lucide--chart-no-axes-combined]",
        table: table([
          row([c.representative, text(c.tests), text(c.contrast)]),
          row([c.consensus, text(c.opposition), text(c.rates)]),
        ]),
      },
      {
        id: "grouping",
        title: c.grouping,
        icon: "icon-[lucide--history]",
        table: table([
          row([c.history, yes, no]),
          row([c.checkpoints, yes, notApplicable]),
          row([c.auto, yes, yes]),
          row([c.preferred, yes, no]),
          row([c.variants, yes, no]),
          row([c.quality, yes, notApplicable]),
        ]),
      },
      {
        id: "workflow",
        title: c.transitions,
        icon: "icon-[lucide--workflow]",
        note: { heading: c.independent, detail: c.sequence },
        table: table([
          row([c.manualSeeds, yes, yes]),
          row([c.ideas, yes, no]),
          row([c.generate, yes, notApplicable]),
          row([c.rankStatements, yes, no]),
          row([c.preselect, yes, notApplicable]),
        ]),
      },
    ] satisfies ComparisonSection[],
    participationSections: [
      {
        id: "design",
        title: c.design,
        icon: "icon-[lucide--smartphone]",
        table: table([
          rows.design,
          row([c.participantMobile, yes, yes]),
          row([c.facilitatorMobile, yes, yes]),
          row([c.statementDrafts, yes, no]),
          row([
            c.liveAnalysis,
            supported(c.agoraLiveAnalysis),
            caveat(c.polisLiveAnalysis),
          ]),
          row([
            c.mobileResults,
            text(c.agoraMobileResults),
            text(c.polisMobileResults),
          ]),
          row([c.nativeApps, no, no]),
        ]),
      },
      {
        id: "access",
        title: c.access,
        icon: "icon-[lucide--key-round]",
        table: table([
          row([c.guest, yes, yes]),
          row([c.withAccount, yes, yes]),
          row([c.email, yes, no]),
          {
            ...row([c.emailDomains, availability("comingSoon"), no]),
            agoraFootnote: c.privateEmail,
          },
          {
            ...row([c.phone, text(c.linkedPhones), no]),
            agoraFootnote: c.phoneNote,
          },
          {
            ...row([c.passport, availability("previouslyAvailable"), no]),
            agoraFootnote: c.passportNote,
          },
          row([c.inviteCode, no, supported(c.experimental)]),
          row([c.allowlist, no, paid("Pro")]),
          row([c.externalSignIn, availability("planned"), paid("Pro")]),
        ]),
      },
      {
        id: "facilitation",
        title: c.facilitation,
        icon: "icon-[lucide--shield-check]",
        table: table([
          row([c.facilitatorDrafts, yes, no]),
          row([c.saveDetails, text(c.manualSave), text(c.saveOnBlur)]),
          row([c.openClose, yes, yes]),
          row([c.before, yes, yes]),
          row([c.after, yes, yes]),
        ]),
      },
      {
        id: "privacy",
        title: c.rightsLabel,
        icon: "icon-[lucide--user-round-check]",
        table: table([
          row([c.votes, yes, no]),
          row([c.contributions, yes, no]),
          row([c.deleteAccount, supported(c.inApp), text(c.deletionRequest)]),
        ]),
      },
      {
        id: "moderation",
        title: c.moderation,
        note: { heading: c.consistency, detail: c.moderationImpact },
        icon: "icon-[lucide--refresh-cw]",
        table: table([
          rows.moderationEffect,
          row([c.remaining, supported(c.removed), caveat(c.kept)]),
          row([c.afterWithdrawal, yes, notApplicable]),
          row([c.afterDeletion, yes, notApplicable]),
        ]),
      },
      {
        id: "languages",
        title: c.languageTitle,
        icon: "icon-[lucide--languages]",
        table: table([
          row([c.languages, count(locales.length), count(29)]),
          row([c.rtlLayout, supported(c.agoraRtl), caveat(c.polisRtl)]),
          multilingual,
          row([c.projectTranslation, yes, notApplicable]),
          row([c.activityTranslation, yes, no]),
          row([c.translations, yes, yes]),
          row([c.gatheringTranslation, yes, notApplicable]),
          row([c.rankingTranslation, yes, notApplicable]),
          row([c.surveyTranslation, yes, notApplicable]),
        ]),
      },
    ] satisfies ComparisonSection[],
    sharedSections: [
      {
        id: "community",
        title: c.community,
        icon: "icon-[lucide--panels-top-left]",
        note: { heading: c.branding, detail: c.brandingDetail },
        table: table([
          row([c.activities, yes, no]),
          row([c.project, yes, notApplicable]),
          row([c.address, yes, notApplicable]),
          row([c.credits, yes, notApplicable]),
          row([c.documents, yes, notApplicable]),
          row([c.discovery, yes, notApplicable]),
        ]),
      },
      {
        id: "organizations",
        title: c.organizations,
        icon: "icon-[lucide--building-2]",
        table: table([
          row([c.profile, yes, no]),
          row([c.portfolio, yes, notApplicable]),
          row([c.roles, yes, no]),
          row([c.ownership, yes, notApplicable]),
        ]),
      },
      {
        id: "communication",
        title: c.communication,
        icon: "icon-[lucide--mail]",
        table: table([
          row([c.optIn, yes, yes]),
          row([c.message, yes, no]),
          row([c.sending, supported(c.facilitator), caveat(c.reminders)]),
          row([c.reply, yes, no]),
          row([c.audience, yes, notApplicable]),
          row([c.unsubscribe, yes, yes]),
        ]),
      },
      {
        id: "surveys",
        title: c.surveyTitle,
        icon: "icon-[lucide--clipboard-list]",
        table: table([
          row([c.surveys, yes, no]),
          row([c.choices, yes, notApplicable]),
          row([c.breakdown, yes, notApplicable]),
          row([c.responses, yes, notApplicable]),
          row([c.suppress, yes, notApplicable]),
        ]),
      },
    ] satisfies ComparisonSection[],
    analysisSections: [
      {
        id: "ai",
        title: c.ai,
        note: { heading: c.aiNote, detail: c.aiDetail },
        icon: "icon-[lucide--sparkles]",
        table: table([
          row([c.seeds, yes, no]),
          row([c.labels, yes, paid(c.narratives)]),
          row([c.topics, availability("onRequest"), paid(c.integrated)]),
          row([
            c.reports,
            {
              kind: "availability",
              status: "onRequest",
              detail: c.localAnalysis,
            },
            paid(c.integrated),
          ]),
          row(["Jigsaw Sensemaker", text(c.conversion), text(c.conversion)]),
          row(["Talk to the City", text(c.conversion), text(c.conversion)]),
        ]),
      },
      {
        id: "exports",
        title: c.exports,
        note: { heading: c.closing, detail: c.closingDetail },
        icon: "icon-[lucide--file-spreadsheet]",
        table: table([
          row([c.formats, supported(c.workbook), caveat(c.csv)]),
          row([c.exportBasis, text(c.checkpointExport), text(c.currentExport)]),
          row([c.statistics, yes, yes]),
          row([c.configurations, yes, notApplicable]),
          row([c.scores, yes, no]),
          row([c.surveyExport, yes, notApplicable]),
          row([c.license, text("AGPL-3.0 / GPL-3.0"), text("AGPL-3.0")]),
        ]),
      },
    ] satisfies ComparisonSection[],
  };
}
