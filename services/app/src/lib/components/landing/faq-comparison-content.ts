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
  FaqComparisonRow,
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

function row([feature, agora = "✓", polis = "✕"]: [
  string,
  string?,
  string?,
]): FaqComparisonRow {
  return { feature, values: [agora, polis] };
}

function comparisonRows(c: typeof en) {
  const table = (rows: FaqComparisonRow[]): FaqComparison => ({
    paidPlan: c.paidPlan,
    notApplicable: c.notApplicable,
    limitation: c.limitation,
    firstColumnLabel: c.feature,
    columns: ["Agora", "Pol.is"],
    rows,
  });
  const mapping = row([c.map, "✓", "✓"]);
  const moderationEffect = row([
    c.excluded,
    `✓ ${c.remainingVotes}`,
    `⚠ ${c.removedVotes}`,
  ]);
  const gathering: FaqComparisonRow = { ...row([c.ideas]), kind: "gathering" };
  const opinionMapping: FaqComparisonRow = { ...mapping, kind: "polis" };
  const prioritizing: FaqComparisonRow = {
    ...row([c.rank]),
    kind: "prioritizing",
  };
  const projects = {
    ...row([c.projectSummary]),
    label: c.projectLabel,
    target: "community",
    icon: "icon-[lucide--folders]",
  };
  const rights = {
    ...row([c.rightsSummary]),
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
  const multilingual = row([c.multilingualSummary, "✓", "✓"]);
  return {
    ...c,
    summary: table([
      { ...rows.gathering, target: "gathering", groupHeading: c.activity },
      { ...rows.opinionMapping, target: "mapping" },
      { ...rows.prioritizing, target: "prioritization" },
      {
        ...row([
          c.verificationSummary,
          `✓ ${c.verificationMethods}`,
          `🔒 ${c.proSignIn}`,
        ]),
        groupHeading: c.participationTitle,
        label: c.verification,
        icon: "icon-[lucide--key-round]",
        target: "access",
      },
      {
        ...row([c.moderationSummary, "✓", "✓"]),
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
        ...row([c.organizationSummary]),
        label: c.organizationLabel,
        target: "organizations",
        icon: "icon-[lucide--building-2]",
      },
      {
        ...row([c.communicationSummary, c.writtenUpdates, c.alerts]),
        target: "communication",
        label: c.communicationLabel,
        icon: "icon-[lucide--mail]",
      },
      {
        ...row([c.surveySummary]),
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
          row([c.single, "✓", "✓"]),
          row([c.list]),
          row([c.personal]),
          row([c.visual, c.groupView, c.jointView]),
          row([c.visibility, c.timing, c.toggle]),
          row([c.division, c.ranked, c.distribution]),
          row([c.uncertainty, "✕", "✓"]),
          row([c.importance, "✕", "✓"]),
          row([c.agreement, "✓", "✓"]),
          row([c.rejection]),
        ]),
      },
      {
        id: "algorithms",
        title: c.algorithms,
        note: { heading: c.groupExample, detail: c.otherVotes },
        icon: "icon-[lucide--chart-no-axes-combined]",
        table: table([
          row([c.representative, c.tests, c.contrast]),
          row([c.consensus, c.opposition, c.rates]),
        ]),
      },
      {
        id: "grouping",
        title: c.grouping,
        icon: "icon-[lucide--history]",
        table: table([
          row([c.history]),
          row([c.checkpoints, "✓", "–"]),
          row([c.auto, "✓", "✓"]),
          row([c.preferred]),
          row([c.variants]),
          row([c.quality, "✓", "–"]),
        ]),
      },
      {
        id: "workflow",
        title: c.transitions,
        icon: "icon-[lucide--workflow]",
        note: { heading: c.independent, detail: c.sequence },
        table: table([
          row([c.manualSeeds, "✓", "✓"]),
          row([c.ideas]),
          row([c.generate, "✓", "–"]),
          row([c.rankStatements]),
          row([c.preselect, "✓", "–"]),
        ]),
      },
    ] satisfies ComparisonSection[],
    participationSections: [
      {
        id: "access",
        title: c.access,
        icon: "icon-[lucide--key-round]",
        table: table([
          row([c.guest, "✓", "✓"]),
          row([c.email]),
          row([c.emailDomains]),
          row([c.privateEmail]),
          row([c.phone]),
          row([c.passport]),
          row([c.allowlist, "✕", "🔒 Pro"]),
          row([c.externalSignIn, "✕", "🔒 Pro"]),
        ]),
      },
      {
        id: "facilitation",
        title: c.facilitation,
        icon: "icon-[lucide--shield-check]",
        table: table([
          row([c.openClose, "✓", "✓"]),
          row([c.before, "✓", "✓"]),
          row([c.after, "✓", "✓"]),
        ]),
      },
      {
        id: "privacy",
        title: c.rightsLabel,
        icon: "icon-[lucide--user-round-check]",
        table: table([
          row([c.votes]),
          row([c.contributions]),
          row([c.deleteAccount, `✓ ${c.inApp}`, c.deletionRequest]),
        ]),
      },
      {
        id: "moderation",
        title: c.moderation,
        note: { heading: c.consistency, detail: c.moderationImpact },
        icon: "icon-[lucide--refresh-cw]",
        table: table([
          rows.moderationEffect,
          row([c.remaining, `✓ ${c.removed}`, `⚠ ${c.kept}`]),
          row([c.afterWithdrawal, "✓", "–"]),
          row([c.afterDeletion, "✓", "–"]),
        ]),
      },
      {
        id: "languages",
        title: c.languageTitle,
        icon: "icon-[lucide--languages]",
        table: table([
          row([c.languages, String(locales.length), "29"]),
          multilingual,
          row([c.projectTranslation, "✓", "–"]),
          row([c.activityTranslation]),
          row([c.translations, "✓", "✓"]),
          row([c.gatheringTranslation, "✓", "–"]),
          row([c.rankingTranslation, "✓", "–"]),
          row([c.surveyTranslation, "✓", "–"]),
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
          row([c.activities]),
          row([c.project, "✓", "–"]),
          row([c.address, "✓", "–"]),
          row([c.credits, "✓", "–"]),
          row([c.documents, "✓", "–"]),
          row([c.discovery, "✓", "–"]),
        ]),
      },
      {
        id: "organizations",
        title: c.organizations,
        icon: "icon-[lucide--building-2]",
        table: table([
          row([c.profile]),
          row([c.portfolio, "✓", "–"]),
          row([c.roles]),
          row([c.ownership, "✓", "–"]),
        ]),
      },
      {
        id: "communication",
        title: c.communication,
        icon: "icon-[lucide--mail]",
        note: { heading: c.returnTitle, detail: c.returnDetail },
        table: table([
          row([c.optIn, "✓", "✓"]),
          row([c.message]),
          row([c.sending, c.facilitator, c.reminders]),
          row([c.reply]),
          row([c.audience, "✓", "–"]),
          row([c.unsubscribe, "✓", "✓"]),
        ]),
      },
      {
        id: "surveys",
        title: c.surveyTitle,
        icon: "icon-[lucide--clipboard-list]",
        table: table([
          row([c.surveys]),
          row([c.choices, "✓", "–"]),
          row([c.breakdown, "✓", "–"]),
          row([c.responses, "✓", "–"]),
          row([c.suppress, "✓", "–"]),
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
          row([c.seeds]),
          row([c.labels, "✓", `🔒 ${c.narratives}`]),
          row([c.topics, c.onRequest, `🔒 ${c.integrated}`]),
          row([
            c.reports,
            `${c.onRequest} · ${c.localAnalysis}`,
            `🔒 ${c.integrated}`,
          ]),
          row(["Jigsaw Sensemaker", c.conversion, c.conversion]),
          row(["Talk to the City", c.conversion, c.conversion]),
        ]),
      },
      {
        id: "exports",
        title: c.exports,
        note: { heading: c.closing, detail: c.closingDetail },
        icon: "icon-[lucide--file-spreadsheet]",
        table: table([
          row([c.formats, c.workbook, c.csv]),
          row([c.exportBasis, c.checkpointExport, c.currentExport]),
          row([c.statistics, "✓", "✓"]),
          row([c.configurations, "✓", "–"]),
          row([c.scores]),
          row([c.surveyExport, "✓", "–"]),
          row([c.license, "AGPL-3.0 / GPL-3.0", "AGPL-3.0"]),
        ]),
      },
    ] satisfies ComparisonSection[],
  };
}
