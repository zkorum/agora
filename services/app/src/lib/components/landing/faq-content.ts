import * as m from "#lib/paraglide/messages.js";
import type { locales } from "#lib/paraglide/runtime.js";
import { toLocale } from "#lib/paraglide/runtime.js";
import type { ConversationViewKind } from "$ui/shared/conversation-kinds.js";

import { getComparisonFaq } from "./faq-comparison-content.js";
import { facilitationSkillHref } from "./links.js";

export interface FaqItem {
  question: string;
  answer: string;
  bullets?: {
    lead: string;
    description: string;
  }[];
  closingLead?: string;
  closing?: string;
  comparison?: FaqComparison;
  conversationGuide?: true;
  prioritizationGuide?: "examples" | "picker";
}

export type FaqComparisonAvailability =
  "planned" | "comingSoon" | "previouslyAvailable" | "onRequest";

export interface FaqComparison {
  availability: Readonly<Record<FaqComparisonAvailability, string>>;
  paidPlan: string;
  notApplicable: string;
  limitation: string;
  firstColumnLabel: string;
  columns: readonly [string, string];
  rows: readonly FaqComparisonRow[];
}

export type FaqComparisonValue =
  | { kind: "yes"; text?: string }
  | { kind: "no" | "notApplicable" }
  | { kind: "paid" | "caveat" | "text"; text: string }
  | { kind: "availability"; status: FaqComparisonAvailability; detail?: string }
  | { kind: "count"; count: number };

export interface FaqComparisonRow {
  agoraFootnote?: string;
  target?: string;
  groupHeading?: string;
  label?: string;
  icon?: string;
  kind?: ConversationViewKind;
  feature: string;
  values: readonly [FaqComparisonValue, FaqComparisonValue];
}

export interface FaqGroup {
  title: string;
  items: FaqItem[];
}

interface FaqContent {
  groups: FaqGroup[];
}

type Locale = (typeof locales)[number];

function conversationQuestion(locale: Locale, closing: string): FaqItem {
  return {
    question: m.conversation_guide_title({}, { locale }),
    answer: "",
    conversationGuide: true,
    closing,
  };
}

function methodQuestions(locale: Locale): FaqItem[] {
  return [
    {
      question: m.landing_methods_question({}, { locale }),
      answer: m.landing_methods_try({}, { locale }),
      prioritizationGuide: "examples",
    },
    {
      question: m.landing_methods_heading({}, { locale }),
      answer: "",
      prioritizationGuide: "picker",
    },
  ];
}

export const faqContentByLocale: Record<Locale, FaqContent> = {
  en: {
    groups: [
      {
        title: "Using Agora",
        items: [
          {
            question: "Who is Agora for?",
            answer:
              "Any group that wants to hear everyone, find common ground and move forward together, whether it's making a decision, setting priorities or just collecting ideas.",
            bullets: [
              {
                lead: "Organizations:",
                description:
                  "bring out your team's best ideas and agree on what matters most",
              },
              {
                lead: "Communities & events:",
                description:
                  "turn audiences into participants, for livelier events and deeper conversations",
              },
              {
                lead: "Civic engagement:",
                description:
                  "bring many perspectives together to find ideas that work across divides",
              },
              {
                lead: "Policy and research:",
                description:
                  "work through conflicting interests and align stakeholders on a way forward",
              },
            ],
          },
          conversationQuestion(
            "en",
            `[Download the AI skill](${facilitationSkillHref}) or [read the facilitation guide](/resources/facilitation-guide).`,
          ),
          {
            question: "How does moderation work?",
            answer: [
              "You can moderate participant input at any time, with a reason. Moderated content stops receiving votes and is left out of new analyses. The content and your reason stay visible only in the Moderation History, so participants can see what was moderated and why. You can undo this. If someone keeps causing problems, you can restrict what they can do.",
              "Participants can report spam, misleading information, harassment, private information, or illegal content. For reports about published statements or responses, you see the reason and explanation, but not who sent the report. Only Agora reviews reports about activities or facilitator misconduct.",
            ].join("\n\n"),
            closingLead: "Need more control?",
            closing:
              "You can choose to approve contributions before they appear, for the whole project or a single activity. This slows participation, because people have to wait for your approval, so we recommend it only when you need it.",
          },
          {
            question: "Is Agora free to use?",
            answer:
              "Yes, Agora is free to use for now. AI-assisted activity creation and translation come with a limited usage allowance to keep operating costs manageable. For customized project setup, [request a quote](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "How Mapping Works",
        items: [
          {
            question: "How does Agora map opinions?",
            answer:
              "Participants vote agree, disagree, or unsure on statements. Agora then maps patterns in those votes, not the wording of the statements, to show where people cluster, where they diverge, and which statements receive support across different opinion groups. To build the map, Agora uses [Red Dwarf](https://github.com/polis-community/red-dwarf), an open-source machine-learning library, not a large language model (LLM). The analysis is deterministic: the same votes and settings produce the same map. That reproducibility makes the results easier to verify and more reliable for this task than relying on an LLM alone.",
          },
          {
            question: "What is the difference between consensus and majority?",
            answer:
              "A majority statement is supported by most participants overall. A consensus statement is supported across opinion groups, so it cannot simply override a smaller group. In Agora, consensus does not mean everyone agrees; it means the statement has legitimacy across the main differences in the room.",
          },
          {
            question: "What are opinion groups and bridging statements?",
            answer:
              "Opinion groups are clusters of participants who vote in similar ways. They are inferred from voting behavior, not from demographics or AI labels. Bridging statements are statements that different groups support, even when those same groups disagree on many other things.",
          },
          getComparisonFaq("en"),
          {
            question: "Is AI deciding the results?",
            answer:
              "No. Agora identifies opinion groups and finds common ground through deterministic analysis of voting patterns, not generative AI. Once the groups are identified, Mistral Large draws on the statements that best represent each group to give it a name and summarize its views. The names and summaries help explain the results; they don’t determine them. The original statements remain visible under each group, and activity owners can turn off AI summaries.",
          },
          {
            question: "We've reached consensus. What happens next?",
            answer:
              "Consensus shows what the group can support, but not what to do first. Move the strongest consensus and bridging proposals into Prioritizing. Participants rank the options, and Agora produces a shared priority list that can guide a roadmap, budget, action plan, or final decision. [See how a 30-person team used this process to co-write its AI charter](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "How Prioritizing Works",
        items: [
          ...methodQuestions("en"),
          {
            question: "What is Plural Voting?",
            answer: [
              "Plural Voting is an optional, experimental ranking for quadratic voting. It gives more weight to proposals that people from different groups support, so an idea backed by one large group doesn't automatically come first.",
              "The groups can come from a survey question, such as age or region, or from the opinion groups in a Mapping activity. Everyone votes as usual, and organizers can compare the Plural Voting ranking with the original one, which stays visible.",
              "It uses [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "Privacy & Trust",
        items: [
          {
            question: "Who can see my data and how I voted?",
            answer:
              "You take part under a username, which doesn't have to be your real name. Public results show totals, not how each person voted. We don't use advertising cookies or sell your data for advertising. Organizers can access more detail for their own projects. Our [Privacy Policy](/legal/privacy) explains who can see what.",
          },
          {
            question:
              "How does Agora verify eligibility without revealing personal data?",
            answer: [
              "Some projects need to check who is taking part. For these, Agora is compatible with [zero-knowledge proofs](https://en.wikipedia.org/wiki/Zero-knowledge_proof), which let you prove something about yourself without revealing the data behind it. For example, you can prove you're over 18 without sharing your date of birth.",
              "In past projects, participants have proven their citizenship, that they attended an event, or that they have an email address at a specific university or company. We set up the right proof for each project, so [contact us](mailto:hello@zkorum.com) to discuss yours.",
            ].join("\n\n"),
          },
          {
            question: "Does Agora offer end-to-end encryption?",
            answer:
              "End-to-end encryption is coming. It isn't available yet, and we'll explain what it covers when it launches.",
          },
          {
            question: "Is Agora GDPR compliant?",
            answer:
              "Agora is developed by ZKorum SAS in France and is designed around privacy by design, data minimization, user rights, and GDPR obligations.",
          },
        ],
      },
      {
        title: "Open Infrastructure",
        items: [
          {
            question: "Is Agora open source?",
            answer: [
              "Yes. Agora's code is available on [GitHub](https://github.com/zkorum/agora) under open-source licenses. We welcome audits, feedback, and contributions.",
              "Agora also builds on other open-source projects. Mapping uses [Red Dwarf](https://github.com/polis-community/red-dwarf), an opinion-mapping library that we help develop. It is directly inspired by [Pol.is](https://github.com/compdemocracy/polis), which is open source under the AGPL license. For pairwise comparison and best–worst scaling, Prioritizing uses [Solidago](https://solidago.tournesol.app/), developed by Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "We believe democracy needs digital infrastructure that anyone can use, modify, and improve. Our roadmap is open too: [help shape what we build next](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "Can Agora work with other tools?",
            answer:
              "Yes. Agora supports practical interoperability through imports, exports, embeds, APIs (under development), and open-source code. We also launched the [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). A W3C Community Group now develops it to help deliberation tools work together without depending on a single protocol.",
          },
        ],
      },
    ],
  },
  de: {
    groups: [
      {
        title: "Nutzung von Agora",
        items: [
          {
            question: "Für wen ist Agora gedacht?",
            answer:
              "Für alle Gruppen, die jede Stimme hören, Gemeinsamkeiten finden und gemeinsam vorankommen möchten – ob sie eine Entscheidung treffen, Prioritäten setzen oder einfach Ideen sammeln wollen.",
            bullets: [
              {
                lead: "Organisationen:",
                description:
                  "Bringen Sie die besten Ideen Ihres Teams ans Licht und einigen Sie sich darauf, was am wichtigsten ist.",
              },
              {
                lead: "Gemeinschaften und Veranstaltungen:",
                description:
                  "Beteiligen Sie Ihr Publikum aktiv. So werden Veranstaltungen lebendiger und Gespräche gehen mehr in die Tiefe.",
              },
              {
                lead: "Bürgerbeteiligung:",
                description:
                  "Bringen Sie unterschiedliche Perspektiven zusammen, um Ideen zu finden, die über Gegensätze hinweg überzeugen.",
              },
              {
                lead: "Politik und Forschung:",
                description:
                  "Wägen Sie widerstreitende Interessen ab und verständigen Sie sich mit den Beteiligten auf ein gemeinsames Vorgehen.",
              },
            ],
          },
          conversationQuestion(
            "de",
            `[Laden Sie den KI-Skill herunter](${facilitationSkillHref}) oder [lesen Sie den Moderationsleitfaden](/resources/facilitation-guide).`,
          ),
          {
            question: "Wie funktioniert die Moderation?",
            answer: [
              "Sie können Beiträge der Teilnehmenden jederzeit unter Angabe eines Grundes moderieren. Für moderierte Beiträge können keine weiteren Stimmen abgegeben werden. Bei neuen Analysen bleiben sie unberücksichtigt. Die Beiträge und Ihre Begründung sind nur noch im Moderationsverlauf sichtbar. So können die Teilnehmenden nachvollziehen, was moderiert wurde und warum. Sie können die Moderation rückgängig machen. Wenn jemand wiederholt Probleme verursacht, können Sie die Möglichkeiten dieser Person zur Teilnahme einschränken.",
              "Teilnehmende können Spam, irreführende Informationen, Belästigung, die Veröffentlichung privater Informationen oder rechtswidrige Inhalte melden. Bei Meldungen zu veröffentlichten Aussagen oder Antworten sehen Sie den Grund und die Erläuterung, aber nicht, wer die Meldung eingereicht hat. Meldungen zu Aktivitäten oder Fehlverhalten der Moderation prüft ausschließlich Agora.",
            ].join("\n\n"),
            closingLead: "Brauchen Sie mehr Kontrolle?",
            closing:
              "Sie können für das gesamte Projekt oder für eine einzelne Aktivität festlegen, dass Beiträge erst nach Ihrer Freigabe erscheinen. Die Wartezeit bremst die Beteiligung. Deshalb empfehlen wir diese Einstellung nur, wenn Sie sie wirklich brauchen.",
          },
          {
            question: "Kann ich Agora kostenlos nutzen?",
            answer:
              "Ja, vorerst ist die Nutzung von Agora kostenlos. Für die KI-gestützte Erstellung von Aktivitäten und für KI-Übersetzungen steht ein begrenztes Kontingent zur Verfügung, damit die Betriebskosten überschaubar bleiben. Wenn wir Ihr Projekt individuell für Sie einrichten sollen, [fordern Sie ein Angebot an](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "So entsteht ein Meinungsbild",
        items: [
          {
            question: "Wie erstellt Agora eine Meinungskarte?",
            answer:
              "Zu jeder Aussage wählen die Teilnehmenden „Stimme zu“, „Stimme nicht zu“ oder „Unsicher“. Agora wertet die Muster in diesen Stimmen aus, nicht den Wortlaut der Aussagen. Die Karte zeigt, wer ähnlich abstimmt, wo die Meinungen auseinandergehen und welche Aussagen gruppenübergreifend Unterstützung finden. Agora nutzt dafür [Red Dwarf](https://github.com/polis-community/red-dwarf), eine quelloffene Bibliothek für maschinelles Lernen, und kein großes Sprachmodell (LLM). Die Analyse ist deterministisch: Dieselben Stimmen und Einstellungen ergeben dieselbe Karte. Die Ergebnisse lassen sich so leichter überprüfen und sind für diese Aufgabe verlässlicher als die Einschätzung eines LLM allein.",
          },
          {
            question: "Was unterscheidet Konsens von einer Mehrheit?",
            answer:
              "Eine Aussage hat eine Mehrheit, wenn die meisten Teilnehmenden ihr zustimmen. Für einen Konsens braucht sie Rückhalt über Meinungsgruppen hinweg. Eine zahlenmäßig große Gruppe kann eine kleinere also nicht einfach überstimmen. Konsens bedeutet bei Agora nicht Einstimmigkeit, sondern Zustimmung über die wesentlichen Meinungsunterschiede hinweg.",
          },
          {
            question:
              "Was sind Meinungsgruppen und welche Aussagen verbinden sie?",
            answer:
              "Eine Meinungsgruppe besteht aus Personen, die ähnlich abgestimmt haben. Entscheidend ist ihr Abstimmungsverhalten, nicht ihre demografische Zugehörigkeit oder eine KI-Bezeichnung. Manche Aussagen finden in unterschiedlichen Gruppen Unterstützung, selbst wenn diese in vielen anderen Fragen uneins sind.",
          },
          getComparisonFaq("de"),
          {
            question: "Bestimmt eine KI die Ergebnisse?",
            answer:
              "Nein. Agora erkennt Meinungsgruppen und Gemeinsamkeiten durch eine deterministische Auswertung der Abstimmungsmuster, ohne generative KI. Erst danach benennt Mistral Large die Gruppen und fasst deren Sichtweisen anhand der jeweils charakteristischsten Aussagen zusammen. Namen und Zusammenfassungen erläutern das Ergebnis, sie bestimmen es nicht. Die ursprünglichen Aussagen bleiben bei jeder Gruppe sichtbar. Wer die Aktivität organisiert, kann die KI-Zusammenfassungen abschalten.",
          },
          {
            question: "Wir haben einen Konsens gefunden. Wie geht es weiter?",
            answer:
              "Ein Konsens zeigt, was die Gruppe mitträgt. Er sagt noch nichts darüber aus, was zuerst geschehen soll. Übernehmen Sie die Vorschläge mit dem breitesten Konsens und diejenigen, die am besten zwischen den Gruppen vermitteln, in die Priorisierung. Die Teilnehmenden ordnen die Optionen nach Wichtigkeit. Agora erstellt daraus eine gemeinsame Prioritätenliste. Sie kann als Grundlage für einen Zeitplan, ein Budget, einen Maßnahmenplan oder eine abschließende Entscheidung dienen. [So hat ein 30-köpfiges Team seine KI-Charta gemeinsam erarbeitet](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "So funktioniert die Priorisierung",
        items: [
          ...methodQuestions("de"),
          {
            question: "Was ist die plurale Abstimmung?",
            answer: [
              "Die plurale Abstimmung ist eine optionale, experimentelle Rangliste für die quadratische Abstimmung. Vorschläge, die von Menschen aus unterschiedlichen Gruppen unterstützt werden, erhalten mehr Gewicht. So landet eine Idee, hinter der eine einzige große Gruppe steht, nicht automatisch auf dem ersten Platz.",
              "Die Gruppen können sich aus den Antworten auf eine Umfragefrage ergeben, etwa zum Alter oder zur Region. Sie können auch die Meinungsgruppen aus einem Meinungsbild übernehmen. Alle stimmen wie gewohnt ab. Wer die Aktivität organisiert, kann die Rangliste der pluralen Abstimmung mit der ursprünglichen Rangliste vergleichen, die weiterhin sichtbar bleibt.",
              "Die Berechnung beruht auf [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "Datenschutz & Vertrauen",
        items: [
          {
            question:
              "Wer hat Zugriff auf meine Daten und kann sehen, wie ich abgestimmt habe?",
            answer:
              "Sie nehmen unter einem Benutzernamen teil, der nicht Ihr echter Name sein muss. Die öffentlichen Ergebnisse zeigen Gesamtzahlen, aber nicht, wie einzelne Personen abgestimmt haben. Wir verwenden keine Werbe-Cookies und verkaufen Ihre Daten nicht zu Werbezwecken. Wer ein Projekt organisiert, hat für dieses Projekt Zugriff auf detailliertere Informationen. Unsere [Datenschutzerklärung](/legal/privacy) erläutert, wer was sehen kann.",
          },
          {
            question:
              "Wie prüft Agora die Teilnahmeberechtigung, ohne personenbezogene Daten offenzulegen?",
            answer: [
              "Bei manchen Projekten muss geprüft werden, wer teilnimmt. Dafür unterstützt Agora [Zero-Knowledge-Beweise](https://en.wikipedia.org/wiki/Zero-knowledge_proof). Damit können Sie etwas über sich nachweisen, ohne die zugrunde liegenden Daten preiszugeben. Sie können zum Beispiel belegen, dass Sie über 18 sind, ohne Ihr Geburtsdatum anzugeben.",
              "In früheren Projekten haben Teilnehmende so ihre Staatsangehörigkeit nachgewiesen, ihre Teilnahme an einer Veranstaltung oder den Besitz einer E-Mail-Adresse bei einer bestimmten Universität oder einem bestimmten Unternehmen. Wir richten für jedes Projekt den passenden Nachweis ein. [Kontaktieren Sie uns](mailto:hello@zkorum.com), um Ihr Projekt zu besprechen.",
            ].join("\n\n"),
          },
          {
            question: "Bietet Agora Ende-zu-Ende-Verschlüsselung an?",
            answer:
              "Die Ende-zu-Ende-Verschlüsselung ist geplant, aber noch nicht verfügbar. Sobald wir sie einführen, erklären wir, was sie abdeckt.",
          },
          {
            question: "Ist Agora DSGVO-konform?",
            answer:
              "ZKorum SAS entwickelt Agora in Frankreich. Datenschutz durch Technikgestaltung, Datensparsamkeit, die Rechte der Nutzenden und die Vorgaben der DSGVO fließen in die Entwicklung ein.",
          },
        ],
      },
      {
        title: "Offene Infrastruktur",
        items: [
          {
            question: "Ist Agora Open Source?",
            answer: [
              "Ja. Der Quellcode von Agora steht auf [GitHub](https://github.com/zkorum/agora) unter freien Lizenzen zur Verfügung. Wir freuen uns über Prüfungen, Rückmeldungen und Beiträge.",
              "Agora baut auch auf anderen Open-Source-Projekten auf. Für das Meinungsbild nutzt Agora [Red Dwarf](https://github.com/polis-community/red-dwarf), eine Bibliothek zum Erstellen von Meinungskarten, die wir mitentwickeln. Ihr direktes Vorbild ist [Pol.is](https://github.com/compdemocracy/polis), dessen Quellcode unter der AGPL steht. Für die Methoden „Paarvergleich“ und „Beste – schlechteste Option“ nutzt Agora bei der Priorisierung [Solidago](https://solidago.tournesol.app/), entwickelt von Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "Demokratie braucht aus unserer Sicht eine digitale Infrastruktur, die alle nutzen, verändern und verbessern können. Auch unsere Entwicklungsplanung ist öffentlich. [Entscheiden Sie mit, woran wir als Nächstes arbeiten](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "Lässt sich Agora mit anderen Werkzeugen verbinden?",
            answer:
              "Ja. Importe, Exporte, Einbettungen und der offene Quellcode ermöglichen den Austausch; APIs sind in Entwicklung. Wir haben auch den [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/) angestoßen. Eine W3C Community Group entwickelt ihn weiter, damit Werkzeuge für gemeinsame Beratungen zusammenarbeiten können, ohne von einem einzigen Protokoll abzuhängen.",
          },
        ],
      },
    ],
  },
  hi: {
    groups: [
      {
        title: "Agora का उपयोग करना",
        items: [
          {
            question: "Agora किसके लिए है?",
            answer:
              "चाहे कोई फ़ैसला लेना हो, प्राथमिकताएँ तय करनी हों या सिर्फ़ विचार जुटाने हों, Agora उन सभी समूहों के लिए है जो सबकी बात सुनना, सहमति के बिंदु खोजना और मिलकर आगे बढ़ना चाहते हैं।",
            bullets: [
              {
                lead: "संगठन:",
                description:
                  "अपनी टीम के बेहतरीन विचार सामने लाएँ और मिलकर तय करें कि सबसे ज़रूरी क्या है",
              },
              {
                lead: "समुदाय और कार्यक्रम:",
                description:
                  "दर्शकों को भी चर्चा में शामिल करें ताकि कार्यक्रम और जीवंत हों और बातचीत में गहराई आए",
              },
              {
                lead: "नागरिक भागीदारी:",
                description:
                  "अलग-अलग नज़रियों को साथ लाकर ऐसे विचार खोजें जो मतभेदों के बावजूद सबके काम आएँ",
              },
              {
                lead: "नीति और शोध:",
                description:
                  "परस्पर विरोधी हितों पर विचार करें और आगे की राह पर सभी पक्षों के बीच सहमति बनाएँ",
              },
            ],
          },
          conversationQuestion(
            "hi",
            `[एआई स्किल डाउनलोड करें](${facilitationSkillHref}) या [संचालन मार्गदर्शिका पढ़ें](/resources/facilitation-guide)।`,
          ),
          {
            question: "मॉडरेशन कैसे काम करता है?",
            answer: [
              "आप किसी भी समय कारण बताकर प्रतिभागियों के योगदान का मॉडरेशन कर सकते हैं। इसके बाद उस सामग्री पर मतदान बंद हो जाता है और उसे नए विश्लेषणों में शामिल नहीं किया जाता। सामग्री और आपका बताया कारण केवल “मॉडरेशन का इतिहास” में दिखाई देते हैं, ताकि प्रतिभागी देख सकें कि किस सामग्री का मॉडरेशन हुआ और क्यों। आप यह कार्रवाई वापस ले सकते हैं। अगर कोई बार-बार समस्या खड़ी करता है, तो आप उसकी गतिविधियों पर पाबंदी लगा सकते हैं।",
              "प्रतिभागी स्पैम, भ्रामक जानकारी, उत्पीड़न, निजी जानकारी या अवैध सामग्री की रिपोर्ट कर सकते हैं। प्रकाशित कथनों या जवाबों की रिपोर्ट में आपको कारण और स्पष्टीकरण दिखाई देते हैं, लेकिन रिपोर्ट भेजने वाले की पहचान नहीं। गतिविधियों या संचालक के अनुचित व्यवहार से जुड़ी रिपोर्ट की समीक्षा केवल Agora करता है।",
            ].join("\n\n"),
            closingLead: "और नियंत्रण चाहिए?",
            closing:
              "आप पूरी परियोजना के लिए या किसी एक गतिविधि के लिए तय कर सकते हैं कि योगदान आपकी स्वीकृति के बाद ही दिखाई दें। इससे भागीदारी की रफ़्तार धीमी पड़ती है क्योंकि लोगों को आपकी स्वीकृति का इंतज़ार करना पड़ता है। इसलिए हम ज़रूरत पड़ने पर ही इस विकल्प का इस्तेमाल करने की सलाह देते हैं।",
          },
          {
            question: "क्या Agora का इस्तेमाल मुफ़्त है?",
            answer:
              "हाँ, फ़िलहाल Agora का इस्तेमाल मुफ़्त है। संचालन का खर्च काबू में रखने के लिए एआई की मदद से गतिविधियाँ बनाने और अनुवाद करने की एक सीमा है। अपनी ज़रूरतों के मुताबिक परियोजना तैयार करवाने के लिए [खर्च का अनुमान माँगें](mailto:hello@zkorum.com)।",
          },
        ],
      },
      {
        title: "राय का मानचित्रण कैसे होता है",
        items: [
          {
            question: "Agora राय का मानचित्रण कैसे करता है?",
            answer:
              "हर कथन पर प्रतिभागी “सहमत”, “असहमत” या “तय नहीं” चुनते हैं। Agora कथनों के शब्दों के बजाय मतदान के रुझानों के आधार पर मानचित्र बनाता है। मानचित्र दिखाता है कि किन लोगों की राय मिलती है, कहाँ मतभेद हैं और किन कथनों को अलग-अलग मत समूहों का समर्थन मिलता है। इसे बनाने के लिए Agora [Red Dwarf](https://github.com/polis-community/red-dwarf) नाम की ओपन-सोर्स मशीन लर्निंग लाइब्रेरी इस्तेमाल करता है, किसी बड़े भाषा मॉडल (LLM) का इस्तेमाल नहीं करता। विश्लेषण का तरीका ऐसा है कि समान मतों और सेटिंग्स से हर बार वही मानचित्र बनता है। इससे नतीजों को जाँचना आसान होता है और इस काम के लिए वे अकेले LLM पर निर्भर रहने से अधिक भरोसेमंद होते हैं।",
          },
          {
            question: "सहमति और बहुमत में क्या अंतर है?",
            answer:
              "बहुमत का मतलब है कि कुल प्रतिभागियों में से अधिकांश किसी कथन का समर्थन करते हैं। सहमति के लिए उस कथन को अलग-अलग मत समूहों का समर्थन चाहिए। इसलिए बड़ा समूह केवल अपनी संख्या के बल पर छोटे समूह की राय को दरकिनार नहीं कर सकता। Agora में सहमति का अर्थ यह नहीं कि हर व्यक्ति सहमत है, बल्कि यह है कि मुख्य मतभेदों के बावजूद उस कथन को समर्थन मिला है।",
          },
          {
            question: "मत समूह क्या हैं और उन्हें कौन-से कथन जोड़ते हैं?",
            answer:
              "एक मत समूह में वे प्रतिभागी होते हैं जिनके मतदान के रुझान मिलते हैं। समूह बनाने का आधार उनके मत हैं, न कि उनकी जनसांख्यिकीय जानकारी या एआई का दिया हुआ नाम। कुछ कथनों को अलग-अलग समूहों का समर्थन मिल जाता है, भले ही वे कई दूसरे मुद्दों पर असहमत हों।",
          },
          getComparisonFaq("hi"),
          {
            question: "क्या नतीजे एआई तय करता है?",
            answer:
              "नहीं। मत समूहों और सहमति के बिंदुओं की पहचान के लिए Agora तय नियमों के अनुसार मतदान के रुझानों का विश्लेषण करता है। इसमें जनरेटिव एआई का इस्तेमाल नहीं होता। समूह बनने के बाद Mistral Large उन कथनों की मदद लेता है जो हर समूह का सबसे अच्छा प्रतिनिधित्व करते हैं। इनके आधार पर वह समूह को एक नाम देता है और उसकी राय का सार लिखता है। ये नाम और सार नतीजे समझने में मदद करते हैं, उन्हें तय नहीं करते। हर समूह के नीचे मूल कथन दिखाई देते हैं। गतिविधि के मालिक एआई सारांश बंद कर सकते हैं।",
          },
          {
            question: "सहमति बन गई है। अब आगे क्या करें?",
            answer:
              "सहमति से पता चलता है कि समूह किन प्रस्तावों का समर्थन कर सकता है, लेकिन यह तय नहीं होता कि पहले क्या किया जाए। जिन प्रस्तावों पर सबसे ज़्यादा सहमति बनी है और जो अलग-अलग मत समूहों को सबसे अच्छी तरह जोड़ते हैं, उन्हें प्राथमिकता निर्धारण में ले जाएँ। प्रतिभागी विकल्पों को प्राथमिकता के क्रम में रखते हैं और Agora प्राथमिकताओं की एक साझा सूची बनाता है। इसके आधार पर आप आगे की रूपरेखा, बजट या कार्ययोजना बना सकते हैं या अंतिम फ़ैसला ले सकते हैं। [देखें कि कैसे 30 लोगों की एक टीम ने इसी तरीके से अपना एआई चार्टर मिलकर लिखा](/resources/ai-charter-workshop)।",
          },
        ],
      },
      {
        title: "प्राथमिकता निर्धारण कैसे होता है",
        items: [
          ...methodQuestions("hi"),
          {
            question: "बहुल मतदान क्या है?",
            answer: [
              "बहुल मतदान द्विघात मतदान के नतीजों की रैंकिंग का एक वैकल्पिक, प्रायोगिक तरीका है। इसमें उन प्रस्तावों को ज़्यादा महत्त्व मिलता है जिनका समर्थन अलग-अलग समूहों के लोग करते हैं। इससे किसी एक बड़े समूह के समर्थन के बल पर ही कोई विचार अपने आप पहले स्थान पर नहीं आ जाता।",
              "समूह किसी सर्वेक्षण में उम्र या क्षेत्र जैसे किसी सवाल के जवाबों के आधार पर बनाए जा सकते हैं। आप राय के मानचित्रण की गतिविधि में पहचाने गए मत समूह भी इस्तेमाल कर सकते हैं। सभी लोग हमेशा की तरह वोट देते हैं। मूल रैंकिंग भी दिखाई देती रहती है, ताकि आयोजक उससे बहुल मतदान की रैंकिंग की तुलना कर सकें।",
              "इसमें [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507) का इस्तेमाल होता है।",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "गोपनीयता और विश्वास",
        items: [
          {
            question:
              "मेरा डेटा कौन देख सकता है और किसे पता चल सकता है कि मैंने कैसे वोट दिया?",
            answer:
              "आप एक उपयोगकर्ता नाम से भाग लेते हैं। यह आपका असली नाम होना ज़रूरी नहीं है। सार्वजनिक नतीजों में वोटों की कुल संख्या दिखती है, यह नहीं कि किसने कैसे वोट दिया। हम विज्ञापन के लिए न तो कुकीज़ इस्तेमाल करते हैं और न ही आपका डेटा बेचते हैं। आयोजक अपनी परियोजनाओं के बारे में ज़्यादा जानकारी देख सकते हैं। कौन क्या देख सकता है, इसका ब्यौरा हमारी [गोपनीयता नीति](/legal/privacy) में है।",
          },
          {
            question:
              "Agora निजी जानकारी उजागर किए बिना पात्रता की जाँच कैसे करता है?",
            answer: [
              "कुछ परियोजनाओं में यह जाँचना ज़रूरी होता है कि कौन भाग ले रहा है। ऐसी परियोजनाओं में Agora के साथ [शून्य-ज्ञान प्रमाणों](https://en.wikipedia.org/wiki/Zero-knowledge_proof) का इस्तेमाल किया जा सकता है। इनसे आप अपने बारे में कोई बात साबित कर सकते हैं, बिना वह जानकारी साझा किए जिस पर प्रमाण आधारित है। उदाहरण के लिए, आप अपनी जन्मतिथि बताए बिना साबित कर सकते हैं कि आपकी उम्र 18 साल से ज़्यादा है।",
              "पिछली परियोजनाओं में प्रतिभागियों ने अपनी नागरिकता साबित की है, किसी कार्यक्रम में अपनी मौजूदगी का प्रमाण दिया है या यह साबित किया है कि उनके पास किसी खास विश्वविद्यालय या कंपनी का ईमेल पता है। हम हर परियोजना के लिए उपयुक्त प्रमाण की व्यवस्था करते हैं। अपनी परियोजना पर चर्चा करने के लिए [हमसे संपर्क करें](mailto:hello@zkorum.com)।",
            ].join("\n\n"),
          },
          {
            question: "क्या Agora में एंड-टू-एंड एन्क्रिप्शन उपलब्ध है?",
            answer:
              "एंड-टू-एंड एन्क्रिप्शन अभी उपलब्ध नहीं है। हम यह सुविधा लाने वाले हैं। जब यह शुरू होगी, तब हम बताएँगे कि इसके दायरे में क्या-क्या आएगा।",
          },
          {
            question: "क्या Agora GDPR के अनुरूप है?",
            answer:
              "Agora को फ़्रांस में ZKorum SAS विकसित करता है। इसे बनाते समय शुरू से ही निजता की रक्षा, केवल आवश्यक डेटा के संग्रह, उपयोगकर्ताओं के अधिकारों और GDPR के दायित्वों को ध्यान में रखा जाता है।",
          },
        ],
      },
      {
        title: "खुला बुनियादी ढाँचा",
        items: [
          {
            question: "क्या Agora ओपन सोर्स है?",
            answer: [
              "हाँ। Agora का कोड [GitHub](https://github.com/zkorum/agora) पर ओपन-सोर्स लाइसेंस के तहत उपलब्ध है। हम समुदाय को इसकी जाँच करने, सुझाव देने और योगदान करने के लिए आमंत्रित करते हैं।",
              "Agora में दूसरी ओपन-सोर्स परियोजनाओं का भी इस्तेमाल होता है। राय के मानचित्रण के लिए हम [Red Dwarf](https://github.com/polis-community/red-dwarf) लाइब्रेरी इस्तेमाल करते हैं और इसे विकसित करने में भी योगदान देते हैं। इसकी प्रेरणा सीधे [Pol.is](https://github.com/compdemocracy/polis) से मिली है, जो AGPL लाइसेंस के तहत ओपन सोर्स है। प्राथमिकता निर्धारण में जोड़ी में तुलना और सबसे अधिक और सबसे कम पसंद के आकलन के लिए [Solidago](https://solidago.tournesol.app/) का इस्तेमाल होता है। इसे Tournesol ([https://tournesol.app/](https://tournesol.app/)) ने विकसित किया है।",
              "हमारा मानना है कि लोकतंत्र के लिए ऐसा डिजिटल ढाँचा ज़रूरी है जिसे कोई भी इस्तेमाल कर सके, बदल सके और बेहतर बना सके। हमारे विकास की योजना भी सार्वजनिक है। [आगे क्या बनाया जाए, यह तय करने में मदद करें](/activity/nRAynpw)।",
            ].join("\n\n"),
          },
          {
            question: "क्या Agora दूसरे टूल के साथ काम कर सकता है?",
            answer:
              "हाँ। डेटा इम्पोर्ट और एक्सपोर्ट करने, सामग्री एम्बेड करने और खुले स्रोत कोड की मदद से Agora को दूसरे टूल से जोड़ा जा सकता है। API पर भी काम चल रहा है। हमने [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/) की शुरुआत की थी। अब एक W3C सामुदायिक समूह इसे विकसित कर रहा है, ताकि विचार-विमर्श के अलग-अलग टूल किसी एक प्रोटोकॉल पर निर्भर हुए बिना साथ काम कर सकें।",
          },
        ],
      },
    ],
  },
  fr: {
    groups: [
      {
        title: "Utiliser Agora",
        items: [
          {
            question: "À qui s’adresse Agora ?",
            answer:
              "À tout groupe qui souhaite donner la parole à chacun, trouver un terrain d’entente et avancer ensemble, que ce soit pour prendre une décision, fixer des priorités ou simplement recueillir des idées.",
            bullets: [
              {
                lead: "Organisations :",
                description:
                  "faites émerger les meilleures idées de votre équipe et mettez-vous d’accord sur ce qui compte le plus",
              },
              {
                lead: "Communautés et événements :",
                description:
                  "faites participer votre public pour rendre vos événements plus vivants et approfondir les échanges",
              },
              {
                lead: "Participation citoyenne :",
                description:
                  "croisez les points de vue pour trouver des idées qui rassemblent au-delà des clivages",
              },
              {
                lead: "Politiques publiques et recherche :",
                description:
                  "conciliez des intérêts divergents et aidez les parties prenantes à s’accorder sur la marche à suivre",
              },
            ],
          },
          conversationQuestion(
            "fr",
            `[Téléchargez l’outil de préparation pour l’IA](${facilitationSkillHref}) ou [lisez le guide de facilitation](/resources/facilitation-guide).`,
          ),
          {
            question: "Comment fonctionne la modération ?",
            answer: [
              "Vous pouvez modérer les contributions des participants à tout moment en indiquant le motif de votre décision. Les contenus modérés ne sont plus soumis au vote et sont exclus des nouvelles analyses. Ces contenus et le motif de votre décision restent visibles uniquement dans l’historique de modération. Les participants peuvent ainsi voir ce qui a été modéré et pourquoi. Vous pouvez revenir sur votre décision. Si une personne continue de poser problème, vous pouvez limiter les actions qu’elle peut effectuer.",
              "Les participants peuvent signaler du spam, des informations trompeuses, du harcèlement, des informations privées ou des contenus illégaux. Lorsqu’une proposition ou une réponse publiée fait l’objet d’un signalement, vous en voyez le motif et l’explication, mais pas l’identité de la personne qui l’a envoyé. Seule l’équipe d’Agora examine les signalements concernant une activité ou le comportement inapproprié d’un facilitateur.",
            ].join("\n\n"),
            closingLead: "Besoin de plus de contrôle ?",
            closing:
              "Vous pouvez choisir d’approuver les contributions avant leur publication, pour tout le projet ou pour une seule activité. Comme les participants doivent alors attendre votre approbation, les échanges ralentissent. Nous vous recommandons donc de réserver cette option aux situations qui l’exigent.",
          },
          {
            question: "L’utilisation d’Agora est-elle gratuite ?",
            answer:
              "Oui, l’utilisation d’Agora est gratuite pour le moment. Pour maîtriser les coûts de fonctionnement, nous limitons l’utilisation de l’IA pour la création d’activités et la traduction au moyen de quotas. Pour une configuration sur mesure de votre projet, [demandez un devis](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "Fonctionnement de la Cartographie",
        items: [
          {
            question: "Comment Agora cartographie-t-il les opinions ?",
            answer:
              "Pour chaque proposition, les participants votent « D’accord », « Pas d’accord » ou « Incertain ». Agora s’appuie sur les tendances qui se dégagent des votes, sans tenir compte de la formulation des propositions. La carte montre ainsi quels participants votent de façon similaire, sur quels points leurs avis divergent et quelles propositions recueillent le soutien de plusieurs groupes d’opinion. Pour établir cette carte, Agora utilise [Red Dwarf](https://github.com/polis-community/red-dwarf), une bibliothèque open source d’apprentissage automatique, et non un grand modèle de langage (LLM). L’analyse est déterministe : les mêmes votes et paramètres produisent la même carte. Cette reproductibilité rend les résultats plus faciles à vérifier et plus fiables pour cette tâche que si l’on s’en remettait uniquement à un LLM.",
          },
          {
            question: "Quelle est la différence entre consensus et majorité ?",
            answer:
              "Une proposition majoritaire recueille le soutien de plus de la moitié des participants, tous groupes confondus. Une proposition consensuelle recueille des soutiens dans les différents groupes d’opinion. Le poids du nombre ne suffit donc pas à écarter l’avis d’un groupe minoritaire. Sur Agora, le consensus n’exige pas l’unanimité ; il signifie que la proposition est légitime au-delà des principaux clivages entre participants.",
          },
          {
            question:
              "Que sont les groupes d’opinion et les propositions passerelles ?",
            answer:
              "Les groupes d’opinion rassemblent des participants qui votent de manière similaire. Agora les identifie à partir des votes, sans utiliser de données démographiques ni de catégories attribuées par l’IA. Les propositions passerelles sont soutenues par différents groupes, même lorsque ces groupes sont en désaccord sur de nombreux autres points.",
          },
          getComparisonFaq("fr"),
          {
            question: "L’IA décide-t-elle des résultats ?",
            answer:
              "Non. Agora identifie les groupes d’opinion et fait ressortir les points d’accord grâce à une analyse déterministe des tendances de vote, sans IA générative. Ce n’est qu’ensuite que Mistral Large s’appuie sur les propositions les plus représentatives de chaque groupe pour lui donner un nom et résumer ses points de vue. Ces noms et résumés aident à comprendre les résultats, sans les déterminer. Les propositions d’origine restent visibles sous chaque groupe, et les propriétaires de l’activité peuvent désactiver les résumés par IA.",
          },
          {
            question: "Nous avons trouvé un consensus. Et maintenant ?",
            answer:
              "Le consensus montre ce que le groupe peut soutenir, mais ne dit pas par où commencer. Transférez les propositions consensuelles et les propositions passerelles les plus soutenues dans une activité de Priorisation. Les participants classent les options et Agora établit une liste de priorités communes qui peut guider l’élaboration d’une feuille de route, d’un budget ou d’un plan d’action, ou éclairer la décision finale. [Découvrez comment une équipe de 30 personnes a suivi cette démarche pour rédiger ensemble une charte sur l’utilisation de l’IA](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Fonctionnement de la Priorisation",
        items: [
          ...methodQuestions("fr"),
          {
            question: "Qu’est-ce que le vote plural ?",
            answer: [
              "Le vote plural est un mode de classement expérimental proposé en option pour le vote quadratique. Il donne plus de poids aux propositions soutenues par des personnes de différents groupes. Ainsi, une idée soutenue par un seul grand groupe n’arrive pas automatiquement en tête.",
              "Les groupes peuvent être définis à partir des réponses à une même question dans un questionnaire, par exemple sur l’âge ou la région, ou correspondre aux groupes d’opinion d’une activité de cartographie. Chacun vote comme d’habitude et les organisateurs peuvent comparer le classement issu du vote plural au classement d’origine, qui reste visible.",
              "Le vote plural repose sur la méthode [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "Confidentialité et confiance",
        items: [
          {
            question: "Qui peut voir mes données et savoir comment j’ai voté ?",
            answer:
              "Vous participez sous un nom d’utilisateur qui peut être différent de votre vrai nom. Les résultats publics affichent les totaux, sans indiquer comment chaque personne a voté. Nous n’utilisons pas de cookies publicitaires et ne vendons pas vos données à des fins publicitaires. Les organisateurs ont accès à davantage de détails pour leurs propres projets. Notre [politique de confidentialité](/legal/privacy) précise qui peut voir quelles informations.",
          },
          {
            question:
              "Comment Agora vérifie-t-il mon droit de participer sans révéler mes données personnelles ?",
            answer: [
              "Certains projets exigent de vérifier qui participe. Dans ce cas, Agora permet d’utiliser des [preuves à divulgation nulle de connaissance](https://en.wikipedia.org/wiki/Zero-knowledge_proof) pour prouver un fait vous concernant sans révéler les données qui l’établissent. Par exemple, vous pouvez prouver que vous avez plus de 18 ans sans communiquer votre date de naissance.",
              "Dans des projets précédents, des participants ont pu prouver leur citoyenneté, leur présence à un événement ou le fait qu’ils disposaient d’une adresse e-mail dans une université ou une entreprise donnée. Nous mettons en place la preuve adaptée à chaque projet. [Contactez-nous](mailto:hello@zkorum.com) pour discuter du vôtre.",
            ].join("\n\n"),
          },
          {
            question: "Agora propose-t-il le chiffrement de bout en bout ?",
            answer:
              "Le chiffrement de bout en bout est prévu, mais il n’est pas encore disponible. Nous préciserons ce qu’il protège lors de son lancement.",
          },
          {
            question: "Agora est-il conforme au RGPD ?",
            answer:
              "ZKorum SAS développe Agora en France en intégrant dès la conception la protection de la vie privée, la minimisation des données, les droits des utilisateurs et les obligations du RGPD.",
          },
        ],
      },
      {
        title: "Infrastructure ouverte",
        items: [
          {
            question: "Agora est-il open source ?",
            answer: [
              "Oui. Le code d’Agora est disponible sur [GitHub](https://github.com/zkorum/agora) sous licences open source. Nous encourageons les audits, les retours et les contributions de la communauté.",
              "Agora s’appuie aussi sur d’autres projets open source. La Cartographie utilise [Red Dwarf](https://github.com/polis-community/red-dwarf), une bibliothèque de cartographie des opinions que nous contribuons à développer. Elle s’inspire directement de [Pol.is](https://github.com/compdemocracy/polis), un logiciel open source sous licence AGPL. Pour la comparaison par paires et la méthode du meilleur et du pire, la Priorisation utilise [Solidago](https://solidago.tournesol.app/), développé par Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "Nous défendons l’idée que la démocratie a besoin d’une infrastructure numérique que chacun peut utiliser, modifier et améliorer. Notre feuille de route est également ouverte : [contribuez à définir les prochaines évolutions d’Agora](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "Agora peut-il fonctionner avec d’autres outils ?",
            answer:
              "Oui. Agora facilite l’interopérabilité grâce à l’importation et à l’exportation de données, à l’intégration dans des pages web, à ses API (en cours de développement) et à son code open source. Nous avons aussi lancé le [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). Un groupe communautaire du W3C le développe désormais pour que les outils de délibération puissent fonctionner ensemble sans dépendre d’un protocole unique.",
          },
        ],
      },
    ],
  },
  es: {
    groups: [
      {
        title: "Usar Agora",
        items: [
          {
            question: "¿Para quién es Agora?",
            answer:
              "Para cualquier grupo que quiera escuchar a todo el mundo, encontrar puntos en común y avanzar en conjunto, ya sea para tomar una decisión, fijar prioridades o simplemente recopilar ideas.",
            bullets: [
              {
                lead: "Organizaciones:",
                description:
                  "saca a la luz las mejores ideas de tu equipo y acuerda con él qué es lo más importante",
              },
              {
                lead: "Comunidades y eventos:",
                description:
                  "haz que el público participe para dar más vida a los eventos y profundizar en las conversaciones",
              },
              {
                lead: "Participación ciudadana:",
                description:
                  "reúne perspectivas diversas para encontrar ideas que funcionen para personas con posturas distintas",
              },
              {
                lead: "Políticas públicas e investigación:",
                description:
                  "concilia intereses contrapuestos y ayuda a las partes implicadas a acordar cómo avanzar",
              },
            ],
          },
          conversationQuestion(
            "es",
            `[Descarga la habilidad de IA](${facilitationSkillHref}) o [lee la guía de facilitación](/resources/facilitation-guide).`,
          ),
          {
            question: "¿Cómo funciona la moderación?",
            answer: [
              "Puedes moderar las contribuciones de los participantes en cualquier momento indicando el motivo. El contenido moderado deja de recibir votos y no se incluye en nuevos análisis. Tanto el contenido como el motivo solo quedan visibles en el historial de moderación, donde los participantes pueden ver qué se moderó y por qué. Puedes deshacer esta acción. Si alguien sigue causando problemas, puedes limitar lo que puede hacer.",
              "Los participantes pueden denunciar spam, información engañosa, acoso, divulgación de información privada o contenido ilegal. Si se denuncia una afirmación o una respuesta publicada, verás el motivo y la explicación, pero no quién presentó la denuncia. Solo Agora revisa las denuncias sobre actividades o conductas indebidas de los facilitadores.",
            ].join("\n\n"),
            closingLead: "¿Necesitas más control?",
            closing:
              "Puedes exigir tu aprobación antes de que se publiquen las contribuciones, tanto para todo el proyecto como para una sola actividad. Como los participantes tienen que esperar a que las apruebes, esto ralentiza la participación. Por eso, solo lo recomendamos cuando sea necesario.",
          },
          {
            question: "¿Es gratis usar Agora?",
            answer:
              "Sí, por ahora puedes usar Agora gratis. Para mantener los costes operativos bajo control, hay un límite de uso para la creación de actividades y la traducción con ayuda de IA. Si necesitas una configuración personalizada para tu proyecto, [solicita un presupuesto](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "Cómo funciona el mapeo",
        items: [
          {
            question: "¿Cómo mapea Agora las opiniones?",
            answer:
              "Los participantes votan «De acuerdo», «En desacuerdo» o «No sé» ante cada afirmación. Agora crea un mapa a partir de los patrones de voto, no de la redacción de las afirmaciones, para mostrar cómo se agrupan los participantes, en qué discrepan y qué afirmaciones reciben el apoyo de distintos grupos de opinión. Para crear el mapa, Agora utiliza [Red Dwarf](https://github.com/polis-community/red-dwarf), una biblioteca de aprendizaje automático de código abierto, no un modelo de lenguaje de gran tamaño (LLM). El análisis es determinista: los mismos votos y parámetros producen el mismo mapa. Esta reproducibilidad hace que los resultados sean más fáciles de verificar y más fiables para esta tarea que si se usara solo un LLM.",
          },
          {
            question: "¿Cuál es la diferencia entre consenso y mayoría?",
            answer:
              "Una afirmación mayoritaria cuenta con el apoyo de la mayoría de los participantes en su conjunto. Una afirmación de consenso recibe apoyo de los distintos grupos de opinión, por lo que no basta con que una mayoría se imponga a un grupo más pequeño. En Agora, el consenso no significa que todo el mundo esté de acuerdo, sino que la afirmación goza de legitimidad entre quienes mantienen las principales posturas en debate.",
          },
          {
            question:
              "¿Qué son los grupos de opinión y las afirmaciones puente?",
            answer:
              "Los grupos de opinión son grupos de participantes que votan de forma similar. Se infieren del comportamiento de voto, no de datos demográficos ni etiquetas de IA. Las afirmaciones puente son afirmaciones que distintos grupos apoyan, incluso cuando esos mismos grupos discrepan en muchas otras cosas.",
          },
          getComparisonFaq("es"),
          {
            question: "¿La IA decide los resultados?",
            answer:
              "No. Agora identifica los grupos de opinión y sus puntos en común mediante un análisis determinista de los patrones de voto, no con IA generativa. Una vez formados los grupos, Mistral Large se basa en las afirmaciones más representativas de cada uno para darle un nombre y resumir sus puntos de vista. Los nombres y resúmenes ayudan a interpretar los resultados, pero no los determinan. Las afirmaciones originales siguen visibles debajo de cada grupo y los propietarios de la actividad pueden desactivar los resúmenes con IA.",
          },
          {
            question: "Ya hemos llegado a un consenso. ¿Y ahora qué?",
            answer:
              "El consenso indica qué puede apoyar el grupo, pero no qué hacer primero. Pasa las propuestas de consenso y las propuestas puente con más apoyo a Priorización. Los participantes ordenan las opciones y Agora genera una lista de prioridades compartidas que puede orientar una hoja de ruta, un presupuesto, un plan de acción o una decisión final. [Descubre cómo un equipo de 30 personas redactó en conjunto su carta de uso de la IA con este proceso](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Cómo funciona la priorización",
        items: [
          ...methodQuestions("es"),
          {
            question: "¿Qué es el voto plural?",
            answer: [
              "El voto plural es una clasificación experimental y opcional para la votación cuadrática. Da más peso a las propuestas que reciben el apoyo de personas de distintos grupos, de modo que una idea respaldada por un solo grupo numeroso no queda automáticamente en primer lugar.",
              "Los grupos pueden definirse a partir de las respuestas a una pregunta de encuesta, por ejemplo sobre la edad o la región, o de los grupos de opinión de una actividad de mapeo. Todo el mundo vota como de costumbre y los organizadores pueden comparar la clasificación del voto plural con la original, que sigue visible.",
              "Utiliza el método [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "Privacidad y confianza",
        items: [
          {
            question: "¿Quién puede ver mis datos y cómo he votado?",
            answer:
              "Participas con un nombre de usuario que no tiene por qué ser tu nombre real. Los resultados públicos muestran los totales, no cómo votó cada persona. No usamos cookies publicitarias ni vendemos tus datos con fines publicitarios. Los organizadores pueden consultar información más detallada sobre sus propios proyectos. Nuestra [Política de privacidad](/legal/privacy) explica quién puede ver qué información.",
          },
          {
            question:
              "¿Cómo verifica Agora que cumples los requisitos para participar sin revelar datos personales?",
            answer: [
              "En algunos proyectos es necesario comprobar quién participa. Para estos casos, Agora es compatible con las [pruebas de conocimiento cero](https://en.wikipedia.org/wiki/Zero-knowledge_proof), que te permiten demostrar algo sobre ti sin revelar los datos que lo acreditan. Por ejemplo, puedes demostrar que tienes más de 18 años sin compartir tu fecha de nacimiento.",
              "En proyectos anteriores, los participantes han demostrado su ciudadanía, que asistieron a un evento o que tienen una dirección de correo electrónico de una universidad o empresa concreta. Configuramos la prueba adecuada para cada proyecto. [Ponte en contacto con nosotros](mailto:hello@zkorum.com) para hablar del tuyo.",
            ].join("\n\n"),
          },
          {
            question: "¿Ofrece Agora cifrado de extremo a extremo?",
            answer:
              "Tenemos previsto incorporar el cifrado de extremo a extremo. Aún no está disponible. Cuando lo lancemos, explicaremos qué abarca.",
          },
          {
            question: "¿Agora cumple con el RGPD?",
            answer:
              "ZKorum SAS desarrolla Agora en Francia teniendo en cuenta la privacidad desde el diseño, la minimización de datos, los derechos de las personas usuarias y las obligaciones del RGPD.",
          },
        ],
      },
      {
        title: "Infraestructura abierta",
        items: [
          {
            question: "¿Agora es de código abierto?",
            answer: [
              "Sí. El código de Agora está disponible en [GitHub](https://github.com/zkorum/agora) bajo licencias de código abierto. Animamos a la comunidad a auditar el código, enviar comentarios y contribuir.",
              "Agora también se basa en otros proyectos de código abierto. Mapeo utiliza [Red Dwarf](https://github.com/polis-community/red-dwarf), una biblioteca de mapeo de opiniones que ayudamos a desarrollar. Se inspira directamente en [Pol.is](https://github.com/compdemocracy/polis), un proyecto de código abierto con licencia AGPL. Para la comparación por pares y la escala de mejor y peor opción, Priorización utiliza [Solidago](https://solidago.tournesol.app/), desarrollado por Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "Creemos que la democracia necesita una infraestructura digital que cualquiera pueda usar, modificar y mejorar. Nuestra hoja de ruta también es abierta: [ayúdanos a decidir qué desarrollaremos a continuación](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "¿Agora puede funcionar con otras herramientas?",
            answer:
              "Sí. Agora admite interoperabilidad práctica mediante importaciones, exportaciones, contenido incrustado, API en desarrollo y código abierto. También lanzamos la iniciativa [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). Un grupo comunitario del W3C la desarrolla ahora para que las herramientas de deliberación puedan funcionar juntas sin depender de un único protocolo.",
          },
        ],
      },
    ],
  },
  ar: {
    groups: [
      {
        title: "استخدام أغورا",
        items: [
          {
            question: "لمن صُمّمت أغورا؟",
            answer:
              "لكل مجموعة تريد أن تسمع آراء الجميع وتجد أرضية مشتركة وتمضي قدمًا معًا، سواء كان هدفها اتخاذ قرار أو تحديد الأولويات أو مجرد جمع الأفكار.",
            bullets: [
              {
                lead: "المنظمات:",
                description:
                  "استخرجوا أفضل أفكار فريقكم واتفقوا على ما يهمّكم أكثر",
              },
              {
                lead: "المجتمعات والفعاليات:",
                description:
                  "حوّلوا الحضور إلى مشاركين لتصبح فعالياتكم أكثر حيوية ونقاشاتكم أعمق",
              },
              {
                lead: "المشاركة المدنية:",
                description:
                  "اجمعوا وجهات نظر متنوعة للتوصل إلى أفكار تناسب الأطراف المختلفة رغم انقساماتها",
              },
              {
                lead: "السياسات والبحوث:",
                description:
                  "وفّقوا بين المصالح المتعارضة وساعدوا الأطراف المعنية على الاتفاق على الخطوات المقبلة",
              },
            ],
          },
          conversationQuestion(
            "ar",
            `[نزّل مهارة الذكاء الاصطناعي](${facilitationSkillHref}) أو [اقرأ دليل التيسير](/resources/facilitation-guide).`,
          ),
          {
            question: "كيف يجري الإشراف على المحتوى؟",
            answer: [
              "يمكنك اتخاذ إجراء إشرافي بشأن أي مساهمة في أي وقت، مع توضيح السبب. يتوقف التصويت على المحتوى الذي اتخذت إجراءً بشأنه، ويُستبعد من التحليلات الجديدة. ولا يظهر المحتوى وسبب الإجراء إلا في سجل الإشراف، ليتمكّن المشاركون من معرفة المحتوى المعني وسبب الإجراء. يمكنك التراجع عن هذا الإجراء. وإذا استمرّ أحد المشاركين في إثارة المشكلات، يمكنك تقييد ما يُسمح له بفعله.",
              "يمكن للمشاركين الإبلاغ عن المحتوى المزعج أو المعلومات المضللة أو المضايقات أو المعلومات الخاصة أو المحتوى غير القانوني. في البلاغات المتعلقة بالعبارات أو الإجابات المنشورة، يظهر لك سبب البلاغ والشرح المرفق به دون هوية من قدّمه. وتتولى أغورا وحدها مراجعة البلاغات المتعلقة بالأنشطة أو بسوء تصرف أحد الميسّرين.",
            ].join("\n\n"),
            closingLead: "هل تحتاج إلى مزيد من التحكم؟",
            closing:
              "يمكنك اشتراط موافقتك على المساهمات قبل ظهورها، على مستوى المشروع بأكمله أو لنشاط واحد. يُبطئ هذا الخيار المشاركة لأن المشاركين يضطرون إلى انتظار موافقتك، لذا ننصح به عند الحاجة فقط.",
          },
          {
            question: "هل استخدام أغورا مجاني؟",
            answer:
              "نعم، استخدام أغورا مجاني حاليًا. ولضبط تكاليف التشغيل، نضع حدًا لاستخدام الذكاء الاصطناعي في إنشاء الأنشطة والترجمة. لإعداد مشروعك بما يناسب احتياجاتك، [اطلب عرض سعر](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "كيف تُرسم خريطة الآراء",
        items: [
          {
            question: "كيف ترسم أغورا خريطة الآراء؟",
            answer:
              "يصوّت المشاركون على العبارات باختيار «أوافق» أو «لا أوافق» أو «غير متأكد». ثم تحلّل أغورا أنماط التصويت، لا صياغة العبارات، لتوضّح كيف يتجمّع المشاركون، وأين تختلف آراؤهم، وأيّ العبارات تحظى بدعم من مجموعات رأي مختلفة. ولرسم الخريطة، تعتمد أغورا على مكتبة التعلّم الآلي مفتوحة المصدر [Red Dwarf](https://github.com/polis-community/red-dwarf)، لا على نموذج لغوي كبير (LLM). التحليل حتمي: الأصوات والإعدادات نفسها تعطي الخريطة نفسها. وتسهّل قابلية إعادة إنتاج النتائج التحقّق منها، وتجعلها أكثر موثوقية لهذه المهمة مقارنةً بالاعتماد على نموذج لغوي كبير وحده.",
          },
          {
            question: "ما الفرق بين التوافق والأغلبية؟",
            answer:
              "تحظى العبارة بتأييد الأغلبية إذا أيّدها معظم المشاركين إجمالًا. أما التوافق فيتطلّب تأييدًا من مختلف مجموعات الرأي، فلا يكفي تفوّق مجموعة عددًا لتجاهل رأي مجموعة أصغر. وفي أغورا، لا يعني التوافق أن الجميع متفقون، بل أن العبارة تحظى بقبول يتجاوز أبرز الخلافات بين المشاركين.",
          },
          {
            question: "ما مجموعات الرأي والعبارات الجسرية؟",
            answer:
              "تضمّ كل مجموعة رأي مشاركين تتشابه أنماط تصويتهم. وتتحدّد هذه المجموعات بناءً على طريقة تصويت المشاركين، لا على خصائصهم الديموغرافية أو التسميات التي يضعها الذكاء الاصطناعي. والعبارات الجسرية هي عبارات تؤيّدها مجموعات مختلفة حتى لو اختلفت في مسائل كثيرة أخرى.",
          },
          getComparisonFaq("ar"),
          {
            question: "هل يقرر الذكاء الاصطناعي النتائج؟",
            answer:
              "لا. تحدّد أغورا مجموعات الرأي وتكشف الأرضية المشتركة بتحليل حتمي لأنماط التصويت، لا باستخدام الذكاء الاصطناعي التوليدي. وبعد تحديد المجموعات، يستند نموذج Mistral Large إلى العبارات الأكثر تمثيلًا لكل مجموعة ليمنحها اسمًا ويلخّص وجهات نظرها. تُسهّل الأسماء والملخصات فهم النتائج، لكنها لا تحدّدها. وتظلّ العبارات الأصلية ظاهرة تحت كل مجموعة، ويمكن لمالكي النشاط تعطيل ملخصات الذكاء الاصطناعي.",
          },
          {
            question: "توصّلنا إلى توافق. ما الخطوة التالية؟",
            answer:
              "يوضّح التوافق ما يمكن للمجموعة تأييده، لكنه لا يحدّد ما ينبغي البدء به. انقل أقوى المقترحات التوافقية والجسرية إلى نشاط تحديد الأولويات. يرتّب المشاركون الخيارات، وتُعدّ أغورا قائمة أولويات مشتركة يمكن الاسترشاد بها لوضع خارطة طريق أو ميزانية أو خطة عمل أو لاتخاذ قرار نهائي. [اكتشف كيف استخدم فريق من 30 شخصًا هذه العملية لكتابة ميثاقه للذكاء الاصطناعي معًا](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "كيف تُحدَّد الأولويات",
        items: [
          ...methodQuestions("ar"),
          {
            question: "ما هو التصويت التعددي؟",
            answer: [
              "التصويت التعددي طريقة تجريبية اختيارية لترتيب نتائج التصويت التربيعي. يمنح وزنًا أكبر للمقترحات التي يؤيّدها أشخاص من مجموعات مختلفة، فلا تتصدّر فكرة الترتيب تلقائيًا لمجرد أن مجموعة كبيرة واحدة تؤيّدها.",
              "يمكن تحديد المجموعات بناءً على إجابات المشاركين عن سؤال في الاستبيان، مثل سؤال عن العمر أو المنطقة، أو استخدام مجموعات الرأي من نشاط رسم خريطة الآراء. يصوّت الجميع كالمعتاد، ويمكن للمنظّمين مقارنة ترتيب التصويت التعددي بالترتيب الأصلي الذي يظلّ ظاهرًا.",
              "يعتمد التصويت التعددي على طريقة [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "الخصوصية والثقة",
        items: [
          {
            question: "من يمكنه الاطّلاع على بياناتي ومعرفة كيف صوّتُّ؟",
            answer:
              "تشارك باسم مستخدم لا يُشترط أن يكون اسمك الحقيقي. تُظهر النتائج العامة مجموع الأصوات دون الكشف عن كيفية تصويت كل شخص. لا نستخدم ملفات تعريف الارتباط الإعلانية ولا نبيع بياناتك لأغراض إعلانية. ويمكن للمنظّمين الاطّلاع على تفاصيل إضافية تخصّ مشاريعهم. توضّح [سياسة الخصوصية](/legal/privacy) البيانات التي يمكن لكل طرف الاطّلاع عليها.",
          },
          {
            question:
              "كيف تتحقّق أغورا من أهلية المشاركة دون كشف البيانات الشخصية؟",
            answer: [
              "تتطلّب بعض المشاريع التحقّق من أهلية المشاركين. ولهذه المشاريع، تدعم أغورا [براهين المعرفة الصفرية](https://en.wikipedia.org/wiki/Zero-knowledge_proof) التي تتيح لك إثبات أمر يخصّك دون كشف البيانات التي يستند إليها البرهان. يمكنك مثلًا إثبات أن عمرك يتجاوز 18 عامًا دون الإفصاح عن تاريخ ميلادك.",
              "في مشاريع سابقة، أثبت مشاركون جنسيتهم أو حضورهم فعالية أو امتلاكهم عنوان بريد إلكتروني لدى جامعة أو شركة معيّنة. نُعدّ البرهان المناسب لكل مشروع، لذا [تواصل معنا](mailto:hello@zkorum.com) لمناقشة احتياجات مشروعك.",
            ].join("\n\n"),
          },
          {
            question: "هل توفّر أغورا التشفير من طرف إلى طرف؟",
            answer:
              "نعتزم توفير التشفير من طرف إلى طرف. لم يتوفّر بعد، وسنوضّح ما يشمله عند إطلاقه.",
          },
          {
            question: "هل تمتثل أغورا للائحة العامة لحماية البيانات (GDPR)؟",
            answer:
              "تطوّر شركة ZKorum SAS في فرنسا منصة أغورا. ويراعي تصميم المنصة حماية الخصوصية منذ البداية، وتقليل البيانات إلى الحد الأدنى، وحقوق المستخدمين، والالتزامات التي تفرضها اللائحة العامة لحماية البيانات.",
          },
        ],
      },
      {
        title: "بنية تحتية مفتوحة",
        items: [
          {
            question: "هل أغورا مفتوحة المصدر؟",
            answer: [
              "نعم. شفرة أغورا متاحة على [GitHub](https://github.com/zkorum/agora) بموجب تراخيص مفتوحة المصدر. نرحّب بتدقيق الشفرة وبملاحظاتكم ومساهماتكم.",
              "تعتمد أغورا أيضًا على مشاريع أخرى مفتوحة المصدر. يستخدم نشاط رسم خريطة الآراء مكتبة [Red Dwarf](https://github.com/polis-community/red-dwarf) التي نساهم في تطويرها لرسم خرائط الآراء. وهذه المكتبة مستوحاة مباشرةً من [Pol.is](https://github.com/compdemocracy/polis)، وهو مشروع مفتوح المصدر بموجب ترخيص AGPL. وللمقارنة الزوجية ومقياس الأفضل والأسوأ، يستخدم نشاط تحديد الأولويات مكتبة [Solidago](https://solidago.tournesol.app/) التي طوّرها فريق Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "نؤمن بأن الديمقراطية تحتاج إلى بنية تحتية رقمية يستطيع أي شخص استخدامها وتعديلها وتحسينها. وخارطة طريقنا مفتوحة أيضًا: [ساهم في تحديد ما نطوّره لاحقًا](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "هل يمكن أن تعمل أغورا مع أدوات أخرى؟",
            answer:
              "نعم. تتيح أغورا التكامل مع أدوات أخرى عبر الاستيراد والتصدير والتضمين وواجهات برمجة التطبيقات (قيد التطوير) والشفرة مفتوحة المصدر. أطلقنا أيضًا مبادرة [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). وتتولى الآن مجموعة مجتمعية ضمن W3C تطويرها كي تتمكن أدوات المداولة من العمل معًا دون الاعتماد على بروتوكول واحد.",
          },
        ],
      },
    ],
  },
  fa: {
    groups: [
      {
        title: "استفاده از آگورا",
        items: [
          {
            question: "آگورا برای چه کسانی است؟",
            answer:
              "برای هر گروهی که می‌خواهد صدای همه را بشنود، زمینهٔ مشترک پیدا کند و با هم پیش برود؛ چه برای تصمیم‌گیری، چه برای تعیین اولویت‌ها و چه صرفاً برای گردآوری ایده‌ها.",
            bullets: [
              {
                lead: "سازمان‌ها:",
                description:
                  "بهترین ایده‌های اعضای تیمتان را پیدا کنید و بر سر آنچه بیشترین اهمیت را دارد به توافق برسید",
              },
              {
                lead: "انجمن‌ها و رویدادها:",
                description:
                  "مخاطبان را به مشارکت‌کنندگان فعال تبدیل کنید تا رویدادها پویاتر و گفت‌وگوها عمیق‌تر شوند",
              },
              {
                lead: "مشارکت مدنی:",
                description:
                  "دیدگاه‌های گوناگون را کنار هم بگذارید تا ایده‌هایی پیدا کنید که با وجود اختلاف‌نظرها برای گروه‌های مختلف کارساز باشند",
              },
              {
                lead: "سیاست‌گذاری و پژوهش:",
                description:
                  "منافع متعارض را بررسی کنید و ذی‌نفعان را بر سر راهی برای ادامهٔ کار به توافق برسانید",
              },
            ],
          },
          conversationQuestion(
            "fa",
            `[مهارت هوش مصنوعی را دانلود کنید](${facilitationSkillHref}) یا [راهنمای تسهیل‌گری را بخوانید](/resources/facilitation-guide).`,
          ),
          {
            question: "نظارت بر محتوا چگونه انجام می‌شود؟",
            answer: [
              "هر زمان بخواهید، می‌توانید با ذکر دلیل مطالب ارسالی شرکت‌کنندگان را کنار بگذارید. از آن پس دیگر نمی‌توان به این مطالب رأی داد و در تحلیل‌های جدید هم لحاظ نمی‌شوند. مطالب و دلیل شما فقط در «تاریخچهٔ نظارت» قابل مشاهده‌اند تا شرکت‌کنندگان ببینند چه چیزی را به چه دلیلی کنار گذاشته‌اید. می‌توانید این اقدام را لغو کنید. اگر کسی همچنان مشکل ایجاد کند، می‌توانید فعالیت‌های او را محدود کنید.",
              "شرکت‌کنندگان می‌توانند هرزنامه، اطلاعات گمراه‌کننده، آزار و اذیت، اطلاعات خصوصی یا محتوای غیرقانونی را گزارش کنند. در گزارش‌های مربوط به گزاره‌ها یا پاسخ‌های منتشرشده، دلیل و توضیح گزارش را می‌بینید، اما هویت گزارش‌دهنده را نمی‌بینید. فقط آگورا به گزارش‌های مربوط به فعالیت‌ها یا رفتار نادرست تسهیل‌گران رسیدگی می‌کند.",
            ].join("\n\n"),
            closingLead: "به کنترل بیشتری نیاز دارید؟",
            closing:
              "می‌توانید برای کل پروژه یا یک فعالیت مشخص، انتشار مطالب ارسالی را به تأیید قبلی خودتان مشروط کنید. چون افراد باید منتظر تأیید شما بمانند، روند مشارکت کندتر می‌شود. به همین دلیل، این گزینه را فقط در صورت نیاز توصیه می‌کنیم.",
          },
          {
            question: "آیا استفاده از آگورا رایگان است؟",
            answer:
              "بله، استفاده از آگورا فعلاً رایگان است. برای کنترل هزینه‌های عملیاتی، استفاده از هوش مصنوعی برای ایجاد فعالیت و ترجمه سهمیهٔ محدودی دارد. برای راه‌اندازی پروژه متناسب با نیازهایتان، [درخواست برآورد هزینه کنید](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "نقشه‌برداری چگونه انجام می‌شود؟",
        items: [
          {
            question: "آگورا چگونه نقشهٔ دیدگاه‌ها را ترسیم می‌کند؟",
            answer:
              "شرکت‌کنندگان به گزاره‌ها با گزینه‌های «موافقم»، «مخالفم» یا «مطمئن نیستم» رأی می‌دهند. آگورا از الگوهای رأی‌گیری، نه از متن گزاره‌ها، نقشه‌ای ترسیم می‌کند که نشان می‌دهد چه کسانی رأی‌های مشابهی دارند، کجا اختلاف‌نظر هست و کدام گزاره‌ها در میان گروه‌های دیدگاهی مختلف حمایت می‌شوند. آگورا برای ترسیم این نقشه از کتابخانهٔ متن‌باز یادگیری ماشین [Red Dwarf](https://github.com/polis-community/red-dwarf) استفاده می‌کند، نه از مدل زبانی بزرگ (LLM). تحلیل قطعی است: رأی‌ها و تنظیمات یکسان، نقشهٔ یکسانی به دست می‌دهند. بازتولیدپذیری، بررسی درستی نتایج را آسان‌تر می‌کند و در این کاربرد، این روش از اتکا به یک مدل زبانی بزرگ به‌تنهایی قابل‌اعتمادتر است.",
          },
          {
            question: "تفاوت اجماع و اکثریت چیست؟",
            answer:
              "گزاره‌ای که حمایت اکثریت را دارد، در مجموع مورد تأیید بیشتر شرکت‌کنندگان است. اما گزارهٔ اجماعی در میان گروه‌های دیدگاهی مختلف حامی دارد؛ بنابراین نمی‌توان صرفاً به اتکای تعداد آرا، نظر گروهی کوچک‌تر را نادیده گرفت. در آگورا، اجماع به معنای موافقت همه نیست؛ یعنی با وجود اختلاف‌نظرهای اصلی در جمع، گزاره در میان گروه‌های مختلف مقبولیت دارد.",
          },
          {
            question: "گروه‌های دیدگاهی و گزاره‌های پل‌ساز چیستند؟",
            answer:
              "گروه‌های دیدگاهی از شرکت‌کنندگانی تشکیل می‌شوند که به شکل مشابه رأی می‌دهند. این گروه‌ها از الگوهای رأی‌گیری به دست می‌آیند، نه از داده‌های جمعیت‌شناختی یا برچسب‌های هوش مصنوعی. گزاره‌های پل‌ساز گزاره‌هایی هستند که گروه‌های مختلف از آن‌ها حمایت می‌کنند، حتی وقتی همان گروه‌ها درباره بسیاری از موضوعات دیگر اختلاف دارند.",
          },
          getComparisonFaq("fa"),
          {
            question: "آیا هوش مصنوعی نتیجه‌ها را تعیین می‌کند؟",
            answer:
              "خیر. آگورا گروه‌های دیدگاهی و زمینهٔ مشترک را با تحلیل قطعی الگوهای رأی‌گیری مشخص می‌کند، نه با هوش مصنوعی مولد. پس از مشخص‌شدن گروه‌ها، مدل Mistral Large بر پایهٔ گزاره‌هایی که دیدگاه هر گروه را بهتر از همه بازتاب می‌دهند، برای آن گروه نامی انتخاب می‌کند و دیدگاه‌هایش را خلاصه می‌کند. این نام‌ها و خلاصه‌ها به فهم نتایج کمک می‌کنند، اما آن‌ها را تعیین نمی‌کنند. گزاره‌های اصلی همچنان در بخش هر گروه دیده می‌شوند و مالکان فعالیت می‌توانند خلاصه‌های هوش مصنوعی را غیرفعال کنند.",
          },
          {
            question: "به اجماع رسیدیم. گام بعدی چیست؟",
            answer:
              "اجماع نشان می‌دهد گروه از چه پیشنهادهایی می‌تواند حمایت کند، اما مشخص نمی‌کند کدام را باید اول اجرا کرد. از میان پیشنهادهای اجماعی و پل‌ساز، آن‌هایی را که بیشترین حمایت را دارند به «اولویت‌بندی» منتقل کنید. شرکت‌کنندگان گزینه‌ها را رتبه‌بندی می‌کنند و آگورا فهرستی از اولویت‌های مشترک تهیه می‌کند که می‌تواند مبنای تدوین نقشهٔ راه، تنظیم بودجه، تهیهٔ برنامهٔ عملیاتی یا تصمیم‌گیری نهایی باشد. [ببینید چگونه اعضای یک تیم ۳۰ نفره با این فرایند منشور هوش مصنوعی خود را با هم نوشتند](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "اولویت‌بندی چگونه انجام می‌شود؟",
        items: [
          ...methodQuestions("fa"),
          {
            question: "رأی‌گیری کثرت‌گرا چیست؟",
            answer: [
              "رأی‌گیری کثرت‌گرا روشی اختیاری و آزمایشی برای رتبه‌بندی نتایج رأی‌گیری درجه‌دوم است. این روش به پیشنهادهایی که افراد گروه‌های مختلف از آن‌ها حمایت می‌کنند وزن بیشتری می‌دهد تا ایده‌ای صرفاً به پشتوانهٔ یک گروه بزرگ خودبه‌خود در رتبهٔ اول قرار نگیرد.",
              "گروه‌ها را می‌توان بر اساس پاسخ به یک پرسش نظرسنجی، مثلاً دربارهٔ سن یا منطقهٔ محل سکونت، یا بر اساس گروه‌های دیدگاهی یک فعالیت نقشه‌برداری تعیین کرد. همه طبق معمول رأی می‌دهند و برگزارکنندگان می‌توانند رتبه‌بندی رأی‌گیری کثرت‌گرا را با رتبه‌بندی اصلی که همچنان قابل مشاهده است مقایسه کنند.",
              "در این روش از [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507) استفاده می‌شود.",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "حریم خصوصی و اعتماد",
        items: [
          {
            question:
              "چه کسانی می‌توانند داده‌هایم را ببینند و بدانند چطور رأی داده‌ام؟",
            answer:
              "شما با نام کاربری شرکت می‌کنید و لازم نیست این نام، نام واقعی‌تان باشد. نتایج عمومی مجموع آرا را نشان می‌دهند، نه رأی تک‌تک افراد را. ما از کوکی‌های تبلیغاتی استفاده نمی‌کنیم و داده‌های شما را برای تبلیغات نمی‌فروشیم. برگزارکنندگان به جزئیات بیشتری دربارهٔ پروژه‌های خود دسترسی دارند. در [سیاست حریم خصوصی](/legal/privacy) توضیح داده‌ایم چه کسانی به چه اطلاعاتی دسترسی دارند.",
          },
          {
            question:
              "آگورا چگونه بدون افشای داده‌های شخصی بررسی می‌کند که آیا شرایط شرکت را دارم؟",
            answer: [
              "در برخی پروژه‌ها لازم است بررسی شود چه کسانی شرکت می‌کنند. آگورا برای این پروژه‌ها از [براهین دانش صفر](https://en.wikipedia.org/wiki/Zero-knowledge_proof) پشتیبانی می‌کند. با این روش می‌توانید چیزی را دربارهٔ خودتان ثابت کنید، بی‌آنکه داده‌های مبنای آن را فاش کنید. مثلاً می‌توانید بدون اعلام تاریخ تولدتان ثابت کنید که بیش از ۱۸ سال دارید.",
              "در پروژه‌های گذشته، شرکت‌کنندگان با این روش تابعیت خود، حضورشان در یک رویداد یا داشتن نشانی ایمیل در دانشگاه یا شرکتی مشخص را ثابت کرده‌اند. ما روش اثبات مناسب هر پروژه را راه‌اندازی می‌کنیم. برای گفت‌وگو دربارهٔ پروژه‌تان [با ما تماس بگیرید](mailto:hello@zkorum.com).",
            ].join("\n\n"),
          },
          {
            question: "آیا آگورا رمزنگاری سرتاسری ارائه می‌دهد؟",
            answer:
              "رمزنگاری سرتاسری هنوز در دسترس نیست و در آینده به آگورا اضافه می‌شود. هنگام عرضه توضیح خواهیم داد که چه مواردی را پوشش می‌دهد.",
          },
          {
            question: "آیا آگورا با GDPR سازگار است؟",
            answer:
              "شرکت ZKorum SAS در فرانسه آگورا را توسعه می‌دهد. طراحی آگورا از ابتدا بر پایهٔ حفظ حریم خصوصی، کمینه‌سازی داده‌ها، رعایت حقوق کاربران و الزامات GDPR بوده است.",
          },
        ],
      },
      {
        title: "زیرساخت باز",
        items: [
          {
            question: "آیا آگورا متن‌باز است؟",
            answer: [
              "بله. کد آگورا در [GitHub](https://github.com/zkorum/agora) تحت مجوزهای متن‌باز در دسترس است. ما از ممیزی، بازخورد و مشارکت شما استقبال می‌کنیم.",
              "آگورا از پروژه‌های متن‌باز دیگری هم بهره می‌برد. در نقشه‌برداری از [Red Dwarf](https://github.com/polis-community/red-dwarf) استفاده می‌کنیم، کتابخانه‌ای برای ترسیم نقشهٔ دیدگاه‌ها که در توسعهٔ آن مشارکت داریم. این کتابخانه مستقیماً از [Pol.is](https://github.com/compdemocracy/polis) الهام گرفته است، پروژه‌ای متن‌باز با مجوز AGPL. در اولویت‌بندی، برای مقایسهٔ دوتایی و مقایسهٔ بهترین و بدترین از [Solidago](https://solidago.tournesol.app/) استفاده می‌کنیم که Tournesol ([https://tournesol.app/](https://tournesol.app/)) آن را توسعه داده است.",
              "ما معتقدیم دموکراسی به زیرساخت دیجیتالی نیاز دارد که هر کسی بتواند از آن استفاده کند، تغییرش دهد و بهترش کند. نقشهٔ راه ما هم باز است: [در شکل‌دادن به آنچه در آینده می‌سازیم نقش داشته باشید](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "آیا آگورا با ابزارهای دیگر کار می‌کند؟",
            answer:
              "بله. آگورا از طریق وارد کردن داده‌ها، گرفتن خروجی، جاسازی محتوا، APIها (در حال توسعه) و کد متن‌باز، امکان کار با ابزارهای دیگر را فراهم می‌کند. ما همچنین ابتکار [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/) را راه‌اندازی کردیم. اکنون یک گروه جامعه‌محور در W3C آن را توسعه می‌دهد تا ابزارهای هم‌اندیشی بتوانند بدون وابستگی به یک پروتکل واحد با هم کار کنند.",
          },
        ],
      },
    ],
  },
  he: {
    groups: [
      {
        title: "שימוש ב־Agora",
        items: [
          {
            question: "למי Agora מיועדת?",
            answer:
              "לכל קבוצה שרוצה לשמוע את כולם, למצוא מכנה משותף ולהתקדם יחד, בין אם המטרה היא לקבל החלטה, לקבוע סדרי עדיפויות או פשוט לאסוף רעיונות.",
            bullets: [
              {
                lead: "ארגונים:",
                description:
                  "להעלות את הרעיונות הטובים ביותר של הצוות ולהסכים על מה שהכי חשוב",
              },
              {
                lead: "קהילות ואירועים:",
                description:
                  "להפוך את הקהל לשותף פעיל כדי להפיח חיים באירועים ולהעמיק את הדיון",
              },
              {
                lead: "מעורבות אזרחית:",
                description:
                  "להפגיש מגוון נקודות מבט כדי למצוא רעיונות שמתאימים לצדדים שונים גם כשיש ביניהם מחלוקות",
              },
              {
                lead: "מדיניות ומחקר:",
                description:
                  "להתמודד עם אינטרסים מנוגדים ולהגיע להסכמה בין בעלי העניין על הדרך להמשך",
              },
            ],
          },
          conversationQuestion(
            "he",
            `[להורדת המיומנות לבינה מלאכותית](${facilitationSkillHref}) או [לקריאת מדריך ההנחיה](/resources/facilitation-guide).`,
          ),
          {
            question: "איך עובד ניהול התוכן?",
            answer: [
              "בכל עת אפשר להעביר תוכן ששלחו המשתתפים להיסטוריית ניהול התוכן ולציין את הסיבה לכך. מרגע ההעברה אי אפשר עוד להצביע על התוכן והוא לא נכלל בניתוחים חדשים. התוכן והנימוק נשארים גלויים רק בהיסטוריית ניהול התוכן, כדי שהמשתתפים יוכלו לראות מה הועבר ולמה. אפשר לבטל את ההעברה. במקרה של הפרעות חוזרות אפשר להגביל את הפעולות של מי שגורם להן.",
              "המשתתפים יכולים לדווח על ספאם, מידע מטעה, הטרדה, מידע פרטי או תוכן לא חוקי. בדיווחים על היגדים או תגובות שכבר פורסמו יוצגו לך הסיבה וההסבר, אך לא זהות מי ששלח את הדיווח. רק צוות Agora בודק דיווחים על פעילויות או על התנהגות לא הולמת של מנחים.",
            ].join("\n\n"),
            closingLead: "יש צורך בבקרה נוספת?",
            closing:
              "אפשר לדרוש אישור מראש לכל תוכן לפני פרסומו, בפרויקט כולו או בפעילות אחת. ההמתנה לאישור שלך מאטה את קצב ההשתתפות, ולכן אנחנו ממליצים לבחור באפשרות הזאת רק כשיש בכך צורך.",
          },
          {
            question: "האם השימוש ב־Agora בחינם?",
            answer:
              "כן, בשלב זה השימוש ב־Agora בחינם. כדי לשמור על עלויות תפעול סבירות, יש מכסת שימוש מוגבלת בבינה מלאכותית לצורך יצירת פעילויות ותרגום. להקמת פרויקט בהתאמה אישית אפשר [לבקש הצעת מחיר](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "איך עובד המיפוי",
        items: [
          {
            question: "איך Agora ממפה דעות?",
            answer:
              "המשתתפים מצביעים על היגדים ובוחרים ״מסכים״, ״לא מסכים״ או ״לא בטוח״. לאחר מכן Agora ממפה את דפוסי ההצבעה, ולא את ניסוח ההיגדים, כדי להראות אילו משתתפים מצביעים באופן דומה, היכן מתגלות מחלוקות ואילו היגדים מקבלים תמיכה בקבוצות דעה שונות. כדי ליצור את המפה, Agora משתמשת ב־[Red Dwarf](https://github.com/polis-community/red-dwarf), ספריית למידת מכונה בקוד פתוח, ולא במודל שפה גדול (LLM). הניתוח דטרמיניסטי: אותם קולות ואותן הגדרות מניבים את אותה מפה. היכולת לשחזר את התוצאות מקלה על אימותן והופכת אותן לאמינות יותר למשימה הזאת מאשר הסתמכות על מודל שפה בלבד.",
          },
          {
            question: "מה ההבדל בין קונצנזוס לרוב?",
            answer:
              "היגד זוכה לרוב כשרוב המשתתפים תומכים בו. כדי שיהיה קונצנזוס סביב היגד, הוא צריך לזכות בתמיכה בקבוצות דעה שונות, כך שאי אפשר פשוט להתעלם מעמדתה של קבוצה קטנה יותר. ב־Agora קונצנזוס אינו מחייב הסכמה של כולם. המשמעות היא שההיגד נחשב לגיטימי גם בעיני מי שחלוקים ביניהם בסוגיות המרכזיות.",
          },
          {
            question: "מהן קבוצות דעה ומהם היגדים מגשרים?",
            answer:
              "קבוצות דעה הן קבוצות של משתתפים שמצביעים באופן דומה. הן מזוהות לפי דפוסי ההצבעה, לא לפי נתונים דמוגרפיים או תוויות של בינה מלאכותית. היגדים מגשרים הם היגדים שקבוצות שונות תומכות בהם, גם כשהן חלוקות בנושאים רבים אחרים.",
          },
          getComparisonFaq("he"),
          {
            question: "האם בינה מלאכותית קובעת את התוצאות?",
            answer:
              "לא. Agora מזהה קבוצות דעה ומוצאת מכנה משותף באמצעות ניתוח דטרמיניסטי של דפוסי ההצבעה, ולא בעזרת בינה מלאכותית יוצרת. רק לאחר זיהוי הקבוצות, המודל Mistral Large נעזר בהיגדים שמייצגים כל קבוצה בצורה הטובה ביותר כדי לתת לה שם ולסכם את עמדותיה. השמות והסיכומים עוזרים להבין את התוצאות, אך אינם קובעים אותן. ההיגדים המקוריים ממשיכים להופיע תחת כל קבוצה, ובעלי הפעילות יכולים לכבות את הסיכומים שמופקים בבינה מלאכותית.",
          },
          {
            question: "הגענו לקונצנזוס. מה עכשיו?",
            answer:
              "קונצנזוס מראה במה הקבוצה יכולה לתמוך, אבל לא מה כדאי לעשות קודם. לשלב התעדוף כדאי להעביר את ההצעות שזכו להסכמה הרחבה ביותר ואת ההצעות הבולטות שמגשרות בין הקבוצות. המשתתפים מדרגים את האפשרויות, ו־Agora יוצרת רשימת עדיפויות משותפת שיכולה לסייע בגיבוש מפת דרכים, תקציב, תוכנית פעולה או החלטה סופית. [כך נעזר צוות של 30 אנשים בתהליך כדי לנסח יחד אמנה לשימוש בבינה מלאכותית](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "איך עובד התעדוף",
        items: [
          ...methodQuestions("he"),
          {
            question: "מהי הצבעה פלורלית?",
            answer: [
              "הצבעה פלורלית היא שיטת דירוג ניסיונית שאפשר להפעיל בהצבעה ריבועית. היא נותנת משקל רב יותר להצעות שזוכות לתמיכה מצד משתתפים מקבוצות שונות, כך שרעיון שקבוצה גדולה אחת תומכת בו לא מגיע אוטומטית למקום הראשון.",
              "אפשר לחלק את המשתתפים לקבוצות לפי התשובות לשאלה בסקר, למשל על גיל או אזור מגורים, או להשתמש בקבוצות הדעה שזוהו בפעילות מיפוי. כולם מצביעים כרגיל, והמארגנים יכולים להשוות את הדירוג לפי הצבעה פלורלית לדירוג המקורי, שנשאר גלוי.",
              "השיטה מבוססת על [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "פרטיות ואמון",
        items: [
          {
            question: "מי יכול לראות את הנתונים שלי ואיך הצבעתי?",
            answer:
              "ההשתתפות היא בשם משתמש, והוא לא חייב להיות השם האמיתי שלך. בתוצאות הפומביות מוצגים נתונים מצטברים, בלי פירוט של ההצבעה של כל משתתף. אנחנו לא משתמשים בקובצי עוגיות לפרסום ולא מוכרים את הנתונים שלך לצורכי פרסום. למארגנים יש גישה למידע מפורט יותר בפרויקטים שלהם. [מדיניות הפרטיות שלנו](/legal/privacy) מסבירה מי יכול לראות איזה מידע.",
          },
          {
            question: "איך Agora מאמתת זכאות להשתתפות בלי לחשוף מידע אישי?",
            answer: [
              "בחלק מהפרויקטים צריך לבדוק מי משתתף. במקרים כאלה Agora תומכת ב[הוכחות אפס ידע](https://en.wikipedia.org/wiki/Zero-knowledge_proof), שמאפשרות לך להוכיח משהו על עצמך בלי לחשוף את הנתונים שעליהם ההוכחה מבוססת. למשל, אפשר להוכיח שגילך מעל 18 בלי למסור את תאריך הלידה שלך.",
              "בפרויקטים קודמים המשתתפים הוכיחו את אזרחותם, את נוכחותם באירוע או שיש להם כתובת דוא״ל באוניברסיטה או בחברה מסוימת. אנחנו מתאימים את ההוכחה לכל פרויקט. אפשר [ליצור איתנו קשר](mailto:hello@zkorum.com) כדי לדון בצרכים של הפרויקט שלך.",
            ].join("\n\n"),
          },
          {
            question: "האם Agora מציעה הצפנה מקצה לקצה?",
            answer:
              "הצפנה מקצה לקצה מתוכננת להמשך. היא עדיין לא זמינה, וכשתושק נסביר על איזה מידע היא מגינה.",
          },
          {
            question: "האם Agora עומדת בדרישות ה־GDPR?",
            answer:
              "חברת ZKorum SAS בצרפת מפתחת את Agora תוך שילוב ההגנה על הפרטיות כבר בשלב התכנון, צמצום איסוף הנתונים למינימום, שמירה על זכויות המשתמשים והתחשבות בדרישות ה־GDPR.",
          },
        ],
      },
      {
        title: "תשתית פתוחה",
        items: [
          {
            question: "האם הקוד של Agora פתוח?",
            answer: [
              "כן. הקוד של Agora זמין ב־[GitHub](https://github.com/zkorum/agora) ברישיונות קוד פתוח. אנחנו מעודדים ביקורות קוד, משוב ותרומות מהקהילה.",
              "Agora מתבססת גם על מיזמים אחרים בקוד פתוח. המיפוי נעזר ב־[Red Dwarf](https://github.com/polis-community/red-dwarf), ספרייה למיפוי דעות שאנחנו שותפים לפיתוחה. מקור ההשראה הישיר לספרייה הוא [Pol.is](https://github.com/compdemocracy/polis), מיזם בקוד פתוח ברישיון AGPL. בתעדוף, לצורך השוואה בזוגות ודירוג לפי המועדף ביותר והפחות מועדף, נעשה שימוש ב־[Solidago](https://solidago.tournesol.app/) שפיתח צוות Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "אנחנו מאמינים שהדמוקרטיה זקוקה לתשתית דיגיטלית שכל אחד יכול להשתמש בה, לשנות אותה ולשפר אותה. גם מפת הדרכים שלנו פתוחה: [אפשר להשפיע על מה שנפתח בהמשך](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "האם Agora יכולה לעבוד עם כלים אחרים?",
            answer:
              "כן. אפשר לשלב את Agora עם כלים אחרים באמצעות ייבוא, ייצוא, הטמעה, ממשקי תכנות (API, בפיתוח) וקוד פתוח. השקנו גם את יוזמת [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). קבוצת קהילה של W3C מפתחת אותה כיום כדי שכלי דיון יוכלו לעבוד יחד בלי להסתמך על פרוטוקול אחד.",
          },
        ],
      },
    ],
  },
  ja: {
    groups: [
      {
        title: "Agoraの使い方",
        items: [
          {
            question: "Agoraは誰のためのものですか？",
            answer:
              "意思決定や優先順位付けはもちろん、アイデアを集めるだけのときにも、全員の声に耳を傾け、共通点を見つけて一緒に前に進みたい、あらゆるグループにお使いいただけます。",
            bullets: [
              {
                lead: "組織：",
                description:
                  "チームから優れたアイデアを引き出し、何が最も大切かについて合意を形成します。",
              },
              {
                lead: "コミュニティやイベント：",
                description:
                  "聞き手にも積極的に参加してもらうことで、イベントを盛り上げ、対話を深めます。",
              },
              {
                lead: "市民参加：",
                description:
                  "多様な視点を持ち寄り、立場の違いを越えて受け入れられるアイデアを見つけます。",
              },
              {
                lead: "政策立案や研究：",
                description:
                  "対立する利害を調整し、関係者の間で今後の進め方について合意を形成します。",
              },
            ],
          },
          conversationQuestion(
            "ja",
            `[AIスキルをダウンロード](${facilitationSkillHref})するか、[ファシリテーションガイドをお読みください](/resources/facilitation-guide)。`,
          ),
          {
            question: "モデレーションはどのように行いますか？",
            answer: [
              "参加者の投稿は、理由を添えていつでもモデレートできます。モデレートした投稿への新たな投票はできなくなり、新たな分析の対象からも外れます。投稿内容と理由はモデレーション履歴にのみ残るため、参加者はどの投稿がなぜモデレートされたのかを確認できます。モデレーションは取り消すこともできます。問題行為を繰り返す参加者には、操作を制限することもできます。",
              "参加者は、スパム、誤解を招く情報、嫌がらせ、個人情報の公開、違法なコンテンツを通報できます。公開された意見や回答に関する通報では、通報の理由と説明を確認できますが、誰が通報したかは表示されません。アクティビティやファシリテーターの不適切な言動に関する通報は、Agoraのみが確認します。",
            ].join("\n\n"),
            closingLead: "投稿を公開前に確認したい場合は？",
            closing:
              "プロジェクト全体または個別のアクティビティで、承認した投稿のみを公開するように設定できます。参加者が承認を待つ間、やり取りが滞るため、事前承認は必要な場合にのみ使うことをおすすめします。",
          },
          {
            question: "Agoraは無料で使えますか？",
            answer:
              "はい。現在、Agoraは無料でお使いいただけます。運営費を抑えるため、AIを使ったアクティビティの作成や翻訳には利用上限があります。ご要望に合わせたプロジェクトの設定をご希望の場合は、[お見積もりをご依頼ください](mailto:hello@zkorum.com)。",
          },
        ],
      },
      {
        title: "マッピングの仕組み",
        items: [
          {
            question: "Agoraはどのように意見をマップにまとめますか？",
            answer:
              "参加者は意見に対して「賛成」「反対」「どちらとも言えない」のいずれかで投票します。Agoraは意見の文言ではなく投票パターンを分析し、人々がどこでまとまり、どこで分かれ、どの意見が異なる意見グループをまたいで支持されているかを示します。意見マップの作成には、大規模言語モデル（LLM）ではなく、オープンソースの機械学習ライブラリ[Red Dwarf](https://github.com/polis-community/red-dwarf)を使います。分析は決定論的で、投票データと設定が同じなら、同じマップが得られます。結果を再現できるため、検証しやすく、この用途ではLLMだけに頼るよりも信頼性が高まります。",
          },
          {
            question: "合意と多数派の支持はどう違いますか？",
            answer:
              "多数派の支持を得た意見とは、参加者全体の過半数が支持する意見です。一方、合意が得られたと言うには、意見グループをまたいだ支持が必要です。人数の多さだけで少数派の声を押し切ることはできません。Agoraでの合意は全員一致を意味しません。参加者の間で意見が大きく分かれる点を越えて、その意見が広く認められているということです。",
          },
          {
            question: "意見グループと橋渡しとなる意見とは何ですか？",
            answer:
              "意見グループは、投票の傾向が似ている参加者の集まりです。人口統計やAIのラベルではなく、投票の傾向から判断します。橋渡しとなる意見とは、他の多くの点で意見が異なるグループの双方が支持できる意見です。",
          },
          getComparisonFaq("ja"),
          {
            question: "AIが結果を決めているのですか？",
            answer:
              "いいえ。Agoraは生成AIではなく、投票パターンの決定論的な分析によって意見グループを特定し、共通点を見つけます。グループが決まった後で、Mistral Largeが各グループを最もよく代表する意見をもとに、グループ名を付け、そのグループの考え方を要約します。名前や要約は結果を理解しやすくするためのもので、結果そのものを決めるわけではありません。元の意見は各グループの下に引き続き表示され、アクティビティの作成者はAIによる要約をオフにできます。",
          },
          {
            question: "合意が得られたら、次はどうすればよいですか？",
            answer:
              "合意が得られると、皆が何を支持できるかはわかりますが、何から取り組むべきかまではわかりません。特に幅広い合意が得られた提案や、グループ間の橋渡しとなる有力な提案を「優先順位付け」に移しましょう。参加者が選択肢に順位を付けると、Agoraが全体の優先順位を一覧にまとめます。この一覧は、ロードマップや予算、行動計画の策定や、最終的な意思決定に役立ちます。[30人のチームがこのプロセスでAI憲章を共同で作成した事例をご覧ください](/resources/ai-charter-workshop)。",
          },
        ],
      },
      {
        title: "優先順位付けの仕組み",
        items: [
          ...methodQuestions("ja"),
          {
            question: "プルーラル投票とは何ですか？",
            answer: [
              "プルーラル投票は、二次投票で任意に利用できる実験的な順位付けの方法です。異なるグループの人たちが支持する提案をより重視するため、ある大きなグループから支持を得ただけで、その提案が自動的に1位になるわけではありません。",
              "グループ分けには、年齢や地域などを尋ねるアンケートの回答や、マッピングのアクティビティで特定された意見グループを使えます。参加者はいつもどおりに投票します。元の順位も引き続き表示されるので、主催者はプルーラル投票による順位と比較できます。",
              "この順位付けには[Connection-Oriented Cluster Match（COCM）](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507)を使います。",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "プライバシーと信頼",
        items: [
          {
            question: "私のデータや投票内容は誰が見ることができますか？",
            answer:
              "参加にはユーザー名を使います。実名である必要はありません。公開される投票結果には集計値のみが表示され、個々の参加者がどう投票したかは表示されません。Agoraは広告用のCookieを使用せず、広告目的でデータを販売することもありません。主催者は、自分が主催するプロジェクトについて、より詳しい情報を確認できます。誰がどの情報を閲覧できるかは、[プライバシーポリシー](/legal/privacy)をご覧ください。",
          },
          {
            question:
              "Agoraでは個人情報を明かさずにどうやって参加資格を確認するのですか？",
            answer: [
              "プロジェクトによっては、参加者がどのような人かを確認する必要があります。こうした場合に備え、Agoraは[ゼロ知識証明](https://en.wikipedia.org/wiki/Zero-knowledge_proof)に対応しています。これは、証明のもとになるデータを明かさずに、自分についての事実を証明できる仕組みです。たとえば、生年月日を明かさずに18歳を超えていることを証明できます。",
              "これまでのプロジェクトでは、参加者が自分の国籍や、イベントに参加したこと、特定の大学や企業のメールアドレスを持っていることを証明した例があります。プロジェクトごとに適した証明方法を設定しますので、[ご相談ください](mailto:hello@zkorum.com)。",
            ].join("\n\n"),
          },
          {
            question: "Agoraはエンドツーエンド暗号化に対応していますか？",
            answer:
              "エンドツーエンド暗号化は今後導入する予定です。現在はまだ利用できません。暗号化の対象範囲は導入時にお知らせします。",
          },
          {
            question: "AgoraはGDPRに準拠していますか？",
            answer:
              "AgoraはフランスのZKorum SASによって開発されており、プライバシー・バイ・デザイン、データ最小化、ユーザーの権利、GDPR上の義務を中心に設計されています。",
          },
        ],
      },
      {
        title: "オープンインフラ",
        items: [
          {
            question: "Agoraはオープンソースですか？",
            answer: [
              "はい。Agoraのコードはオープンソースライセンスのもとで[GitHub](https://github.com/zkorum/agora)に公開されています。私たちはコミュニティからの監査、フィードバック、貢献を歓迎しています。",
              "Agoraは他のオープンソースプロジェクトも活用しています。マッピングには、私たちも開発に携わっている意見マッピング用のライブラリ[Red Dwarf](https://github.com/polis-community/red-dwarf)を使っています。Red Dwarfは、AGPLライセンスのもとで公開されているオープンソースの[Pol.is](https://github.com/compdemocracy/polis)から直接着想を得ています。優先順位付けの一対比較とベスト・ワースト方式には、Tournesol（[https://tournesol.app/](https://tournesol.app/)）が開発した[Solidago](https://solidago.tournesol.app/)を使っています。",
              "私たちは、民主主義には誰もが使い、変更し、改善できるデジタルインフラが必要だと考えています。製品ロードマップも公開しています。[次に何をつくるか、一緒に考えましょう](/activity/nRAynpw)。",
            ].join("\n\n"),
          },
          {
            question: "Agoraは他のツールと連携できますか？",
            answer:
              "はい。Agoraは、インポート、エクスポート、埋め込み、開発中のAPI、オープンソースコードを通じて実用的な相互運用性をサポートしています。また、[Decentralized Deliberation Stack（DDS）](https://www.w3.org/community/dds/)の取り組みも立ち上げました。現在はW3Cのコミュニティグループが、熟議ツールが単一のプロトコルに依存せず連携できるよう、DDSを開発しています。",
          },
        ],
      },
    ],
  },
  "zh-hans": {
    groups: [
      {
        title: "使用 Agora",
        items: [
          {
            question: "Agora 适合谁使用？",
            answer:
              "无论是要做决策、确定优先事项，还是单纯想收集想法，只要希望听到每个人的声音、找到共同点、一起往前走，任何团体都可以使用 Agora。",
            bullets: [
              {
                lead: "组织：",
                description: "发掘团队中最好的想法，就哪些事最重要达成共识",
              },
              {
                lead: "社群与活动：",
                description: "让观众也参与进来，让活动更活跃、交流更深入",
              },
              {
                lead: "公民参与：",
                description: "汇集多方观点，找出立场不同的人都能接受的方案",
              },
              {
                lead: "政策与研究：",
                description: "协调不同的利益诉求，让各方就下一步怎么走达成一致",
              },
            ],
          },
          conversationQuestion(
            "zh-hans",
            `[下载 AI 技能](${facilitationSkillHref})或[阅读引导指南](/resources/facilitation-guide)。`,
          ),
          {
            question: "内容审核如何运作？",
            answer: [
              "你可以随时将参与者提交的内容移至“审核记录”，并说明原因。移入后，该内容将不再接受新投票，也不会纳入新的分析。参与者只能在“审核记录”中看到该内容和你的说明，了解哪些内容被移走以及原因。你可以撤销这项操作。如果有人反复干扰活动，你还可以限制其参与权限。",
              "参与者可以举报垃圾信息、误导性信息、骚扰、泄露个人隐私的内容或非法内容。如果有人举报已发布的陈述或回复，你可以看到举报原因和说明，但看不到举报人的身份。只有 Agora 会处理针对活动或引导者不当行为的举报。",
            ].join("\n\n"),
            closingLead: "需要更严格的审核？",
            closing:
              "你可以为整个项目或单个活动开启先审后发。参与者需要等你审核通过后才能发布内容，这会拖慢参与进度，因此我们建议只在必要时开启。",
          },
          {
            question: "使用 Agora 免费吗？",
            answer:
              "是的，Agora 目前可以免费使用。为了控制运营成本，使用 AI 辅助创建活动和翻译有一定的额度限制。如果你需要定制项目设置，可以[联系我们获取报价](mailto:hello@zkorum.com)。",
          },
        ],
      },
      {
        title: "观点映射如何运作",
        items: [
          {
            question: "Agora 如何绘制观点图谱？",
            answer:
              "参与者对陈述投票，选择“同意”“不同意”或“不确定”。Agora 根据大家的投票情况绘制观点图谱，陈述的措辞不影响分组。图谱展示了哪些人的投票选择相似、大家在哪些问题上有分歧，以及哪些陈述能得到不同群体的支持。Agora 使用开源机器学习库 [Red Dwarf](https://github.com/polis-community/red-dwarf) 绘制图谱，不依赖大语言模型（LLM）。只要投票数据和设置相同，生成的图谱就相同。这样的结果容易验证，绘制图谱时也比单靠大语言模型更可靠。",
          },
          {
            question: "共识和多数支持有什么区别？",
            answer:
              "多数支持看的是一项提案在所有参与者中获得了多少支持。共识看的是，即使大家在其他问题上有分歧，哪些提案仍能得到不同群体的支持。达成共识并不意味着每个人都同意。",
          },
          {
            question: "什么是观点群体和桥接陈述？",
            answer:
              "观点群体由投票模式相似的参与者组成。分组依据是参与者的投票行为，而非人口统计数据或 AI 标签。桥接陈述是不同群体都支持的陈述，即使这些群体在许多其他问题上存在分歧。",
          },
          getComparisonFaq("zh-hans"),
          {
            question: "结果是由 AI 决定的吗？",
            answer:
              "不是。Agora 通过对投票模式的确定性分析来识别观点群体、找出共同点，而不是依赖生成式 AI。分组完成后，Agora 才使用 Mistral Large，根据最能代表各群体的陈述，为每个群体命名并概括其观点。这些名称和总结只是为了帮助理解结果，并不决定结果。原始陈述仍会显示在各群体下方，活动所有者也可以关闭 AI 总结。",
          },
          {
            question: "我们已经达成共识了，接下来呢？",
            answer:
              "共识能告诉你大家支持什么，但不能告诉你应该先做什么。你可以把支持度最高的共识提案和桥接提案转入“优先排序”。参与者为各选项排序，Agora 再汇总出一份共同的优先事项清单，供大家制定路线图、编制预算、拟订行动计划或做最终决策时参考。[看看一个 30 人团队如何通过这一流程共同撰写 AI 章程](/resources/ai-charter-workshop)。",
          },
        ],
      },
      {
        title: "优先排序如何运作",
        items: [
          ...methodQuestions("zh-hans"),
          {
            question: "什么是多元投票？",
            answer: [
              "多元投票是平方投票中一种可选的实验性排名方式。它赋予不同群体共同支持的提案更高的权重。这样，即使某个群体人数众多，单靠这个群体的支持也不会让一个想法自动排在第一位。",
              "可以根据参与者对某道问卷题的回答（如年龄或所在地区）来分组，也可以沿用观点映射活动中的观点群体。大家照常投票，原始排名仍然可见，组织者可以将多元投票排名与原始排名进行比较。",
              "多元投票采用 [COCM（Connection-Oriented Cluster Match）](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507) 算法。",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "隐私与信任",
        items: [
          {
            question: "谁能看到我的数据和投票选择？",
            answer:
              "你使用用户名参与，不必使用真实姓名。公开结果只显示汇总数据，不会显示每个人是怎么投票的。我们不使用广告 Cookie，也不会为广告用途出售你的数据。组织者可以查看自己项目的更多详细数据。我们的[隐私政策](/legal/privacy)说明了谁可以查看哪些信息。",
          },
          {
            question: "Agora 如何在不透露个人数据的情况下验证参与资格？",
            answer: [
              "有些项目需要核实参与资格。为此，Agora 支持[零知识证明（ZKP）](https://en.wikipedia.org/wiki/Zero-knowledge_proof)，让你无需透露原始数据就能证明自己符合某项条件。例如，你可以证明自己已超过 18 岁，而不必透露出生日期。",
              "在以往的项目中，参与者曾用这种方式证明自己的公民身份、曾出席某场活动，或拥有某所大学或某家公司的电子邮箱。我们会为每个项目配置合适的证明方式，欢迎[联系我们](mailto:hello@zkorum.com)讨论你的项目需求。",
            ].join("\n\n"),
          },
          {
            question: "Agora 支持端到端加密吗？",
            answer:
              "端到端加密即将推出，目前还无法使用。功能上线时，我们会说明哪些内容会受到加密保护。",
          },
          {
            question: "Agora 符合欧盟《通用数据保护条例》（GDPR）的要求吗？",
            answer:
              "Agora 由法国的 ZKorum SAS 开发，从设计之初就将隐私保护、数据最小化、用户权利和 GDPR 规定的义务纳入考量。",
          },
        ],
      },
      {
        title: "开放基础设施",
        items: [
          {
            question: "Agora 是开源的吗？",
            answer: [
              "是的。Agora 的代码以开源许可证发布在 [GitHub](https://github.com/zkorum/agora) 上。我们欢迎大家审计代码、提供反馈和参与贡献。",
              "Agora 也使用了其他开源项目。“观点映射”使用我们参与开发的 [Red Dwarf](https://github.com/polis-community/red-dwarf) 库来绘制观点图谱。这个库的灵感直接来自按 AGPL 许可证开源的 [Pol.is](https://github.com/compdemocracy/polis)。“优先排序”中的“成对比较”和“最佳与最差”都使用 [Tournesol](https://tournesol.app/) 开发的 [Solidago](https://solidago.tournesol.app/)。",
              "我们相信，民主需要任何人都能使用、修改和改进的数字基础设施。我们的产品路线图同样是开放的。[参与塑造 Agora 的下一步发展](/activity/nRAynpw)。",
            ].join("\n\n"),
          },
          {
            question: "Agora 能与其他工具配合使用吗？",
            answer:
              "可以。你可以导入和导出数据、将活动嵌入其他网站，或利用开源代码将 Agora 与其他工具集成。我们也在开发 API。我们发起的 [Decentralized Deliberation Stack（DDS）](https://www.w3.org/community/dds/) 倡议目前由 W3C 的一个社区组推进，目的是让不同的协商工具即使采用不同的协议也能协同工作。",
          },
        ],
      },
    ],
  },
  "zh-hant": {
    groups: [
      {
        title: "使用 Agora",
        items: [
          {
            question: "Agora 適合誰使用？",
            answer:
              "無論是要做決定、排出優先順序，還是單純收集想法，只要希望聽見每個人的聲音、找出共同點並一起前進，任何團體都可以使用 Agora。",
            bullets: [
              {
                lead: "組織：",
                description: "激發團隊最好的點子，讓大家對最重要的事達成共識",
              },
              {
                lead: "社群與活動：",
                description: "讓觀眾也成為參與者，讓活動更生動、對話更深入",
              },
              {
                lead: "公民參與：",
                description: "匯集多元觀點，找出不同立場的人都能接受的做法",
              },
              {
                lead: "政策與研究：",
                description: "協調利益衝突，讓利害關係人就下一步的方向達成共識",
              },
            ],
          },
          conversationQuestion(
            "zh-hant",
            `[下載 AI 技能](${facilitationSkillHref})或[閱讀引導指南](/resources/facilitation-guide)。`,
          ),
          {
            question: "如何管理參與者提交的內容？",
            answer: [
              "你可以隨時將參與者提交的內容移至「審核紀錄」，並須說明原因。移出後，該內容就不再接受投票，也不會納入新的分析。參與者只能在「審核紀錄」中看到移出的內容和原因。你可以復原這項操作。如果有人一再造成困擾，你也可以限制對方的參與權限。",
              "參與者可以檢舉垃圾訊息、誤導性資訊、騷擾、洩露私人資訊或違法內容。若有人檢舉已發布的陳述或回應，你可以看到檢舉原因和說明，但看不到是誰提出檢舉。針對活動或引導者不當行為的檢舉，只有 Agora 會審核。",
            ].join("\n\n"),
            closingLead: "需要更嚴格的把關嗎？",
            closing:
              "你可以針對整個專案或單一活動，設定參與者提交的內容須經你核准才會顯示。由於參與者得等你核准，參與過程會變慢，因此我們建議只在必要時啟用。",
          },
          {
            question: "Agora 可以免費使用嗎？",
            answer:
              "可以，Agora 目前免費開放使用。為了控制營運成本，使用 AI 協助建立活動和翻譯有額度限制。如果你需要客製化專案設定，歡迎[索取報價](mailto:hello@zkorum.com)。",
          },
        ],
      },
      {
        title: "觀點映射如何運作",
        items: [
          {
            question: "Agora 如何繪製意見地圖？",
            answer:
              "參與者對陳述投票：同意、不同意或不確定。Agora 隨後分析這些投票模式，而不是陳述的文字本身，以顯示人們如何分組、在哪些地方有分歧，以及哪些陳述獲得不同意見群組的支持。Agora 使用開放原始碼的機器學習函式庫 [Red Dwarf](https://github.com/polis-community/red-dwarf) 繪製意見地圖，而不是使用大型語言模型（LLM）。分析是確定性的：相同的投票資料和設定會產生相同的地圖。結果可以重現，因此更容易驗證；在這項任務中，這比單靠大型語言模型更可靠。",
          },
          {
            question: "共識和多數有什麼區別？",
            answer:
              "多數陳述獲得全體參與者中過半數的支持。共識陳述則要獲得不同意見群組的支持，因此人數較多的群組無法單靠人數優勢壓過較小的群組。在 Agora 中，共識並不代表所有人都同意，而是指即使參與者在主要議題上有分歧，各方仍認可這則陳述。",
          },
          {
            question: "什麼是意見群組和橋接陳述？",
            answer:
              "意見群組由投票方式相似的參與者組成，分組依據是投票行為，而不是人口統計資料或 AI 標籤。橋接陳述是不同群組都支持的陳述，即使這些群組在許多其他問題上仍有分歧。",
          },
          getComparisonFaq("zh-hant"),
          {
            question: "結果是由 AI 決定的嗎？",
            answer:
              "不是。Agora 透過對投票模式的確定性分析辨識意見群組、找出共同點，而不是依靠生成式 AI。分組完成後，Agora 才使用 Mistral Large，根據最能代表各群組的陳述，為每個群組命名並整理出觀點摘要。這些名稱與摘要能幫助理解結果，並不決定結果。原始陳述仍會顯示在各群組下方，活動擁有者也可以關閉 AI 摘要。",
          },
          {
            question: "我們已經達成共識了，接下來呢？",
            answer:
              "共識能讓大家知道哪些提案獲得支持，卻無法告訴大家該先做什麼。把最受支持的共識提案和橋接提案移到「優先排序」，讓參與者為各個選項排序。Agora 會產生一份共同的優先事項清單，供大家規劃發展路線、編列預算、擬定行動計畫或做出最終決定時參考。[看看一個 30 人團隊如何透過這個流程共同撰寫 AI 章程](/resources/ai-charter-workshop)。",
          },
        ],
      },
      {
        title: "優先排序如何運作",
        items: [
          ...methodQuestions("zh-hant"),
          {
            question: "什麼是多元投票？",
            answer: [
              "多元投票是平方投票中可選用的實驗性排名方式。它會提高獲得不同群組成員支持的提案的權重，讓只獲得單一大群組支持的提案不會因為該群組人數多就自動排在第一。",
              "你可以依問卷中某一題的答案（例如年齡或居住地區）分組，也可以沿用「觀點映射」活動中的意見群組。大家照常投票，原始排名也會保留，主辦單位可以將它與多元投票的排名加以比較。",
              "多元投票採用 [Connection-Oriented Cluster Match（COCM）](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507) 演算法。",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "隱私與信任",
        items: [
          {
            question: "誰能看到我的資料和投票選擇？",
            answer:
              "你以使用者名稱參與，不必使用真名。公開結果只顯示統計總數，不會顯示每個人怎麼投票。我們不使用廣告 Cookie，也不會為了廣告用途出售你的資料。主辦單位可以查看自己專案中更詳細的資料。關於誰能看到哪些資料，請參閱我們的[隱私權政策](/legal/privacy)。",
          },
          {
            question: "Agora 如何在不透露個人資料的情況下驗證參與資格？",
            answer: [
              "有些專案需要確認參與資格。這時，Agora 可以搭配[零知識證明（ZKP）](https://en.wikipedia.org/wiki/Zero-knowledge_proof)，讓你在不透露原始資料的情況下，證明自己符合某項條件。例如，你可以證明自己超過 18 歲，而不必提供出生日期。",
              "在過去的專案中，參與者曾用這種方式證明自己的公民身分、曾出席某場活動，或擁有特定大學或公司的電子郵件信箱。我們會依各專案的需求設定合適的證明方式，歡迎[聯絡我們](mailto:hello@zkorum.com)討論你的需求。",
            ].join("\n\n"),
          },
          {
            question: "Agora 提供端對端加密嗎？",
            answer:
              "端對端加密即將推出，目前尚未開放使用。功能上線時，我們會說明加密涵蓋的範圍。",
          },
          {
            question: "Agora 符合歐盟《一般資料保護規則》（GDPR）的要求嗎？",
            answer:
              "Agora 由法國的 ZKorum SAS 開發，從設計之初就將隱私保護、資料最小化、使用者權利和 GDPR 規定的義務納入考量。",
          },
        ],
      },
      {
        title: "開放基礎設施",
        items: [
          {
            question: "Agora 是開源的嗎？",
            answer: [
              "是的。Agora 的程式碼以開源授權發布在 [GitHub](https://github.com/zkorum/agora) 上。我們歡迎社群稽核程式碼、提供回饋並參與開發。",
              "Agora 也以其他開源專案為基礎。「觀點映射」使用我們參與開發的意見地圖函式庫 [Red Dwarf](https://github.com/polis-community/red-dwarf)。這個函式庫的靈感直接來自採用 AGPL 授權的開源專案 [Pol.is](https://github.com/compdemocracy/polis)。「優先排序」中的「成對比較」和「最佳與最差」採用 Tournesol（[https://tournesol.app/](https://tournesol.app/)）開發的 [Solidago](https://solidago.tournesol.app/)。",
              "我們相信，民主需要任何人都能使用、修改和改進的數位基礎設施。我們的產品路線圖同樣是開放的。[參與塑造 Agora 的下一步發展](/activity/nRAynpw)。",
            ].join("\n\n"),
          },
          {
            question: "Agora 能與其他工具配合使用嗎？",
            answer:
              "可以。你可以匯入和匯出資料、將活動嵌入其他網站，或利用開放原始碼將 Agora 與其他工具整合。我們也正在開發 API。我們發起的 [Decentralized Deliberation Stack（DDS）](https://www.w3.org/community/dds/) 倡議目前由 W3C 的一個社群小組推動，讓審議工具即使採用不同的通訊協定也能搭配使用。",
          },
        ],
      },
    ],
  },
  ky: {
    groups: [
      {
        title: "Agoraны колдонуу",
        items: [
          {
            question: "Agora кимдер үчүн?",
            answer:
              "Чечим кабыл алууда, артыкчылыктарды аныктоодо же жөн гана идеяларды чогултууда ар бир адамдын үнүн угуп, орток пикир таап, чогуу алдыга жылгысы келген бардык топтор үчүн.",
            bullets: [
              {
                lead: "Уюмдар:",
                description:
                  "командаңыздын мыкты идеяларын ортого чыгарып, эмне эң маанилүү экенин чогуу чечиңиз",
              },
              {
                lead: "Коомчулуктар жана иш-чаралар:",
                description:
                  "угуучуларды талкууга активдүү катыштырыңыз — ошондо иш-чара кызыктуураак, ал эми талкуу тереңирээк болот",
              },
              {
                lead: "Жарандык катышуу:",
                description:
                  "ар түрдүү көз караштарды эске алып, пикир келишпестиктерге карабай баарына ылайык келген идеяларды табыңыз",
              },
              {
                lead: "Саясат иштеп чыгуу жана изилдөө:",
                description:
                  "карама-каршы кызыкчылыктарды талкуулап, кызыкдар тараптар менен мындан аркы кадамдарды макулдашыңыз",
              },
            ],
          },
          conversationQuestion(
            "ky",
            `[ЖИ көндүмүн жүктөп алыңыз](${facilitationSkillHref}) же [фасилитация боюнча колдонмону окуңуз](/resources/facilitation-guide).`,
          ),
          {
            question: "Модерация кантип иштейт?",
            answer: [
              "Катышуучулар жарыялаган материалдарды каалаган убакта себебин көрсөтүп, модерациялай аласыз. Андан кийин ал материалдарга добуш берүү токтойт жана алар жаңы талдоолорго кирбейт. Материалдар жана сиз көрсөткөн себеп «Модерация тарыхы» бөлүмүндө гана көрүнүп турат. Ошентип, катышуучулар эмнеге жана эмне үчүн модерация жүргүзүлгөнүн көрө алышат. Чечимиңизди жокко чыгара аласыз. Эгер кимдир бирөө кайра-кайра көйгөй жаратса, анын мүмкүнчүлүктөрүн чектей аласыз.",
              "Катышуучулар спам, адаштыруучу маалымат, куугунтук, купуя маалымат же мыйзамсыз мазмун тууралуу даттана алышат. Жарыяланган пикир же жооп боюнча даттануунун себебин жана түшүндүрмөсүн көрөсүз, бирок аны ким жөнөткөнүн көрбөйсүз. Иш-чара же фасилитатордун туура эмес жүрүм-туруму боюнча даттанууларды Agora гана карайт.",
            ].join("\n\n"),
            closingLead: "Көбүрөөк көзөмөл керекпи?",
            closing:
              "Бүтүндөй долбоор же бир эле иш-чара үчүн катышуучулардын материалдары сиз жактыргандан кийин гана жарыялана тургандай кылып жөндөй аласыз. Катышуучулар сиздин уруксатыңызды күтүп калышат. Бул катышууну жайлаткандыктан, мындай жөндөөнү зарыл болгондо гана колдонууну сунуштайбыз.",
          },
          {
            question: "Agoraны акысыз колдонсо болобу?",
            answer:
              "Ооба, азырынча Agoraны акысыз колдоно аласыз. Чыгымдарды көзөмөлдөп туруу үчүн ЖИнин жардамы менен иш-чара түзүүгө жана котормо жасоого чектөө коюлган. Долбооруңузду муктаждыктарыңызга ылайык жөндөп беришибизди кааласаңыз, [баасын сураңыз](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "Картага түшүрүү кантип иштейт",
        items: [
          {
            question: "Agora пикирлерди кантип картага түшүрөт?",
            answer:
              "Катышуучулар пикирлерге «Макулмун», «Каршымын» же «Так билбейм» деп добуш беришет. Андан соң Agora пикирлердин текстин эмес, добуш берүүдөгү мыйзам ченемдүүлүктөрдү картага түшүрөт. Картадан адамдардын көз караштары кайсы маселелерде жакын же айырмалуу экенин жана кайсы пикирлер ар башка пикир топторунда колдоо тапканын көрө аласыз. Картаны түзүү үчүн Agora чоң тил моделин (LLM) эмес, машиналык үйрөнүүгө арналган ачык булактуу [Red Dwarf](https://github.com/polis-community/red-dwarf) китепканасын колдонот. Талдоо детерминисттик: добуштар жана жөндөөлөр бирдей болсо, карта да бирдей чыгат. Бир эле натыйжаны кайра алууга мүмкүн болгондуктан, аны текшерүү оңой. Бул иште мындай ыкма чоң тил моделине гана таянганга караганда ишенимдүүрөөк.",
          },
          {
            question: "Консенсус менен көпчүлүктүн айырмасы эмнеде?",
            answer:
              "Көпчүлүктүн колдоосуна ээ болгон пикирди бардык катышуучулардын жарымынан көбү колдойт. Консенсуска жетиш үчүн пикир ар башка пикир топторунда колдоо табышы керек. Ошондуктан саны аз топтун көз карашын жөн эле четке кагууга болбойт. Agoraда консенсус баары макул дегенди билдирбейт. Ал негизги маселелерде көз караштары айырмаланган топтор да ошол пикирди колдой турганын билдирет.",
          },
          {
            question:
              "Пикир топтору жана топторду бириктирген пикирлер деген эмне?",
            answer:
              "Пикир топтору окшош добуш берген катышуучулардын топтору. Алар демография же ЖИ белгилери боюнча эмес, добуш берүү үлгүлөрү боюнча аныкталат. Топторду бириктирген пикирлер — башка көп маселеде макулдашпаган топтордон да колдоо тапкан пикирлер.",
          },
          getComparisonFaq("ky"),
          {
            question: "Натыйжаларды ЖИ аныктайбы?",
            answer:
              "Жок. Agora пикир топторун аныктап, орток пикирлерди табуу үчүн генеративдик ЖИни эмес, добуш берүүдөгү мыйзам ченемдүүлүктөрдүн детерминисттик талдоосун колдонот. Топтор аныкталгандан кийин гана Mistral Large ар бир топтун көз карашын эң жакшы чагылдырган пикирлерге таянып, топко ат коюп, анын көз карашын кыскача баяндайт. Аталыштар менен кыскача баяндар натыйжаларды түшүнүүгө жардам берет, бирок аларды аныктабайт. Ар бир топтун астында пикирлердин түпнуска тексти көрүнүп турат, ал эми иш-чаранын ээлери ЖИ түзгөн кыскача баяндарды өчүрө алышат.",
          },
          {
            question: "Консенсуска жеттик. Эми эмне кылабыз?",
            answer:
              "Консенсус топ эмнени колдой аларын көрсөтөт, бирок биринчи эмнени жасоо керектигин аныктабайт. Эң кеңири консенсуска ээ болгон жана топторду бириктирген мыкты сунуштарды «Артыкчылыктарды аныктоо» иш-чарасына өткөрүңүз. Катышуучулар варианттарды маанилүүлүгүнө жараша иреттешет, ал эми Agora артыкчылыктардын жалпы тизмесин түзөт. Аны жол картасын, бюджетти же иш-аракеттер планын түзүүдө же акыркы чечимди кабыл алууда колдонсоңуз болот. [30 адамдан турган команда бул ыкма менен ЖИ боюнча хартиясын кантип чогуу жазганын көрүңүз](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Артыкчылыктарды аныктоо кантип иштейт",
        items: [
          ...methodQuestions("ky"),
          {
            question: "Плюралдык добуш берүү деген эмне?",
            answer: [
              "Плюралдык добуш берүү — квадраттык добуш берүүдө кааласаңыз колдоно турган, азырынча сыноодон өтүп жаткан рейтинг түзүү ыкмасы. Ал ар башка топтордун өкүлдөрү колдогон сунуштарга көбүрөөк салмак берет. Ошондуктан бир чоң топ колдогон идея автоматтык түрдө биринчи орунга чыкпайт.",
              "Топторду сурамжылоодогу бир суроого, мисалы, жаш курак же аймак тууралуу суроого берилген жооптор боюнча түзсө болот. «Картага түшүрүү» иш-чарасындагы пикир топторун да колдонсо болот. Баары адаттагыдай эле добуш беришет. Баштапкы рейтинг да көрүнүп тургандыктан, уюштуруучулар аны плюралдык добуш берүүнүн рейтинги менен салыштыра алышат.",
              "Бул ыкмада [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507) алгоритми колдонулат.",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "Купуялык жана ишеним",
        items: [
          {
            question:
              "Маалыматтарымды жана кантип добуш бергенимди ким көрө алат?",
            answer:
              "Сиз колдонуучу аты менен катышасыз. Ал чыныгы атыңыз болушу шарт эмес. Жалпыга ачык натыйжаларда ар бир адам кантип добуш бергени көрсөтүлбөйт, жалпы сандар гана берилет. Биз жарнама үчүн кукилерди колдонбойбуз жана маалыматтарыңызды жарнама максатында сатпайбыз. Уюштуруучулар өз долбоорлору боюнча кененирээк маалыматты көрө алышат. Ким эмнени көрө алары [Купуялык саясатыбызда](/legal/privacy) түшүндүрүлгөн.",
          },
          {
            question:
              "Agora жеке маалыматтарыңызды ачыкка чыгарбай туруп, катышуу талаптарына жооп берериңизди кантип текшерет?",
            answer: [
              "Айрым долбоорлордо ким катышып жатканын текшерүү керек. Мындай учурларда Agoraда [нөлдүк билим далилдерин](https://en.wikipedia.org/wiki/Zero-knowledge_proof) колдонсо болот. Алар өзүңүз тууралуу бир фактыны ага негиз болгон маалыматтарды ачпастан далилдөөгө мүмкүндүк берет. Мисалы, туулган күнүңүздү айтпай эле 18 жаштан өткөнүңүздү далилдей аласыз.",
              "Буга чейинки долбоорлордо катышуучулар жарандыгын, иш-чарага катышканын же белгилүү бир университетте же компанияда электрондук почта дареги бар экенин далилдешкен. Ар бир долбоорго ылайыктуу далилдөө ыкмасын биз жөндөп беребиз. Долбооруңузду талкуулоо үчүн [биз менен байланышыңыз](mailto:hello@zkorum.com).",
            ].join("\n\n"),
          },
          {
            question: "Agoraда учтан учка чейин шифрлөө барбы?",
            answer:
              "Учтан учка чейин шифрлөөнү киргизүүнү пландап жатабыз. Азырынча бул мүмкүнчүлүк жок. Ал ишке киргенде кайсы маалыматтар шифрленерин түшүндүрүп беребиз.",
          },
          {
            question: "Agora GDPR талаптарына ылайыкпы?",
            answer:
              "Agoraны Франциядагы ZKorum SAS компаниясы иштеп чыгат. Платформаны долбоорлоодо башынан эле купуялыкты сактоо, зарыл маалыматтарды гана чогултуу жана иштетүү, колдонуучулардын укуктарын коргоо жана GDPR боюнча милдеттенмелерди аткаруу негизге алынган.",
          },
        ],
      },
      {
        title: "Ачык инфраструктура",
        items: [
          {
            question: "Agora ачык булактуубу?",
            answer: [
              "Ооба. Agoraнын коду [GitHub](https://github.com/zkorum/agora) сайтында ачык булак лицензиялары менен жеткиликтүү. Кодду текшерип, пикириңизди билдирип, долбоорго салым кошсоңуз, кубанабыз.",
              "Agora башка ачык булактуу долбоорлорго да таянат. «Картага түшүрүү» иш-чарасында пикирлерди картага түшүрүүгө арналган [Red Dwarf](https://github.com/polis-community/red-dwarf) китепканасы колдонулат. Биз да аны иштеп чыгууга катышабыз. Бул китепкананы түзүүгө AGPL лицензиясы менен ачык жарыяланган [Pol.is](https://github.com/compdemocracy/polis) долбоору түздөн-түз түрткү болгон. «Артыкчылыктарды аныктоо» иш-чарасында жуптук салыштыруу жана эң жакшы жана эң начар вариантты тандоо үчүн [Solidago](https://solidago.tournesol.app/) колдонулат. Аны Tournesol ([https://tournesol.app/](https://tournesol.app/)) иштеп чыккан.",
              "Демократияга ар ким колдонуп, өзгөртүп жана жакшырта ала турган санариптик инфраструктура керек деп эсептейбиз. Биздин жол картабыз да ачык. [Мындан ары эмнени иштеп чыгарыбызды аныктоого салым кошуңуз](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "Agora башка куралдар менен иштей алабы?",
            answer:
              "Ооба. Маалыматтарды импорттоо жана экспорттоо, башка сайттарга кыстаруу, азыр иштелип жаткан APIлер жана ачык булактуу код аркылуу Agoraны башка куралдар менен бирге колдонсо болот. Биз [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/) демилгесин да баштадык. Талкуу куралдары бир эле протоколго көз каранды болбой, бирге иштей алышы үчүн DDSти азыр W3Cнин коомчулук тобу иштеп чыгууда.",
          },
        ],
      },
    ],
  },
  ru: {
    groups: [
      {
        title: "Использование Agora",
        items: [
          {
            question: "Для кого предназначена Agora?",
            answer:
              "Для любой группы, которая хочет услышать каждого, найти точки соприкосновения и вместе двигаться дальше — будь то принятие решения, расстановка приоритетов или просто сбор идей.",
            bullets: [
              {
                lead: "Организации:",
                description:
                  "соберите лучшие идеи команды и договоритесь о том, что важнее всего",
              },
              {
                lead: "Сообщества и мероприятия:",
                description:
                  "вовлеките зрителей в обсуждение, чтобы мероприятия стали оживлённее, а дискуссии — содержательнее",
              },
              {
                lead: "Гражданское участие:",
                description:
                  "соберите разные точки зрения и найдите идеи, которые устроят людей по разные стороны спора",
              },
              {
                lead: "Политика и исследования:",
                description:
                  "разберитесь в противоречивых интересах сторон и помогите им договориться о дальнейших шагах",
              },
            ],
          },
          conversationQuestion(
            "ru",
            `[Скачайте навык для ИИ](${facilitationSkillHref}) или [прочитайте руководство по фасилитации](/resources/facilitation-guide).`,
          ),
          {
            question: "Как работает модерация?",
            answer: [
              "Вы можете в любой момент модерировать материалы участников, указав причину. После модерации за материал больше нельзя голосовать, и при дальнейшем анализе он не учитывается. Сам материал и указанная вами причина остаются видны только в разделе «История модерации», где участники могут узнать, что именно прошло модерацию и почему. Вы можете отменить это действие. Если кто-то продолжает создавать проблемы, вы можете ограничить его возможности.",
              "Участники могут пожаловаться на спам, вводящую в заблуждение информацию, травлю, публикацию частных сведений или незаконные материалы. В жалобах на опубликованные высказывания и ответы вы видите причину и пояснение, но не видите, кто отправил жалобу. Жалобы на активности или неправомерные действия фасилитаторов рассматривает только команда Agora.",
            ].join("\n\n"),
            closingLead: "Нужно больше контроля?",
            closing:
              "Вы можете настроить предварительное одобрение материалов для всего проекта или отдельной активности. Участникам придётся ждать вашего одобрения, что замедлит обсуждение, поэтому мы рекомендуем включать эту настройку только при необходимости.",
          },
          {
            question: "Можно ли пользоваться Agora бесплатно?",
            answer:
              "Да, пока Agora бесплатна. Чтобы держать текущие расходы под контролем, мы установили лимит на использование ИИ для создания активностей и перевода. Если вам нужна индивидуальная настройка проекта, [запросите расчёт стоимости](mailto:hello@zkorum.com).",
          },
        ],
      },
      {
        title: "Как работает картирование",
        items: [
          {
            question: "Как Agora строит карту мнений?",
            answer:
              "Участники оценивают высказывания, выбирая «Согласен», «Не согласен» или «Не знаю». Затем Agora строит карту на основе закономерностей в голосовании, а не формулировок высказываний. На карте видно, как участники объединяются в группы по сходству голосов, в чём они расходятся и какие высказывания получают поддержку в разных группах мнений. Для создания карты Agora использует [Red Dwarf](https://github.com/polis-community/red-dwarf) — библиотеку машинного обучения с открытым исходным кодом, а не большую языковую модель (LLM). Анализ детерминирован: одни и те же голоса и настройки дают одну и ту же карту. Такая воспроизводимость упрощает проверку результатов и делает их надёжнее для этой задачи, чем при использовании одной лишь языковой модели.",
          },
          {
            question: "Чем консенсус отличается от поддержки большинства?",
            answer:
              "Для поддержки большинства достаточно, чтобы с высказыванием согласилось больше половины всех участников. Для консенсуса нужна поддержка в разных группах мнений, поэтому голоса более многочисленной группы не могут просто перевесить голоса меньшей. В Agora консенсус не означает единогласия: он показывает, что высказывание признают приемлемым люди с принципиально разными взглядами.",
          },
          {
            question: "Что такое группы мнений и объединяющие высказывания?",
            answer:
              "Группы мнений — это группы участников, которые голосуют похожим образом. Их определяют по голосам, а не по демографическим данным или меткам ИИ. Объединяющие высказывания получают поддержку в разных группах, даже если те расходятся по многим другим вопросам.",
          },
          getComparisonFaq("ru"),
          {
            question: "Определяет ли ИИ результаты?",
            answer:
              "Нет. Agora определяет группы мнений и находит точки соприкосновения с помощью детерминированного анализа того, как голосуют участники, а не с помощью генеративного ИИ. Только после этого Mistral Large даёт каждой группе название и кратко описывает её взгляды, опираясь на высказывания, которые лучше всего её характеризуют. Названия и описания помогают понять результаты, но не определяют их. Под описанием каждой группы по-прежнему видны сами высказывания, а владельцы активности могут отключить сводки ИИ.",
          },
          {
            question: "Мы достигли консенсуса. Что дальше?",
            answer:
              "Консенсус показывает, что группа готова поддержать, но не определяет, с чего начать. Перенесите в приоритизацию самые сильные предложения, по которым достигнут консенсус или которые объединяют разные группы. Участники расставят варианты по важности, а Agora составит общий список приоритетов. На него можно опираться при составлении дорожной карты, бюджета или плана действий, а также при принятии окончательного решения. [Посмотрите, как команда из 30 человек с помощью этого подхода совместно разработала хартию об использовании ИИ](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Как работает приоритизация",
        items: [
          ...methodQuestions("ru"),
          {
            question: "Что такое плюральное голосование?",
            answer: [
              "Плюральное голосование — это дополнительный экспериментальный способ ранжирования предложений по итогам квадратичного голосования. Он придаёт больший вес предложениям, которые поддерживают участники из разных групп. Так идея, которую поддерживает одна большая группа, не оказывается автоматически на первом месте.",
              "Группы можно сформировать по ответам на вопрос анкеты, например о возрасте или регионе, или использовать группы мнений, выявленные при картировании. Все голосуют как обычно, а организаторы могут сравнить рейтинг по итогам плюрального голосования с исходным рейтингом, который остаётся видимым.",
              "В основе этого подхода лежит метод [Connection-Oriented Cluster Match (COCM)](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4311507).",
            ].join("\n\n"),
          },
        ],
      },
      {
        title: "Конфиденциальность и доверие",
        items: [
          {
            question: "Кто видит мои данные и то, как я голосую?",
            answer:
              "Вы участвуете под именем пользователя, которое не обязательно должно совпадать с вашим настоящим именем. В открытых результатах видны общие итоги, но не то, как голосовал каждый участник. Мы не используем рекламные файлы cookie и не продаём ваши данные в рекламных целях. Организаторам доступны более подробные сведения по их собственным проектам. О том, кто какие данные видит, читайте в нашей [Политике конфиденциальности](/legal/privacy).",
          },
          {
            question:
              "Как Agora проверяет право на участие без раскрытия персональных данных?",
            answer: [
              "В некоторых проектах нужно проверять, кто в них участвует. Для таких случаев Agora поддерживает [доказательства с нулевым разглашением](https://en.wikipedia.org/wiki/Zero-knowledge_proof). Они позволяют подтвердить какой-либо факт о себе, не раскрывая исходных данных. Например, можно доказать, что вы старше 18 лет, не сообщая дату рождения.",
              "В прошлых проектах участники подтверждали своё гражданство, посещение мероприятия или наличие адреса электронной почты в конкретном университете или компании. Мы подбираем и настраиваем способ подтверждения для каждого проекта отдельно. [Свяжитесь с нами](mailto:hello@zkorum.com), чтобы обсудить ваш проект.",
            ].join("\n\n"),
          },
          {
            question: "Есть ли в Agora сквозное шифрование?",
            answer:
              "Сквозное шифрование появится в Agora, но пока оно недоступно. Когда мы его запустим, то расскажем, какие данные оно защищает.",
          },
          {
            question: "Соответствует ли Agora требованиям GDPR?",
            answer:
              "Компания ZKorum SAS разрабатывает Agora во Франции. Уже на этапе проектирования мы учитываем принципы защиты конфиденциальности и минимизации данных, права пользователей и обязательства по GDPR.",
          },
        ],
      },
      {
        title: "Открытая инфраструктура",
        items: [
          {
            question: "Открыт ли исходный код Agora?",
            answer: [
              "Да. Код Agora доступен на [GitHub](https://github.com/zkorum/agora) под лицензиями с открытым исходным кодом. Мы приветствуем аудит, обратную связь и вклад сообщества в разработку.",
              "Agora также опирается на другие проекты с открытым исходным кодом. Для картирования мы используем [Red Dwarf](https://github.com/polis-community/red-dwarf) — библиотеку для построения карт мнений, в разработке которой мы участвуем. На её создание напрямую вдохновил проект [Pol.is](https://github.com/compdemocracy/polis), исходный код которого открыт по лицензии AGPL. Для попарного сравнения и выбора лучшего и худшего вариантов при приоритизации используется библиотека [Solidago](https://solidago.tournesol.app/), которую разработала команда Tournesol ([https://tournesol.app/](https://tournesol.app/)).",
              "Мы считаем, что демократии нужна цифровая инфраструктура, которую любой может использовать, изменять и улучшать. Наша дорожная карта тоже открыта: [помогите определить, что мы создадим дальше](/activity/nRAynpw).",
            ].join("\n\n"),
          },
          {
            question: "Может ли Agora работать с другими инструментами?",
            answer:
              "Да. Для интеграции с другими инструментами в Agora есть импорт, экспорт и встраивание. Исходный код открыт, а API пока в разработке. Мы также запустили инициативу [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). Теперь DDS развивает группа сообщества W3C, чтобы инструменты для обсуждений могли работать вместе без привязки к одному протоколу.",
          },
        ],
      },
    ],
  },
};

export function getFaqContent(locale: string): FaqContent {
  return faqContentByLocale[toLocale(locale) ?? "en"];
}
