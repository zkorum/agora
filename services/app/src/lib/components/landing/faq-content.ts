import type { locales } from "#lib/paraglide/runtime.js";
import { toLocale } from "#lib/paraglide/runtime.js";

import { getComparisonFaq } from "./faq-comparison-content.js";
import { facilitationSkillHref } from "./links.js";

export interface FaqItem {
  question: string;
  answer: string;
  bullets?: {
    lead: string;
    description: string;
    preview?: PrioritizingMethod;
  }[];
  closingLead?: string;
  closing?: string;
  comparison?: FaqComparison;
  prioritizingGuide?: boolean;
}

export type PrioritizingMethod = "pairwise" | "best-worst" | "quadratic";

export interface FaqComparison {
  firstColumnLabel: string;
  columns: readonly [string, string];
  rows: readonly FaqComparisonRow[];
}

export interface FaqComparisonRow {
  feature: string;
  values: readonly [string, string];
}

export interface FaqGroup {
  title: string;
  items: FaqItem[];
}

interface FaqContent {
  questionCountLabel: string;
  groups: FaqGroup[];
}

type Locale = (typeof locales)[number];

export const faqContentByLocale: Record<Locale, FaqContent> = {
  en: {
    questionCountLabel: "questions",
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
          {
            question:
              "How do I choose between Gathering, Mapping and Prioritizing?",
            answer:
              "Most questions can work in any of the three. The difference is what you get back. Say you're asking residents how to improve their neighborhood:",
            bullets: [
              {
                lead: "Prioritizing gives you a ranked list.",
                description:
                  "Residents add ideas and rank them, for example by comparing them in pairs. You end up with a clear list of what people want most.",
              },
              {
                lead: "Mapping gives you a map of opinions.",
                description:
                  "Residents write short statements and respond agree, disagree or unsure to each other's. You see where views split and where there's common ground across groups.",
              },
              {
                lead: "Gathering gives you a pool of proposals.",
                description:
                  "It works like a classic call for proposals: residents submit ideas without reacting to each other's yet. You can review them and merge duplicates before moving on to mapping, prioritizing or quadratic voting. It's less engaging, though, because participants can't react right away.",
              },
            ],
            closing: `Each step works on its own, and you can also combine them. [Download the AI skill](${facilitationSkillHref}) or [read the facilitation guide](/resources/facilitation-guide).`,
          },
          {
            question: "How does moderation work?",
            answer: [
              "You can moderate participant input at any time, with a reason. Moderated content stops receiving votes and is left out of new analyses. The content and your reason stay visible only in the Moderation History, so participants can see what was moderated and why. You can undo this. If someone keeps causing problems, you can restrict what they can do.",
              "Participants can also report content such as spam, misleading information, harassment, private information, or illegal content. You see the reason and explanation, but not who sent the report. Agora also reviews reports separately.",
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
              "No. Agora identifies opinion groups and finds common ground through deterministic analysis of voting patterns, not generative AI. Once the groups are identified, Mistral Large draws on the statements that best represent each group to give it a name and summarize its views. The names and summaries help explain the results; they don’t determine them. The original statements remain visible under each group, and conversation owners can turn off AI summaries.",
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
          {
            question: "What methods can I use to prioritize?",
            answer:
              "Agora offers three methods. Click on each name below to try:",
            bullets: [
              {
                lead: "Pairwise voting:",
                description:
                  "participants choose between two proposals at a time. It's the quickest and simplest way to vote.",
                preview: "pairwise",
              },
              {
                lead: "Best–worst voting:",
                description:
                  "participants pick the most and least important proposals from a small set. Each vote gives more information than a pairwise choice.",
                preview: "best-worst",
              },
              {
                lead: "Quadratic voting:",
                description:
                  "participants spread a limited budget of credits across proposals, showing not only what they prefer but how strongly.",
                preview: "quadratic",
              },
            ],
            prioritizingGuide: true,
          },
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
              "You take part under a username, which doesn't have to be your real name. Public results show totals, not how each person voted. We don't use advertising cookies or sell your data for advertising. Organizers can access more detail for their own projects. Our [Privacy Policy](https://www.agoracitizen.app/legal/privacy/) explains who can see what.",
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
              "We believe democracy needs digital infrastructure that anyone can use, modify, and improve. Our roadmap is open too: [help shape what we build next](https://www.agoracitizen.app/conversation/nRAynpw).",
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
    questionCountLabel: "Fragen",
    groups: [
      {
        title: "Nutzung von Agora",
        items: [
          {
            question: "Für wen ist Agora gedacht?",
            answer:
              "Agora richtet sich an Menschen, die Veranstaltungen moderieren, Gemeinschaften organisieren oder Beteiligungsprozesse begleiten. Auch Unternehmen, DAOs, NGOs und öffentliche Einrichtungen können Agora nutzen, wenn sie unterschiedliche Sichtweisen besser verstehen möchten.",
          },
          {
            question:
              "Wann nutze ich den Diskussionsmodus und wann den Priorisierungsmodus?",
            answer:
              "Ist die Frage noch offen? Im Diskussionsmodus sammeln Sie Sichtweisen und finden heraus, worüber Uneinigkeit herrscht und worauf sich die Gruppe verständigen kann. Liegen bereits Vorschläge vor, hilft der Priorisierungsmodus, sie nach Wichtigkeit zu ordnen. [Zum Moderationsleitfaden](/resources/facilitation-guide).",
          },
          {
            question: "Wir haben einen Konsens gefunden. Wie geht es weiter?",
            answer:
              "Ein Konsens zeigt, was die Gruppe mitträgt. Er sagt noch nichts darüber aus, was zuerst geschehen soll. Übernehmen Sie die Vorschläge mit dem breitesten Rückhalt in den Priorisierungsmodus. Die Teilnehmenden vergleichen sie; mit [Solidago](https://solidago.tournesol.app/) erstellt Agora daraus eine gemeinsame Rangfolge. Sie kann als Grundlage für einen Zeitplan, ein Budget, konkrete Maßnahmen oder eine Entscheidung dienen. [So hat ein 30-köpfiges Team seine KI-Charta gemeinsam erarbeitet](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Wie Konsens funktioniert",
        items: [
          {
            question: "Wie findet Agora Gemeinsamkeiten?",
            answer:
              "Zu jeder Aussage wählen die Teilnehmenden „Stimme zu“, „Stimme nicht zu“ oder „Unsicher“. Agora wertet die Muster in diesen Stimmen aus, nicht den Wortlaut der Aussagen. Die Karte zeigt, wer ähnlich abstimmt, wo die Meinungen auseinandergehen und welche Aussagen gruppenübergreifend Unterstützung finden. Agora nutzt dafür [Red Dwarf](https://github.com/polis-community/red-dwarf), eine freie Bibliothek für maschinelles Lernen. Dafür ist kein großes Sprachmodell (LLM) nötig. Dieselben Stimmen und Einstellungen ergeben dieselbe Karte. Die Ergebnisse lassen sich so überprüfen und sind für diese Aufgabe verlässlicher als die Einschätzung eines LLM allein.",
          },
          {
            question: "Was unterscheidet Konsens von einer Mehrheit?",
            answer:
              "Eine Aussage hat eine Mehrheit, wenn die meisten Teilnehmenden ihr zustimmen. Für einen Konsens braucht sie Rückhalt in allen Meinungsgruppen. Eine zahlenmäßig große Gruppe kann eine kleinere also nicht einfach überstimmen. Konsens bedeutet bei Agora nicht Einstimmigkeit, sondern Zustimmung über die wesentlichen Meinungsunterschiede hinweg.",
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
              "Nein. Agora erkennt Meinungsgruppen und Gemeinsamkeiten anhand einer deterministischen Auswertung der Stimmen. Erst danach benennt Mistral Large die Gruppen und fasst deren Sichtweisen anhand der jeweils charakteristischen Aussagen zusammen. Namen und Zusammenfassungen erläutern das Ergebnis, sie bestimmen es nicht. Die ursprünglichen Aussagen bleiben bei jeder Gruppe sichtbar. Wer die Diskussion organisiert, kann die KI-Zusammenfassungen abschalten.",
          },
          {
            question: "Wie funktioniert der Priorisierungsmodus?",
            answer:
              "Die Teilnehmenden sehen jeweils einige Vorschläge und wählen daraus den wichtigsten und den unwichtigsten. [Solidago](https://solidago.tournesol.app/) führt diese Entscheidungen zu einer gemeinsamen Rangfolge zusammen. Wir arbeiten daran, zusätzlich quadratische Abstimmungen anzubieten.",
          },
        ],
      },
      {
        title: "Datenschutz & Vertrauen",
        items: [
          {
            question: "Wie schützen Zero-Knowledge-Beweise die Privatsphäre?",
            answer:
              "Mit einem [Zero-Knowledge-Beweis (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) können Teilnehmende etwa ihre Berechtigung oder Einmaligkeit belegen, ohne personenbezogene Daten offenzulegen. Sie können beispielsweise ihre Altersgruppe nachweisen, ohne ihr genaues Alter zu nennen. Agora unterstützt derzeit [ZK Passport](https://rarimo.com/) für anonyme Nachweise zu Staatsangehörigkeit, Alter und Geschlecht. Kontaktieren Sie uns, wenn Sie andere Nachweise einrichten möchten, etwa für eine Veranstaltungsteilnahme, einen GPS-Standort oder eine WLAN-Verbindung.",
          },
          {
            question: "Ist die Teilnahme an Agora anonym?",
            answer:
              "Agora ermöglicht eine datensparsame Teilnahme. Ob sie anonym bleibt, hängt von den Einstellungen und davon ab, was die Teilnehmenden selbst schreiben. [Warum Zero-Knowledge-Beweise allein die Privatsphäre nicht schützen können](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "Wie funktioniert die Moderation?",
            answer:
              "Alle können Inhalte melden, etwa Spam, irreführende, antisoziale, sexuelle oder rechtswidrige Beiträge sowie die Veröffentlichung privater Daten (Doxing). Wer die Diskussion erstellt hat oder moderiert, kann auf Meldungen reagieren. Die Maßnahmen sind im Moderationsverlauf dokumentiert.",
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
            answer:
              "Ja. Der Quellcode steht auf [GitHub](https://github.com/zkorum/agora) unter freien Lizenzen zur Verfügung. Wir freuen uns über Prüfungen, Rückmeldungen und Beiträge. Demokratie braucht aus unserer Sicht eine digitale Infrastruktur, die alle nutzen, verändern und verbessern können. Auch unsere Entwicklungsplanung ist öffentlich. [Entscheiden Sie mit, woran wir als Nächstes arbeiten](https://www.agoracitizen.app/conversation/nRAynpw).",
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
    questionCountLabel: "प्रश्न",
    groups: [
      {
        title: "Agora का उपयोग करना",
        items: [
          {
            question: "Agora किसके लिए है?",
            answer:
              "Agora उन सभी समूहों के लिए है जो मतभेदों के बावजूद एक-दूसरे का नज़रिया समझना चाहते हैं। इनमें संचालक, कार्यक्रम आयोजक, नागरिक भागीदारी पर काम करने वाली टीमें, समुदाय प्रबंधक, कंपनियाँ, DAO, गैर-सरकारी संगठन और सार्वजनिक संस्थाएँ शामिल हैं।",
          },
          {
            question: "चर्चा मोड और प्राथमिकता निर्धारण मोड में से किसे चुनें?",
            answer:
              "अगर सवाल अभी खुला है, तो चर्चा मोड चुनें। इसमें आप अलग-अलग नज़रिए जान सकते हैं और देख सकते हैं कि सहमति और असहमति कहाँ है। अगर प्रस्ताव पहले से तैयार हैं और आप उनका महत्व तय करना चाहते हैं, तो प्राथमिकता निर्धारण मोड चुनें। [संचालन मार्गदर्शिका पढ़ें](/resources/facilitation-guide)।",
          },
          {
            question: "सहमति बन गई है। अब आगे क्या करें?",
            answer:
              "सहमति से पता चलता है कि समूह किन प्रस्तावों का समर्थन करता है, लेकिन यह तय नहीं होता कि पहले क्या किया जाए। जिन प्रस्तावों को अलग-अलग मत समूहों का सबसे मज़बूत समर्थन मिला है, उन्हें प्राथमिकता निर्धारण मोड में ले जाएँ। प्रतिभागी विकल्पों की तुलना करते हैं और Agora [Solidago](https://solidago.tournesol.app/) की मदद से साझा प्राथमिकता सूची बनाता है। इसके आधार पर आप योजना, बजट, अगले कदम या अंतिम फ़ैसला तय कर सकते हैं। [देखें कि कैसे 30 लोगों की एक टीम ने इसी तरीके से अपना एआई चार्टर मिलकर लिखा](/resources/ai-charter-workshop)।",
          },
        ],
      },
      {
        title: "सहमति कैसे काम करती है",
        items: [
          {
            question: "Agora सहमति के बिंदु कैसे खोजता है?",
            answer:
              "हर कथन पर प्रतिभागी “सहमत”, “असहमत” या “तय नहीं” चुनते हैं। Agora कथनों के शब्दों के बजाय मतदान के रुझानों को देखता है। मानचित्र दिखाता है कि किन लोगों की राय मिलती है, कहाँ मतभेद हैं और किन कथनों को अलग-अलग मत समूहों का समर्थन मिलता है। इसे बनाने के लिए Agora [Red Dwarf](https://github.com/polis-community/red-dwarf) नाम की ओपन-सोर्स मशीन लर्निंग लाइब्रेरी इस्तेमाल करता है। इसके लिए बड़े भाषा मॉडल (LLM) की ज़रूरत नहीं होती। मत और सेटिंग्स एक जैसी हों तो मानचित्र भी वही बनता है। इससे नतीजों को जाँचना आसान होता है और इस काम के लिए वे अकेले LLM पर निर्भर रहने से अधिक भरोसेमंद होते हैं।",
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
              "नहीं। Agora मत समूहों और सहमति के बिंदुओं की पहचान मतदान के रुझानों के विश्लेषण से करता है, जनरेटिव एआई से नहीं। समूह बनने के बाद Mistral Large हर समूह का प्रतिनिधित्व करने वाले कथनों के आधार पर उसे एक नाम देता है और उसकी राय का सार लिखता है। ये नाम और सार नतीजे समझने में मदद करते हैं, उन्हें तय नहीं करते। हर समूह के मूल कथन दिखाई देते हैं। चर्चा के आयोजक एआई सारांश बंद कर सकते हैं।",
          },
          {
            question: "प्राथमिकता निर्धारण मोड कैसे काम करता है?",
            answer:
              "प्रतिभागियों को एक बार में कुछ प्रस्ताव दिखते हैं। वे उनमें से सबसे ज़रूरी और सबसे कम ज़रूरी प्रस्ताव चुनते हैं। [Solidago](https://solidago.tournesol.app/) इन चुनावों को मिलाकर साझा रैंकिंग बनाता है। हम एक और विकल्प के रूप में द्विघात मतदान जोड़ने पर काम कर रहे हैं।",
          },
        ],
      },
      {
        title: "गोपनीयता और विश्वास",
        items: [
          {
            question: "Agora शून्य-ज्ञान प्रमाणों से निजता की रक्षा कैसे करता है?",
            answer:
              "[शून्य-ज्ञान प्रमाण (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) से प्रतिभागी अपनी निजी जानकारी बताए बिना पात्रता साबित कर सकते हैं या यह दिखा सकते हैं कि वे एक ही व्यक्ति के रूप में भाग ले रहे हैं। उदाहरण के लिए, आप अपनी सटीक उम्र बताए बिना अपना आयु वर्ग साबित कर सकते हैं। अभी Agora [ZK Passport](https://rarimo.com/) का समर्थन करता है, जिससे पहचान गुप्त रखते हुए नागरिकता, उम्र और लिंग का प्रमाण दिया जा सकता है। अगर आप किसी कार्यक्रम में मौजूदगी, GPS स्थान या वाई-फ़ाई कनेक्शन का गुमनाम प्रमाण जैसी कोई दूसरी व्यवस्था अपनाना चाहते हैं, तो हमसे संपर्क करें।",
          },
          {
            question: "क्या Agora में भाग लेने वालों की पहचान गुप्त रहती है?",
            answer:
              "Agora में अपनी निजता बचाते हुए भाग लेना संभव है। पहचान गुप्त रहेगी या नहीं, यह सेटिंग्स पर और इस पर निर्भर करता है कि प्रतिभागी खुद क्या लिखते हैं। [जानें कि निजता के लिए अकेले शून्य-ज्ञान प्रमाण काफ़ी क्यों नहीं हैं](/resources/why-zk-proofs-alone-arent-enough)।",
          },
          {
            question: "मॉडरेशन कैसे काम करता है?",
            answer:
              "कोई भी स्पैम, भ्रामक, असामाजिक, यौन या अवैध सामग्री की शिकायत कर सकता है। किसी की निजी जानकारी उजागर किए जाने की भी शिकायत की जा सकती है। चर्चा के आयोजक और मॉडरेटर शिकायतों पर कार्रवाई कर सकते हैं। हर कार्रवाई मॉडरेशन के इतिहास में दर्ज होती है।",
          },
          {
            question: "क्या Agora GDPR के अनुरूप है?",
            answer:
              "Agora को फ़्रांस में ZKorum SAS विकसित करता है। इसे बनाते समय शुरू से ही निजता की रक्षा, केवल आवश्यक डेटा के संग्रह, उपयोगकर्ताओं के अधिकारों और GDPR के दायित्वों को ध्यान में रखा जाता है।",
          },
        ],
      },
      {
        title: "खुला बुनियादी ढांचा",
        items: [
          {
            question: "क्या Agora ओपन सोर्स है?",
            answer:
              "हाँ। Agora का कोड [GitHub](https://github.com/zkorum/agora) पर ओपन-सोर्स लाइसेंस के तहत उपलब्ध है। हम समुदाय को इसकी जाँच करने, सुझाव देने और योगदान करने के लिए आमंत्रित करते हैं। हमारा मानना है कि लोकतंत्र के लिए ऐसा डिजिटल ढाँचा ज़रूरी है जिसे कोई भी इस्तेमाल कर सके, बदल सके और बेहतर बना सके। हमारे विकास की योजना भी सार्वजनिक है। [आगे क्या बनाया जाए, यह तय करने में मदद करें](https://www.agoracitizen.app/conversation/nRAynpw)।",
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
    questionCountLabel: "questions",
    groups: [
      {
        title: "Utiliser Agora",
        items: [
          {
            question: "À qui s'adresse Agora ?",
            answer:
              "Agora s'adresse aux facilitateurs, organisateurs d'événements, équipes de participation citoyenne, responsables de communautés, entreprises, DAO, ONG, institutions publiques et à tout groupe qui doit comprendre des personnes aux points de vue différents.",
          },
          {
            question:
              "Comment choisir entre le mode Conversation et le mode Priorisation ?",
            answer:
              "Utilisez le mode Conversation lorsque la question reste ouverte et que vous voulez recueillir des perspectives, cartographier les désaccords et trouver un terrain d'entente. Utilisez le mode Priorisation lorsque vous avez déjà des propositions et que vous avez besoin d'une liste classée de ce qui compte le plus. [Lire le guide de facilitation](/resources/facilitation-guide).",
          },
          {
            question: "Puis-je utiliser les deux modes ensemble ?",
            answer:
              "Oui. Commencez par le mode Conversation pour identifier les propositions consensuelles ou passerelles, puis transférez-les dans le mode Priorisation. Celui-ci utilise [Solidago](https://solidago.tournesol.app/) pour produire une liste de priorités partagées. [Découvrez comment une équipe de 30 personnes a rédigé sa charte d'IA avec ce processus](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Fonctionnement du consensus",
        items: [
          {
            question: "Comment Agora trouve-t-il un terrain d'entente ?",
            answer:
              "Les participants votent « D'accord », « Pas d'accord » ou « Incertain » sur des propositions. Agora cartographie ensuite les schémas de vote, et non la formulation des propositions, pour montrer où les personnes se regroupent, où elles divergent et quelles propositions reçoivent du soutien dans différents groupes d'opinion. Pour établir cette carte, Agora utilise [Red Dwarf](https://github.com/polis-community/red-dwarf), une bibliothèque open source d’apprentissage automatique, et non un grand modèle de langage (LLM). L’analyse est déterministe : les mêmes votes et paramètres produisent la même carte. Cette reproductibilité rend les résultats plus faciles à vérifier et plus fiables pour cette tâche que si l’on s’en remettait uniquement à un LLM.",
          },
          {
            question: "Quelle est la différence entre consensus et majorité ?",
            answer:
              "Une proposition majoritaire est soutenue par la plupart des participants dans l'ensemble. Une proposition consensuelle est soutenue par les différents groupes d'opinion, elle ne peut donc pas simplement écraser un groupe plus petit. Dans Agora, le consensus ne signifie pas que tout le monde est d'accord ; cela signifie que la proposition a une légitimité au-delà des principales différences présentes.",
          },
          {
            question:
              "Que sont les groupes d'opinion et les propositions passerelles ?",
            answer:
              "Les groupes d'opinion sont des ensembles de participants qui votent de manière similaire. Ils sont déduits du comportement de vote, et non de données démographiques ou d'étiquettes d'IA. Les propositions passerelles sont soutenues par différents groupes, même lorsque ces mêmes groupes sont en désaccord sur beaucoup d'autres points.",
          },
          getComparisonFaq("fr"),
          {
            question: "L'IA décide-t-elle des résultats ?",
            answer:
              "Non. Agora identifie les groupes d’opinion et fait ressortir le terrain d’entente grâce à une analyse déterministe des schémas de vote, sans IA générative. Ce n’est qu’ensuite que Mistral Large s’appuie sur les propositions les plus représentatives de chaque groupe pour lui donner un nom et résumer ses points de vue. Ces noms et résumés aident à comprendre les résultats, sans les déterminer. Les propositions d’origine restent visibles sous chaque groupe, et les propriétaires de la conversation peuvent désactiver les résumés par IA.",
          },
          {
            question: "Comment fonctionne le mode Priorisation ?",
            answer:
              "Agora utilise actuellement le vote par comparaison (méthode Best-Worst Scaling) : les participants voient de petits ensembles de propositions et choisissent, dans chacun, la plus importante et la moins importante. [Solidago](https://solidago.tournesol.app/) combine ces choix pour produire un classement commun. Nous travaillons à l’ajout du vote quadratique comme autre option.",
          },
        ],
      },
      {
        title: "Confidentialité et confiance",
        items: [
          {
            question:
              "Comment Agora protège-t-il la vie privée avec les preuves à divulgation nulle de connaissance ?",
            answer:
              "Les [preuves à divulgation nulle de connaissance (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) permettent aux participants de prouver une éligibilité ou une unicité sans révéler de données personnelles. Par exemple, prouver votre tranche d'âge à Agora sans révéler votre âge exact. Agora prend actuellement en charge [Rarimo](https://rarimo.com/), qui permet de prouver anonymement la citoyenneté, l'âge et le genre. Contactez-nous si vous souhaitez découvrir et configurer d'autres systèmes d'identité, comme une preuve anonyme de présence à un événement, une localisation GPS ou même une connexion Wi-Fi.",
          },
          {
            question: "La participation sur Agora est-elle anonyme ?",
            answer:
              "Agora permet une participation respectueuse de la vie privée, mais l'anonymat dépend de la configuration et de ce que les personnes écrivent. [Pourquoi les ZKP seules ne suffisent pas à protéger la vie privée](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "Comment fonctionne la modération ?",
            answer:
              "Tout le monde peut signaler du contenu comme du spam, du contenu trompeur, antisocial, sexuel, de la divulgation de données personnelles ou du contenu illégal. Les créateurs de conversations et les modérateurs peuvent agir sur les signalements, et les actions de modération sont enregistrées dans l'historique de modération.",
          },
          {
            question: "Agora est-il conforme au RGPD ?",
            answer:
              "Agora est développé par ZKorum SAS en France et conçu autour de la protection de la vie privée dès la conception, de la minimisation des données, des droits des utilisateurs et des obligations du RGPD.",
          },
        ],
      },
      {
        title: "Infrastructure ouverte",
        items: [
          {
            question: "Agora est-il open source ?",
            answer:
              "Oui. Le code d'Agora est disponible sur [GitHub](https://github.com/zkorum/agora) sous licences open source. Nous encourageons les audits, les retours et les contributions de la communauté. Nous défendons l'idée que la démocratie a besoin d'une infrastructure numérique que chacun peut utiliser, modifier et améliorer. Notre feuille de route produit est également ouverte. [Contribuez à définir nos prochaines évolutions](https://www.agoracitizen.app/conversation/nRAynpw).",
          },
          {
            question: "Agora peut-il fonctionner avec d'autres outils ?",
            answer:
              "Oui. Agora prend en charge une interopérabilité pratique via les imports, exports, intégrations, API en cours de développement et code open source. Nous avons aussi lancé le [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). Un groupe communautaire du W3C le développe désormais pour que les outils de délibération puissent fonctionner ensemble sans dépendre d’un protocole unique.",
          },
        ],
      },
    ],
  },
  es: {
    questionCountLabel: "preguntas",
    groups: [
      {
        title: "Usar Agora",
        items: [
          {
            question: "¿Para quién es Agora?",
            answer:
              "Agora es para facilitadores, organizadores de eventos, equipos de participación cívica, responsables de comunidades, empresas, DAO, ONG, instituciones públicas y cualquier grupo que necesite entender a personas con puntos de vista diferentes.",
          },
          {
            question:
              "¿Cómo elijo entre el modo Conversación y el modo Priorización?",
            answer:
              "Usa el modo Conversación cuando la pregunta sigue abierta y quieres recoger perspectivas, mapear desacuerdos y encontrar puntos en común. Usa el modo Priorización cuando ya tienes propuestas y necesitas una lista ordenada de lo que más importa. [Lee la guía de facilitación](/resources/facilitation-guide).",
          },
          {
            question: "¿Puedo usar ambos modos juntos?",
            answer:
              "Sí. Empieza con el modo Conversación para identificar propuestas de consenso o propuestas puente y luego pásalas al modo Priorización. Este utiliza [Solidago](https://solidago.tournesol.app/) para generar una lista de prioridades compartidas. [Descubre cómo un equipo de 30 personas redactó su carta de uso de la IA con este proceso](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Cómo funciona el consenso",
        items: [
          {
            question: "¿Cómo encuentra Agora puntos en común?",
            answer:
              "Las personas participantes votan «De acuerdo», «En desacuerdo» o «No seguro» sobre afirmaciones. Luego Agora mapea los patrones de esos votos, no la redacción de las afirmaciones, para mostrar dónde se agrupan las personas, dónde divergen y qué afirmaciones reciben apoyo entre distintos grupos de opinión. Para crear el mapa, Agora utiliza [Red Dwarf](https://github.com/polis-community/red-dwarf), una biblioteca de aprendizaje automático de código abierto, no un modelo de lenguaje de gran tamaño (LLM). El análisis es determinista: los mismos votos y parámetros producen el mismo mapa. Esta reproducibilidad hace que los resultados sean más fáciles de verificar y más fiables para esta tarea que si se usara solo un LLM.",
          },
          {
            question: "¿Cuál es la diferencia entre consenso y mayoría?",
            answer:
              "Una afirmación mayoritaria está apoyada por la mayoría de participantes en conjunto. Una afirmación de consenso está apoyada por distintos grupos de opinión, por lo que no puede simplemente imponerse sobre un grupo menor. En Agora, consenso no significa que todo el mundo esté de acuerdo; significa que la afirmación tiene legitimidad a través de las principales diferencias presentes.",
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
              "No. Agora identifica los grupos de opinión y sus puntos en común mediante un análisis determinista de los patrones de voto, no con IA generativa. Una vez formados los grupos, Mistral Large se basa en las afirmaciones más representativas de cada uno para darle un nombre y resumir sus puntos de vista. Los nombres y resúmenes ayudan a interpretar los resultados, pero no los determinan. Las afirmaciones originales siguen visibles debajo de cada grupo y los propietarios de la conversación pueden desactivar los resúmenes con IA.",
          },
          {
            question: "¿Cómo funciona el modo Priorización?",
            answer:
              "Actualmente, Agora utiliza la votación por comparación (método Best-Worst Scaling): los participantes ven pequeños conjuntos de propuestas y eligen la más importante y la menos importante de cada conjunto. [Solidago](https://solidago.tournesol.app/) combina esas elecciones en una clasificación compartida. Estamos trabajando para añadir el voto cuadrático como otra opción.",
          },
        ],
      },
      {
        title: "Privacidad y confianza",
        items: [
          {
            question:
              "¿Cómo protege Agora la privacidad con pruebas de conocimiento cero?",
            answer:
              "Las [pruebas de conocimiento cero (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) permiten a las personas demostrar elegibilidad o unicidad sin revelar datos personales. Por ejemplo, demostrar tu grupo de edad a Agora sin revelar tu edad real. Actualmente Agora admite [Rarimo](https://rarimo.com/), que permite demostrar ciudadanía, edad y género de forma anónima. Contáctanos si quieres descubrir y configurar otros sistemas de identidad, como prueba anónima de asistencia a eventos, ubicación GPS o incluso conexión Wi-Fi.",
          },
          {
            question: "¿La participación en Agora es anónima?",
            answer:
              "Agora admite participación que preserva la privacidad, pero el anonimato depende de la configuración y de lo que escriban las personas. [Por qué las ZKP por sí solas no bastan para proteger la privacidad](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "¿Cómo funciona la moderación?",
            answer:
              "Cualquier persona puede reportar contenido como spam, información engañosa, contenido antisocial, sexual, divulgación de datos personales o contenido ilegal. Los creadores de conversaciones y moderadores pueden actuar sobre los reportes, y las acciones de moderación quedan registradas en el historial de moderación.",
          },
          {
            question: "¿Agora cumple con el RGPD?",
            answer:
              "Agora es desarrollado por ZKorum SAS en Francia y está diseñado alrededor de la privacidad desde el diseño, la minimización de datos, los derechos de las personas usuarias y las obligaciones del RGPD.",
          },
        ],
      },
      {
        title: "Infraestructura abierta",
        items: [
          {
            question: "¿Agora es de código abierto?",
            answer:
              "Sí. El código de Agora está disponible en [GitHub](https://github.com/zkorum/agora) bajo licencias de código abierto. Animamos a la comunidad a auditar, enviar comentarios y contribuir. Defendemos la visión de que la democracia necesita infraestructura digital que cualquiera pueda usar, modificar y mejorar. Nuestra hoja de ruta de producto también es abierta. [Ayuda a dar forma a lo que construiremos después](https://www.agoracitizen.app/conversation/nRAynpw).",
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
    questionCountLabel: "أسئلة",
    groups: [
      {
        title: "استخدام Agora",
        items: [
          {
            question: "لمن صممت Agora؟",
            answer:
              "Agora موجهة للميسرين، ومنظمي الفعاليات، وفرق المشاركة المدنية، ومديري المجتمعات، والشركات، والـ DAOs، والمنظمات غير الحكومية، والمؤسسات العامة، وأي مجموعة تحتاج إلى فهم الناس عبر اختلافاتهم.",
          },
          {
            question: "كيف أختار بين وضع المحادثة ووضع تحديد الأولويات؟",
            answer:
              "استخدم وضع المحادثة عندما يكون السؤال ما زال مفتوحا وتريد جمع وجهات النظر، ورسم خريطة الخلاف، وإيجاد أرضية مشتركة. استخدم وضع تحديد الأولويات عندما تكون لديك مقترحات بالفعل وتحتاج إلى قائمة مرتبة بما هو الأهم. [اقرأ دليل التيسير](/resources/facilitation-guide).",
          },
          {
            question: "هل يمكنني استخدام الوضعين معا؟",
            answer:
              "نعم. ابدأ بوضع المحادثة لتحديد المقترحات المتوافق عليها أو الجسرية، ثم انقلها إلى وضع تحديد الأولويات الذي يستخدم [Solidago](https://solidago.tournesol.app/) لإنتاج قائمة أولويات مشتركة. [اكتشف كيف استخدم فريق من 30 شخصًا هذه العملية لكتابة ميثاقه للذكاء الاصطناعي](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "كيف يعمل الإجماع",
        items: [
          {
            question: "كيف تجد Agora الأرضية المشتركة؟",
            answer:
              "يصوّت المشاركون على العبارات باختيار «أوافق» أو «أرفض» أو «غير متأكد». ثم تحلّل أغورا أنماط التصويت، لا صياغة العبارات، لتوضّح كيف يتجمّع المشاركون، وأين تختلف آراؤهم، وأيّ العبارات تحظى بدعم من مجموعات رأي مختلفة. ولرسم الخريطة، تعتمد أغورا على مكتبة التعلّم الآلي مفتوحة المصدر [Red Dwarf](https://github.com/polis-community/red-dwarf)، لا على نموذج لغوي كبير (LLM). التحليل حتمي: الأصوات والإعدادات نفسها تعطي الخريطة نفسها. وتسهّل قابلية إعادة إنتاج النتائج التحقّق منها، وتجعلها أكثر موثوقية لهذه المهمة مقارنةً بالاعتماد على نموذج لغوي كبير وحده.",
          },
          {
            question: "ما الفرق بين الإجماع والأغلبية؟",
            answer:
              "عبارة الأغلبية يدعمها معظم المشاركين إجمالا. أما عبارة الإجماع فتلقى دعما عبر مجموعات الرأي، لذلك لا تستطيع ببساطة أن تتجاوز مجموعة أصغر. في Agora، لا يعني الإجماع أن الجميع متفقون؛ بل يعني أن العبارة لها شرعية عبر الاختلافات الرئيسية في الغرفة.",
          },
          {
            question: "ما مجموعات الرأي والعبارات الجسرية؟",
            answer:
              "مجموعات الرأي هي تجمعات من المشاركين الذين يصوتون بطرق متشابهة. يتم استنتاجها من سلوك التصويت، لا من البيانات الديموغرافية أو تسميات الذكاء الاصطناعي. العبارات الجسرية هي عبارات تدعمها مجموعات مختلفة، حتى عندما تختلف تلك المجموعات نفسها حول أشياء كثيرة أخرى.",
          },
          getComparisonFaq("ar"),
          {
            question: "هل يقرر الذكاء الاصطناعي النتائج؟",
            answer:
              "لا. تحدّد أغورا مجموعات الرأي وتكشف الأرضية المشتركة بتحليل حتمي لأنماط التصويت، لا باستخدام الذكاء الاصطناعي التوليدي. وبعد تحديد المجموعات، يستند نموذج Mistral Large إلى العبارات الأكثر تمثيلًا لكل مجموعة ليمنحها اسمًا ويلخّص وجهات نظرها. تُسهّل الأسماء والملخصات فهم النتائج، لكنها لا تحدّدها. وتظلّ العبارات الأصلية ظاهرة تحت كل مجموعة، ويمكن لمالكي المحادثة تعطيل ملخصات الذكاء الاصطناعي.",
          },
          {
            question: "كيف يعمل وضع تحديد الأولويات؟",
            answer:
              "تستخدم أغورا حاليًا طريقة «اختيار الأفضل والأسوأ» في التصويت. في كل جولة، يرى المشاركون مجموعة صغيرة من المقترحات ويختارون الأكثر أهمية والأقل أهمية. وتجمع [Solidago](https://solidago.tournesol.app/) هذه الاختيارات في ترتيب مشترك. ونعمل على إضافة التصويت التربيعي بوصفه خيارًا آخر.",
          },
        ],
      },
      {
        title: "الخصوصية والثقة",
        items: [
          {
            question:
              "كيف تحمي Agora الخصوصية باستخدام براهين المعرفة الصفرية؟",
            answer:
              "تتيح [براهين المعرفة الصفرية (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) للمشاركين إثبات الأهلية أو التفرد دون كشف أي بيانات شخصية. مثلا، يمكن إثبات فئتك العمرية لـ Agora دون كشف عمرك الفعلي. تدعم Agora حاليا [ZK Passport](https://rarimo.com/)، الذي يسمح بإثبات الجنسية والعمر والجندر بشكل مجهول. تواصل معنا إذا أردت استكشاف وتهيئة أنظمة هوية أخرى، مثل إثبات حضور فعالية بشكل مجهول، أو الموقع الجغرافي، أو حتى اتصال WiFi.",
          },
          {
            question: "هل المشاركة في Agora مجهولة؟",
            answer:
              "تدعم Agora مشاركة حافظة للخصوصية، لكن المجهولية تعتمد على الإعداد وعلى ما يكتبه الأشخاص. [لماذا لا تكفي براهين ZKP وحدها لحماية الخصوصية](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "كيف تعمل الإشرافات؟",
            answer:
              "يمكن لأي شخص الإبلاغ عن محتوى مثل الرسائل المزعجة أو المضللة أو المعادية للمجتمع أو الجنسية أو التي تكشف معلومات شخصية أو غير القانونية. يمكن لمنشئي المحادثات والمشرفين التصرف بناء على البلاغات، ويتم تسجيل إجراءات الإشراف في سجل الإشراف.",
          },
          {
            question: "هل Agora متوافقة مع GDPR؟",
            answer:
              "تطور ZKorum SAS في فرنسا منصة Agora، وهي مصممة حول الخصوصية حسب التصميم، وتقليل البيانات، وحقوق المستخدمين، والتزامات GDPR.",
          },
        ],
      },
      {
        title: "بنية تحتية مفتوحة",
        items: [
          {
            question: "هل Agora مفتوحة المصدر؟",
            answer:
              "نعم. كود Agora متاح على [GitHub](https://github.com/zkorum/agora) بموجب تراخيص مفتوحة المصدر. نشجع المجتمع على التدقيق وإرسال الملاحظات والمساهمة. نتمسك برؤية أن الديمقراطية تحتاج إلى بنية تحتية رقمية يستطيع أي شخص استخدامها وتعديلها وتحسينها. خارطة طريق منتجنا مفتوحة أيضًا. [ساهم في تشكيل ما نبنيه لاحقًا](https://www.agoracitizen.app/conversation/nRAynpw).",
          },
          {
            question: "هل يمكن أن تعمل Agora مع أدوات أخرى؟",
            answer:
              "نعم. تدعم Agora قابلية تشغيل بيني عملية عبر الاستيراد والتصدير والتضمين وواجهات API قيد التطوير والكود المفتوح المصدر. أطلقنا أيضًا مبادرة [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). وتتولى الآن مجموعة مجتمعية ضمن W3C تطويرها كي تتمكن أدوات المداولة من العمل معًا دون الاعتماد على بروتوكول واحد.",
          },
        ],
      },
    ],
  },
  fa: {
    questionCountLabel: "پرسش",
    groups: [
      {
        title: "استفاده از Agora",
        items: [
          {
            question: "Agora برای چه کسانی است؟",
            answer:
              "Agora برای تسهیلگران، برگزارکنندگان رویداد، تیم‌های مشارکت مدنی، مدیران جامعه، شرکت‌ها، DAOها، سازمان‌های مردم‌نهاد، نهادهای عمومی و هر گروهی است که نیاز دارد افراد را در میان تفاوت‌ها بهتر درک کند.",
          },
          {
            question: "چطور بین حالت گفت‌وگو و حالت اولویت‌بندی انتخاب کنم؟",
            answer:
              "وقتی پرسش هنوز باز است و می‌خواهید دیدگاه‌ها را جمع‌آوری کنید، اختلاف‌ها را نقشه‌برداری کنید و زمینه مشترک پیدا کنید، از حالت گفت‌وگو استفاده کنید. وقتی از قبل پیشنهادهایی دارید و به فهرستی رتبه‌بندی‌شده از مهم‌ترین موارد نیاز دارید، از حالت اولویت‌بندی استفاده کنید. [راهنمای تسهیلگری را بخوانید](/resources/facilitation-guide).",
          },
          {
            question: "آیا می‌توانم هر دو حالت را با هم استفاده کنم؟",
            answer:
              "بله. با حالت گفت‌وگو شروع کنید و پیشنهادهای اجماعی یا پل‌ساز را شناسایی کنید، سپس آن‌ها را به حالت اولویت‌بندی ببرید. این حالت با [Solidago](https://solidago.tournesol.app/) فهرستی از اولویت‌های مشترک می‌سازد. [ببینید چگونه یک تیم ۳۰ نفره با این فرایند منشور هوش مصنوعی خود را نوشت](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "اجماع چگونه کار می‌کند",
        items: [
          {
            question: "Agora چطور زمینه مشترک را پیدا می‌کند؟",
            answer:
              "شرکت‌کنندگان به گزاره‌ها با گزینه‌های «موافقم»، «مخالفم» یا «مطمئن نیستم» رأی می‌دهند. آگورا از الگوهای رأی‌گیری، نه از متن گزاره‌ها، نقشه‌ای ترسیم می‌کند که نشان می‌دهد چه کسانی رأی‌های مشابهی دارند، کجا اختلاف‌نظر هست و کدام گزاره‌ها در میان گروه‌های دیدگاهی مختلف حمایت می‌شوند. آگورا برای ترسیم این نقشه از کتابخانهٔ متن‌باز یادگیری ماشین [Red Dwarf](https://github.com/polis-community/red-dwarf) استفاده می‌کند، نه از مدل زبانی بزرگ (LLM). تحلیل قطعی است: رأی‌ها و تنظیمات یکسان، نقشهٔ یکسانی به دست می‌دهند. بازتولیدپذیری، بررسی درستی نتایج را آسان‌تر می‌کند و در این کاربرد، این روش از اتکا به یک مدل زبانی بزرگ به‌تنهایی قابل‌اعتمادتر است.",
          },
          {
            question: "تفاوت اجماع و اکثریت چیست؟",
            answer:
              "یک گزاره اکثریتی از سوی بیشتر شرکت‌کنندگان در کل حمایت می‌شود. یک گزاره اجماعی در میان گروه‌های نظر حمایت می‌شود، بنابراین نمی‌تواند صرفا یک گروه کوچک‌تر را کنار بزند. در Agora، اجماع به معنای موافقت همه نیست؛ یعنی گزاره در میان تفاوت‌های اصلی حاضر در جمع مشروعیت دارد.",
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
              "خیر. آگورا گروه‌های دیدگاهی و زمینهٔ مشترک را با تحلیل قطعی الگوهای رأی‌گیری مشخص می‌کند، نه با هوش مصنوعی مولد. پس از مشخص‌شدن گروه‌ها، مدل Mistral Large بر پایهٔ گزاره‌هایی که دیدگاه هر گروه را بهتر از همه بازتاب می‌دهند، برای آن گروه نامی انتخاب می‌کند و دیدگاه‌هایش را خلاصه می‌کند. این نام‌ها و خلاصه‌ها به فهم نتایج کمک می‌کنند، اما آن‌ها را تعیین نمی‌کنند. گزاره‌های اصلی همچنان در بخش هر گروه دیده می‌شوند و مالکان گفت‌وگو می‌توانند خلاصه‌های هوش مصنوعی را غیرفعال کنند.",
          },
          {
            question: "حالت اولویت‌بندی چگونه کار می‌کند؟",
            answer:
              "آگورا در حال حاضر از رأی‌گیری به روش «بهترین و بدترین» استفاده می‌کند. در هر نوبت، شرکت‌کنندگان چند پیشنهاد می‌بینند و مهم‌ترین و کم‌اهمیت‌ترین را انتخاب می‌کنند. [Solidago](https://solidago.tournesol.app/) این انتخاب‌ها را تجمیع می‌کند و رتبه‌بندی مشترکی به دست می‌دهد. در تلاشیم رأی‌گیری درجه‌دوم را به‌عنوان گزینه‌ای دیگر اضافه کنیم.",
          },
        ],
      },
      {
        title: "حریم خصوصی و اعتماد",
        items: [
          {
            question:
              "Agora چگونه با براهین دانش صفر از حریم خصوصی محافظت می‌کند؟",
            answer:
              "[براهین دانش صفر (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) به شرکت‌کنندگان اجازه می‌دهد واجد شرایط بودن یا یکتایی خود را بدون افشای هیچ داده شخصی ثابت کنند. مثلا می‌توانید گروه سنی خود را به Agora ثابت کنید بدون آنکه سن واقعی خود را نشان دهید. Agora در حال حاضر از [ZK Passport](https://rarimo.com/) پشتیبانی می‌کند که امکان اثبات ناشناس شهروندی، سن و جنسیت را فراهم می‌کند. اگر می‌خواهید سامانه‌های هویتی دیگر مانند اثبات ناشناس حضور در رویداد، موقعیت GPS یا حتی اتصال WiFi را کشف و پیکربندی کنید، با ما تماس بگیرید.",
          },
          {
            question: "آیا مشارکت در Agora ناشناس است؟",
            answer:
              "Agora از مشارکت حافظ حریم خصوصی پشتیبانی می‌کند، اما ناشناس‌بودن به پیکربندی و به آنچه افراد می‌نویسند بستگی دارد. [چرا ZKPها به‌تنهایی برای محافظت از حریم خصوصی کافی نیستند](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "مدیریت محتوا چگونه کار می‌کند؟",
            answer:
              "هر کسی می‌تواند محتوایی مانند اسپم، محتوای گمراه‌کننده، ضداجتماعی، جنسی، افشای اطلاعات شخصی یا غیرقانونی را گزارش کند. سازندگان گفت‌وگو و مدیران می‌توانند به گزارش‌ها رسیدگی کنند و اقدام‌های مدیریت محتوا در تاریخچه مدیریت ثبت می‌شوند.",
          },
          {
            question: "آیا Agora با GDPR سازگار است؟",
            answer:
              "Agora توسط ZKorum SAS در فرانسه توسعه یافته و بر پایه حریم خصوصی در طراحی، کمینه‌سازی داده، حقوق کاربران و تعهدات GDPR طراحی شده است.",
          },
        ],
      },
      {
        title: "زیرساخت باز",
        items: [
          {
            question: "آیا Agora متن‌باز است؟",
            answer:
              "بله. کد Agora در [GitHub](https://github.com/zkorum/agora) تحت مجوزهای متن‌باز در دسترس است. ما از ممیزی، بازخورد و مشارکت جامعه استقبال می‌کنیم. ما از این دیدگاه پشتیبانی می‌کنیم که دموکراسی به زیرساخت دیجیتالی نیاز دارد که هر کسی بتواند از آن استفاده کند، تغییرش دهد و بهترش کند. نقشه راه محصول ما نیز باز است. [در شکل‌دادن به آنچه در آینده می‌سازیم نقش داشته باشید](https://www.agoracitizen.app/conversation/nRAynpw).",
          },
          {
            question: "آیا Agora با ابزارهای دیگر کار می‌کند؟",
            answer:
              "بله. Agora از تعامل‌پذیری عملی از راه واردکردن، صادرکردن، جاسازی، APIهای در حال توسعه و کد متن‌باز پشتیبانی می‌کند. ما همچنین ابتکار [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/) را راه‌اندازی کردیم. اکنون یک گروه جامعه‌محور در W3C آن را توسعه می‌دهد تا ابزارهای هم‌اندیشی بتوانند بدون وابستگی به یک پروتکل واحد با هم کار کنند.",
          },
        ],
      },
    ],
  },
  he: {
    questionCountLabel: "שאלות",
    groups: [
      {
        title: "שימוש ב-Agora",
        items: [
          {
            question: "למי Agora מיועדת?",
            answer:
              "Agora מיועדת למנחים, מארגני אירועים, צוותי מעורבות אזרחית, מנהלי קהילות, חברות, DAO, עמותות, מוסדות ציבוריים וכל קבוצה שצריכה להבין אנשים מעבר להבדלים ביניהם.",
          },
          {
            question: "איך בוחרים בין מצב שיחה למצב תעדוף?",
            answer:
              "השתמשו במצב שיחה כאשר השאלה עדיין פתוחה ואתם רוצים לאסוף נקודות מבט, למפות אי-הסכמה ולמצוא בסיס משותף. השתמשו במצב תעדוף כאשר כבר יש לכם הצעות ואתם צריכים רשימה מדורגת של הדברים החשובים ביותר. [קראו את מדריך ההנחיה](/resources/facilitation-guide).",
          },
          {
            question: "אפשר להשתמש בשני המצבים יחד?",
            answer:
              "כן. התחילו במצב שיחה כדי לזהות הצעות שיש עליהן קונצנזוס או הצעות מגשרות, ואז העבירו אותן למצב תעדוף. הוא משתמש ב-[Solidago](https://solidago.tournesol.app/) כדי ליצור רשימת עדיפויות משותפת. [ראו כיצד צוות של 30 אנשים השתמש בתהליך כדי לכתוב אמנה לשימוש בבינה מלאכותית](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "איך קונצנזוס עובד",
        items: [
          {
            question: "איך Agora מוצאת מכנה משותף?",
            answer:
              "המשתתפים מצביעים על היגדים ובוחרים ״מסכים/ה״, ״לא מסכים/ה״ או ״לא בטוח/ה״. לאחר מכן Agora ממפה את דפוסי ההצבעה, ולא את ניסוח ההיגדים, כדי להראות אילו משתתפים מצביעים באופן דומה, היכן מתגלות מחלוקות ואילו היגדים מקבלים תמיכה בקבוצות דעה שונות. כדי ליצור את המפה, Agora משתמשת ב־[Red Dwarf](https://github.com/polis-community/red-dwarf), ספריית למידת מכונה בקוד פתוח, ולא במודל שפה גדול (LLM). הניתוח דטרמיניסטי: אותם קולות ואותן הגדרות מניבים את אותה מפה. היכולת לשחזר את התוצאות מקלה על אימותן והופכת אותן לאמינות יותר למשימה הזאת מאשר הסתמכות על מודל שפה בלבד.",
          },
          {
            question: "מה ההבדל בין קונצנזוס לרוב?",
            answer:
              "אמירת רוב נתמכת על ידי רוב המשתתפים בסך הכול. אמירת קונצנזוס נתמכת בין קבוצות דעה, ולכן היא לא פשוט מוחקת קבוצה קטנה יותר. ב-Agora, קונצנזוס לא אומר שכולם מסכימים; הוא אומר שלאמירה יש לגיטימיות בין ההבדלים המרכזיים בחדר.",
          },
          {
            question: "מהן קבוצות דעה ומהם היגדים מגשרים?",
            answer:
              "קבוצות דעה הן קבוצות של משתתפים שמצביעים באופן דומה. הן מזוהות לפי דפוסי ההצבעה, לא לפי נתונים דמוגרפיים או תוויות של בינה מלאכותית. היגדים מגשרים הם היגדים שקבוצות שונות תומכות בהם, גם כשהן חלוקות בנושאים רבים אחרים.",
          },
          getComparisonFaq("he"),
          {
            question: "האם בינה מלאכותית מחליטה את התוצאות?",
            answer:
              "לא. Agora מזהה קבוצות דעה ומוצאת מכנה משותף באמצעות ניתוח דטרמיניסטי של דפוסי ההצבעה, ולא בעזרת בינה מלאכותית יוצרת. רק לאחר זיהוי הקבוצות, המודל Mistral Large נעזר בהיגדים שמייצגים כל קבוצה בצורה הטובה ביותר כדי לתת לה שם ולסכם את עמדותיה. השמות והסיכומים עוזרים להבין את התוצאות, אך אינם קובעים אותן. ההיגדים המקוריים ממשיכים להופיע תחת כל קבוצה, ובעלי השיחה יכולים לכבות את הסיכומים שמופקים בבינה מלאכותית.",
          },
          {
            question: "איך עובד מצב תעדוף?",
            answer:
              "כיום Agora משתמשת בהצבעה בשיטת הטוב ביותר והגרוע ביותר (Best–Worst): המשתתפים רואים מקבצים קטנים של הצעות ובוחרים בכל מקבץ את ההצעה החשובה ביותר ואת ההצעה הפחות חשובה. [Solidago](https://solidago.tournesol.app/) משלבת את הבחירות האלה לדירוג משותף. אנחנו עובדים על הוספת הצבעה ריבועית כאפשרות נוספת.",
          },
        ],
      },
      {
        title: "פרטיות ואמון",
        items: [
          {
            question: "איך Agora מגנה על פרטיות באמצעות הוכחות אפס ידע?",
            answer:
              "[הוכחות אפס ידע (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) מאפשרות למשתתפים להוכיח זכאות או ייחודיות בלי לחשוף מידע אישי. למשל, להוכיח ל-Agora את קבוצת הגיל שלכם בלי לחשוף את הגיל האמיתי. כיום Agora תומכת ב-[ZK Passport](https://rarimo.com/), שמאפשר להוכיח אזרחות, גיל ומגדר באופן אנונימי. צרו איתנו קשר אם תרצו לגלות ולהגדיר מערכות זהות אחרות, כמו הוכחת השתתפות אנונימית באירוע, מיקום GPS או אפילו חיבור WiFi.",
          },
          {
            question: "האם ההשתתפות ב-Agora אנונימית?",
            answer:
              "Agora תומכת בהשתתפות השומרת על פרטיות, אך האנונימיות תלויה בהגדרה ובמה שאנשים כותבים. [מדוע ZKP לבדן אינן מספיקות להגנה על פרטיות](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "איך פועל המודרציה?",
            answer:
              "כל אחד יכול לדווח על תוכן כמו ספאם, תוכן מטעה, אנטי-חברתי, מיני, דוקסינג או בלתי חוקי. יוצרי שיחות ומודרטורים יכולים לפעול לפי דיווחים, ופעולות המודרציה נרשמות בהיסטוריית המודרציה.",
          },
          {
            question: "האם Agora עומדת ב-GDPR?",
            answer:
              "Agora מפותחת על ידי ZKorum SAS בצרפת ומתוכננת סביב פרטיות כברירת תכנון, מזעור נתונים, זכויות משתמשים וחובות GDPR.",
          },
        ],
      },
      {
        title: "תשתית פתוחה",
        items: [
          {
            question: "האם Agora היא קוד פתוח?",
            answer:
              "כן. הקוד של Agora זמין ב-[GitHub](https://github.com/zkorum/agora) תחת רישיונות קוד פתוח. אנו מעודדים ביקורת, משוב ותרומות מהקהילה. אנו מחזיקים בחזון שלפיו דמוקרטיה צריכה תשתית דיגיטלית שכל אחד יכול להשתמש בה, לשנות ולשפר. גם מפת הדרכים של המוצר שלנו פתוחה. [עזרו לעצב את מה שנבנה בהמשך](https://www.agoracitizen.app/conversation/nRAynpw).",
          },
          {
            question: "האם Agora יכולה לעבוד עם כלים אחרים?",
            answer:
              "כן. Agora תומכת באינטראופרביליות מעשית דרך יבוא, יצוא, הטמעות, API בפיתוח וקוד פתוח. השקנו גם את יוזמת [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). קבוצת קהילה של W3C מפתחת אותה כיום כדי שכלי דיון יוכלו לעבוד יחד בלי להסתמך על פרוטוקול אחד.",
          },
        ],
      },
    ],
  },
  ja: {
    questionCountLabel: "件の質問",
    groups: [
      {
        title: "Agoraの使い方",
        items: [
          {
            question: "Agoraは誰のためのものですか？",
            answer:
              "Agoraは、ファシリテーター、イベント主催者、市民参加チーム、コミュニティマネージャー、企業、DAO、NGO、公共機関、そして違いを越えて人々を理解する必要があるあらゆるグループのためのものです。",
          },
          {
            question:
              "Conversation ModeとPrioritization Modeはどう選べばよいですか？",
            answer:
              "問いがまだ開かれており、視点を集め、意見の相違を可視化し、共通点を見つけたい場合はConversation Modeを使います。すでに提案があり、何が最も重要かを順位づけしたい場合はPrioritization Modeを使います。[ファシリテーションガイドを読む](/resources/facilitation-guide)。",
          },
          {
            question: "両方のモードを一緒に使えますか？",
            answer:
              "はい。会話モードで合意を得た提案や橋渡しになる提案を見つけ、優先順位付けモードに移します。このモードは[Solidago](https://solidago.tournesol.app/)で共有の優先順位リストを作ります。[30人のチームがこのプロセスでAI憲章を作った事例をご覧ください](/resources/ai-charter-workshop)。",
          },
        ],
      },
      {
        title: "合意形成の仕組み",
        items: [
          {
            question: "Agoraはどのように共通点を見つけますか？",
            answer:
              "参加者は意見に対して「同意」「同意しない」「わからない」のいずれかで投票します。Agoraは意見の文言ではなく投票パターンを分析し、人々がどこでまとまり、どこで分かれ、どの意見が異なる意見グループをまたいで支持されているかを示します。意見マップの作成には、大規模言語モデル（LLM）ではなく、オープンソースの機械学習ライブラリ[Red Dwarf](https://github.com/polis-community/red-dwarf)を使います。分析は決定論的で、投票データと設定が同じなら、同じマップが得られます。結果を再現できるため、検証しやすく、この用途ではLLMだけに頼るよりも信頼性が高まります。",
          },
          {
            question: "コンセンサスと多数派の違いは何ですか？",
            answer:
              "多数派のステートメントは、参加者全体の多くに支持されています。コンセンサスのステートメントは、複数の意見グループをまたいで支持されているため、小さなグループを単に押しつぶすものではありません。Agoraにおけるコンセンサスは全員一致を意味しません。場にある主要な違いを越えて正当性がある、という意味です。",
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
              "いいえ。Agoraは生成AIではなく、投票パターンの決定論的な分析によって意見グループを特定し、共通点を見つけます。グループが決まった後で、Mistral Largeが各グループを最もよく代表する意見をもとに、グループ名を付け、そのグループの考え方を要約します。名前や要約は結果を理解しやすくするためのもので、結果そのものを決めるわけではありません。元の意見は各グループの下に引き続き表示され、会話の作成者はAIによる要約をオフにできます。",
          },
          {
            question: "優先順位付けモードはどのように機能しますか？",
            answer:
              "現在、Agoraではベスト・ワースト投票を採用しています。参加者は少数の提案をまとめて提示され、各組から最も重要な提案と最も重要度の低い提案を選びます。[Solidago](https://solidago.tournesol.app/)がそれらの選択を集計し、全体の順位を算出します。選択肢を増やすため、二次投票（Quadratic Voting）の追加にも取り組んでいます。",
          },
        ],
      },
      {
        title: "プライバシーと信頼",
        items: [
          {
            question:
              "Agoraはゼロ知識証明でどのようにプライバシーを守りますか？",
            answer:
              "[ゼロ知識証明（ZKP）](https://en.wikipedia.org/wiki/Zero-knowledge_proof)により、参加者は個人データを明かさずに資格や一意性を証明できます。たとえば、実年齢を明かさずに年齢層をAgoraに証明できます。現在Agoraは[ZK Passport](https://rarimo.com/)をサポートしており、国籍、年齢、ジェンダーを匿名で証明できます。イベント参加の匿名証明、GPS位置情報、WiFi接続など、他のIDシステムを見つけて設定したい場合はお問い合わせください。",
          },
          {
            question: "Agoraでの参加は匿名ですか？",
            answer:
              "Agoraはプライバシーを保護する参加をサポートしていますが、匿名性は設定と参加者が書く内容に依存します。[ZKPだけではプライバシー保護に十分でない理由](/resources/why-zk-proofs-alone-arent-enough)。",
          },
          {
            question: "モデレーションはどのように機能しますか？",
            answer:
              "誰でも、スパム、誤解を招く内容、反社会的な内容、性的な内容、個人情報の晒し、違法な内容などを報告できます。会話の作成者とモデレーターは報告に対応でき、モデレーション操作は履歴に記録されます。",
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
            answer:
              "はい。Agoraのコードはオープンソースライセンスのもとで[GitHub](https://github.com/zkorum/agora)に公開されています。私たちはコミュニティからの監査、フィードバック、貢献を歓迎しています。民主主義には、誰もが使い、変更し、改善できるデジタルインフラが必要だというビジョンを大切にしています。 製品ロードマップも公開されています。[次に何をつくるか、一緒に考えましょう](https://www.agoracitizen.app/conversation/nRAynpw)。",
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
    questionCountLabel: "个问题",
    groups: [
      {
        title: "使用 Agora",
        items: [
          {
            question: "Agora 适合谁使用？",
            answer:
              "Agora 面向引导者、活动组织者、公民参与团队、社区经理、公司、DAO、NGO、公共机构，以及任何需要理解不同人群观点的组织。",
          },
          {
            question: "如何在对话模式和优先级模式之间选择？",
            answer:
              "当问题仍然开放，你想收集不同视角、绘制分歧并找到共同点时，请使用对话模式。当你已经有若干提案，并需要按重要性排序时，请使用优先级模式。[阅读引导指南](/resources/facilitation-guide)。",
          },
          {
            question: "两个模式可以一起使用吗？",
            answer:
              "可以。先用对话模式识别共识提案或桥接提案，再将其转入优先级排序模式。该模式使用 [Solidago](https://solidago.tournesol.app/) 生成共同的优先事项列表。[看看一个30人团队如何通过这一流程共同撰写AI章程](/resources/ai-charter-workshop)。",
          },
        ],
      },
      {
        title: "共识如何运作",
        items: [
          {
            question: "Agora 如何找到共同点？",
            answer:
              "参与者对陈述投票：同意、不同意或不确定。Agora 随后分析这些投票模式，而不是陈述的文字本身，以展示人们在哪里聚集、在哪里分歧，以及哪些陈述在不同意见群体之间都获得支持。Agora 使用开源机器学习库 [Red Dwarf](https://github.com/polis-community/red-dwarf) 绘制意见图谱，而不是使用大语言模型（LLM）。分析是确定性的：相同的投票数据和设置会生成相同的图谱。结果可以复现，因此更容易验证；在这项任务中，这比单独依赖大语言模型更可靠。",
          },
          {
            question: "共识和多数有什么区别？",
            answer:
              "多数陈述是整体上得到大多数参与者支持的陈述。共识陈述则是在不同意见群体之间都得到支持的陈述，因此它不能简单地压过较小群体。在 Agora 中，共识并不意味着所有人都同意；它意味着该陈述在场内主要差异之间具有正当性。",
          },
          {
            question: "什么是意见群体和桥接陈述？",
            answer:
              "意见群体是投票方式相似的参与者聚类。它们来自投票行为，而不是人口统计数据或 AI 标签。桥接陈述是不同群体都支持的陈述，即使这些群体在许多其他问题上存在分歧。",
          },
          getComparisonFaq("zh-hans"),
          {
            question: "结果是由 AI 决定的吗？",
            answer:
              "不是。Agora 通过对投票模式的确定性分析来识别意见群体、找出共同点，而不是依赖生成式 AI。分组完成后，Agora 才使用 Mistral Large，根据最能代表各群体的陈述，为每个群体命名并概括其观点。这些名称和总结只是为了帮助理解结果，并不决定结果。原始陈述仍会显示在各群体下方，讨论创建者也可以关闭 AI 总结。",
          },
          {
            question: "优先级排序模式如何运作？",
            answer:
              "目前，Agora 使用最佳–最差投票法：参与者每次看到一小组提案，并从中选出最重要和最不重要的提案。[Solidago](https://solidago.tournesol.app/) 汇总这些选择，生成一份共同的排序。我们正在开发二次方投票，作为另一种选项。",
          },
        ],
      },
      {
        title: "隐私与信任",
        items: [
          {
            question: "Agora 如何用零知识证明保护隐私？",
            answer:
              "[零知识证明（ZKP）](https://en.wikipedia.org/wiki/Zero-knowledge_proof)让参与者无需透露任何个人数据，也能证明资格或唯一性。例如，向 Agora 证明你的年龄段，而不透露真实年龄。目前 Agora 支持 [ZK Passport](https://rarimo.com/)，可以匿名证明公民身份、年龄和性别。如果你想了解并配置其他身份系统，例如匿名活动出席证明、GPS 位置，甚至 WiFi 连接，请联系我们。",
          },
          {
            question: "在 Agora 上参与是匿名的吗？",
            answer:
              "Agora 支持保护隐私的参与方式，但匿名性取决于具体设置以及人们写下的内容。[为什么仅靠 ZKP 不足以保护隐私](/resources/why-zk-proofs-alone-arent-enough)。",
          },
          {
            question: "内容审核如何运作？",
            answer:
              "任何人都可以举报垃圾信息、误导性内容、反社会内容、性内容、人肉搜索或非法内容。讨论创建者和审核员可以处理举报，审核操作会记录在审核历史中。",
          },
          {
            question: "Agora 符合 GDPR 吗？",
            answer:
              "Agora 由法国 ZKorum SAS 开发，并围绕隐私保护设计、数据最小化、用户权利和 GDPR 义务进行设计。",
          },
        ],
      },
      {
        title: "开放基础设施",
        items: [
          {
            question: "Agora 是开源的吗？",
            answer:
              "是的。Agora 的代码以开源许可证发布在 [GitHub](https://github.com/zkorum/agora) 上。我们鼓励社区进行审计、反馈和贡献。我们坚持这样的愿景：民主需要任何人都能使用、修改和改进的数字基础设施。 我们的产品路线图同样是开放的。[参与塑造 Agora 的下一步发展](https://www.agoracitizen.app/conversation/nRAynpw)。",
          },
          {
            question: "Agora 能与其他工具配合使用吗？",
            answer:
              "可以。Agora 通过导入、导出、嵌入、正在开发的 API 和开源代码支持实用的互操作性。我们还发起了 [Decentralized Deliberation Stack（DDS）](https://www.w3.org/community/dds/) 倡议。现在，W3C 的一个社区组负责开发 DDS，让协商工具不必依赖同一种协议也能互操作。",
          },
        ],
      },
    ],
  },
  "zh-hant": {
    questionCountLabel: "個問題",
    groups: [
      {
        title: "使用 Agora",
        items: [
          {
            question: "Agora 適合誰使用？",
            answer:
              "Agora 面向引導者、活動組織者、公民參與團隊、社群經理、公司、DAO、NGO、公共機構，以及任何需要理解不同人群觀點的組織。",
          },
          {
            question: "如何在對話模式和優先級模式之間選擇？",
            answer:
              "當問題仍然開放，你想收集不同視角、繪製分歧並找到共同點時，請使用對話模式。當你已經有若干提案，並需要按重要性排序時，請使用優先級模式。[閱讀引導指南](/resources/facilitation-guide)。",
          },
          {
            question: "兩個模式可以一起使用嗎？",
            answer:
              "可以。先用對話模式識別共識提案或橋接提案，再將其轉入優先順序排序模式。該模式使用 [Solidago](https://solidago.tournesol.app/) 產生共同的優先事項清單。[看看一個30人團隊如何透過這一流程共同撰寫AI章程](/resources/ai-charter-workshop)。",
          },
        ],
      },
      {
        title: "共識如何運作",
        items: [
          {
            question: "Agora 如何找到共同點？",
            answer:
              "參與者對陳述投票：同意、不同意或不確定。Agora 隨後分析這些投票模式，而不是陳述的文字本身，以顯示人們如何分組、在哪些地方有分歧，以及哪些陳述獲得不同意見群組的支持。Agora 使用開放原始碼的機器學習函式庫 [Red Dwarf](https://github.com/polis-community/red-dwarf) 繪製意見地圖，而不是使用大型語言模型（LLM）。分析是確定性的：相同的投票資料和設定會產生相同的地圖。結果可以重現，因此更容易驗證；在這項任務中，這比單靠大型語言模型更可靠。",
          },
          {
            question: "共識和多數有什麼區別？",
            answer:
              "多數陳述是整體上得到大多數參與者支持的陳述。共識陳述則是在不同意見群體之間都得到支持的陳述，因此它不能簡單地壓過較小群體。在 Agora 中，共識並不意味著所有人都同意；它意味著該陳述在場內主要差異之間具有正當性。",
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
              "不是。Agora 透過對投票模式的確定性分析辨識意見群組、找出共同點，而不是依靠生成式 AI。分組完成後，Agora 才使用 Mistral Large，根據最能代表各群組的陳述，為每個群組命名並整理出觀點摘要。這些名稱與摘要能幫助理解結果，並不決定結果。原始陳述仍會顯示在各群組下方，對話建立者也可以關閉 AI 摘要。",
          },
          {
            question: "優先排序模式如何運作？",
            answer:
              "目前，Agora 使用最佳–最差投票法：參與者每次會看到幾項提案，並從中選出最重要和最不重要的提案。[Solidago](https://solidago.tournesol.app/) 彙整這些選擇，產生共同的排序。我們正在開發二次方投票，作為另一種選項。",
          },
        ],
      },
      {
        title: "隱私與信任",
        items: [
          {
            question: "Agora 如何用零知識證明保護隱私？",
            answer:
              "[零知識證明（ZKP）](https://en.wikipedia.org/wiki/Zero-knowledge_proof)讓參與者無需透露任何個人資料，也能證明資格或唯一性。例如，向 Agora 證明你的年齡層，而不透露真實年齡。目前 Agora 支援 [ZK Passport](https://rarimo.com/)，可以匿名證明公民身份、年齡和性別。如果你想了解並配置其他身份系統，例如匿名活動出席證明、GPS 位置，甚至 WiFi 連線，請聯絡我們。",
          },
          {
            question: "在 Agora 上參與是匿名的嗎？",
            answer:
              "Agora 支援保護隱私的參與方式，但匿名性取決於具體設定以及人們寫下的內容。[為什麼僅靠 ZKP 不足以保護隱私](/resources/why-zk-proofs-alone-arent-enough)。",
          },
          {
            question: "內容審核如何運作？",
            answer:
              "任何人都可以舉報垃圾訊息、誤導性內容、反社會內容、性內容、人肉搜尋或非法內容。討論建立者和審核員可以處理舉報，審核操作會記錄在審核歷史中。",
          },
          {
            question: "Agora 符合 GDPR 嗎？",
            answer:
              "Agora 由法國 ZKorum SAS 開發，並圍繞隱私保護設計、資料最小化、使用者權利和 GDPR 義務進行設計。",
          },
        ],
      },
      {
        title: "開放基礎設施",
        items: [
          {
            question: "Agora 是開源的嗎？",
            answer:
              "是的。Agora 的程式碼以開源授權發布在 [GitHub](https://github.com/zkorum/agora) 上。我們鼓勵社群進行審計、回饋和貢獻。我們堅持這樣的願景：民主需要任何人都能使用、修改和改進的數位基礎設施。 我們的產品路線圖同樣是開放的。[參與塑造 Agora 的下一步發展](https://www.agoracitizen.app/conversation/nRAynpw)。",
          },
          {
            question: "Agora 能與其他工具配合使用嗎？",
            answer:
              "可以。Agora 透過匯入、匯出、嵌入、正在開發的 API 和開源程式碼支援實用的互操作性。我們也發起了 [Decentralized Deliberation Stack（DDS）](https://www.w3.org/community/dds/) 倡議。現在由 W3C 的一個社群小組開發 DDS，讓審議工具不必依賴同一種通訊協定也能相互運作。",
          },
        ],
      },
    ],
  },
  ky: {
    questionCountLabel: "суроо",
    groups: [
      {
        title: "Agora колдонуу",
        items: [
          {
            question: "Agora кимдер үчүн?",
            answer:
              "Agora фасилитаторлор, иш-чара уюштуруучулары, жарандык катышуу командалары, коомчулук менеджерлери, компаниялар, DAOлор, бейөкмөт уюмдар, мамлекеттик мекемелер жана айырмачылыктары бар адамдарды түшүнүшү керек болгон бардык топтор үчүн.",
          },
          {
            question:
              "Талкуу режими менен Артыкчылык берүү режиминин ортосунда кантип тандайм?",
            answer:
              "Суроо дагы эле ачык болуп, ар түрдүү көз караштарды чогултуп, пикир келишпестиктерди картага түшүрүп жана жалпы негиз табууну кааласаңыз, Талкуу режимин колдонуңуз. Эгер сунуштар даяр болуп, эң маанилүү нерселердин рейтингин түзүү керек болсо, Артыкчылык берүү режимин колдонуңуз. [Фасилитация боюнча колдонмону окуңуз](/resources/facilitation-guide).",
          },
          {
            question: "Эки режимди чогуу колдонсо болобу?",
            answer:
              "Ооба. Талкуу режиминде консенсус же көпүрө сунуштарды аныктап, аларды Артыкчылык берүү режимине өткөрүңүз. Ал [Solidago](https://solidago.tournesol.app/) аркылуу жалпы артыкчылыктардын тизмесин түзөт. [30 адамдан турган команда бул жараян менен AI хартиясын кантип жазганын көрүңүз](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Консенсус кантип иштейт",
        items: [
          {
            question: "Agora орток пикирлерди кантип табат?",
            answer:
              "Катышуучулар пикирлерге «Макулмун», «Макул эмесмин» же «Так билбейм» деп добуш беришет. Андан соң Agora пикирлердин текстин эмес, ошол добуштардагы үлгүлөрдү картага түшүрөт: адамдар кайсы жерде топтолот, кайсы жерде айырмаланат жана кайсы пикирлер ар башка пикир топторунда колдоо табат. Картаны түзүү үчүн Agora чоң тил моделин (LLM) эмес, машина үйрөнүүсүнө арналган ачык булактуу [Red Dwarf](https://github.com/polis-community/red-dwarf) китепканасын колдонот. Талдоо детерминисттик: добуштар жана жөндөөлөр бирдей болсо, карта да бирдей чыгат. Натыйжаны кайра чыгарууга мүмкүн болгондуктан, аны текшерүү оңой жана бул иште чоң тил моделине гана таянганга караганда ишенимдүүрөөк.",
          },
          {
            question: "Консенсус менен көпчүлүктүн айырмасы эмнеде?",
            answer:
              "Көпчүлүк пикирин катышуучулардын көбү жалпы деңгээлде колдойт. Консенсус пикири болсо пикир топторунун ортосунда колдоо табат, ошондуктан ал кичине топту жөн эле басып өтпөйт. Agoraда консенсус баары макул дегенди билдирбейт; ал бөлмөдөгү негизги айырмачылыктар боюнча пикирдин легитимдүүлүгү бар дегенди билдирет.",
          },
          {
            question:
              "Пикир топтору жана топторду бириктирген пикирлер деген эмне?",
            answer:
              "Пикир топтору окшош добуш берген катышуучулардын топтору. Алар демография же ЖИ белгилери боюнча эмес, добуш берүү үлгүлөрү боюнча аныкталат. Топторду бириктирген пикирлер — башка көп маселеде макулдашпаган топтордон да колдоо тапкан пикирлер.",
          },
          getComparisonFaq("ky"),
          {
            question: "Натыйжаларды AI чечеби?",
            answer:
              "Жок. Agora пикир топторун аныктап, орток пикирлерди табуу үчүн генеративдик ЖИни эмес, добуш берүү үлгүлөрүнүн детерминисттик талдоосун колдонот. Топтор аныкталгандан кийин гана Mistral Large ар бир топтун көз карашын эң жакшы чагылдырган пикирлерге таянып, топко ат коюп, анын көз карашын кыскача баяндайт. Аталыштар менен кыскача баяндар натыйжаларды түшүнүүгө жардам берет, бирок аларды аныктабайт. Баштапкы пикирлер ар бир топтун астында көрүнүп турат, ал эми талкуу ээлери ЖИ түзгөн кыскача баяндарды өчүрө алышат.",
          },
          {
            question: "Артыкчылык берүү режими кантип иштейт?",
            answer:
              "Азыр Agora эң жакшы жана эң начар вариантты тандоо ыкмасын колдонот: катышуучулар сунуштардын чакан топтомдорун көрүп, ар бир топтомдон эң маанилүү жана эң аз маанилүү сунушту тандашат. [Solidago](https://solidago.tournesol.app/) бул тандоолорду бириктирип, жалпы рейтингди түзөт. Квадраттык добуш берүүнү дагы бир вариант катары кошуунун үстүндө иштеп жатабыз.",
          },
        ],
      },
      {
        title: "Купуялык жана ишеним",
        items: [
          {
            question:
              "Agora нөлдүк билим далилдери менен купуялыкты кантип коргойт?",
            answer:
              "[Нөлдүк билим далилдери (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) катышуучуларга жеке маалыматтарды ачпастан жарактуулугун же уникалдуулугун далилдөөгө мүмкүндүк берет. Мисалы, Agoraга өз жаш курак тобуңузду так жашыңызды көрсөтпөстөн далилдей аласыз. Учурда Agora [ZK Passport](https://rarimo.com/) колдойт, ал жарандыкты, жашты жана жынысты анонимдүү далилдөөгө мүмкүндүк берет. Иш-чарага катышууну анонимдүү далилдөө, GPS жайгашуу же WiFi туташуусу сыяктуу башка идентификация системаларын билгиңиз жана конфигурациялагыңыз келсе, биз менен байланышыңыз.",
          },
          {
            question: "Agoraдагы катышуу анонимдүүбү?",
            answer:
              "Agora купуялыкты сактаган катышууну колдойт, бирок анонимдүүлүк орнотуудан жана адамдар эмне жазганынан көз каранды. [Эмне үчүн ZKPлер гана купуялыкты коргоого жетишсиз](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "Модерация кантип иштейт?",
            answer:
              "Ар ким спам, адаштыруучу, коомго каршы, сексуалдык, doxxing же мыйзамсыз мазмун тууралуу билдире алат. Сүйлөшүү түзүүчүлөрү жана модераторлор билдирүүлөр боюнча аракет кыла алышат, ал эми модерация аракеттери модерация тарыхында жазылат.",
          },
          {
            question: "Agora GDPR талаптарына ылайыкпы?",
            answer:
              "Agora Франциядагы ZKorum SAS тарабынан иштелип чыгат жана дизайндагы купуялык, маалыматты минималдаштыруу, колдонуучу укуктары жана GDPR милдеттенмелери айланасында түзүлгөн.",
          },
        ],
      },
      {
        title: "Ачык инфраструктура",
        items: [
          {
            question: "Agora ачык булактуубу?",
            answer:
              "Ооба. Agoraнын коду [GitHub](https://github.com/zkorum/agora) сайтында ачык булак лицензиялары менен жеткиликтүү. Биз коомчулуктан аудитти, пикирди жана салымдарды кубаттайбыз. Демократияга ар ким колдонуп, өзгөртүп жана жакшырта ала турган санариптик инфраструктура керек деген көз карашты колдойбуз. Биздин өнүмдүн жол картасы да ачык. [Кийинки кадамдарыбызды аныктоого салым кошуңуз](https://www.agoracitizen.app/conversation/nRAynpw).",
          },
          {
            question: "Agora башка куралдар менен иштей алабы?",
            answer:
              "Ооба. Agora импорт, экспорт, embed, иштелип жаткан APIлер жана ачык булактуу код аркылуу практикалык өз ара иштешүүнү колдойт. Биз [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/) демилгесин да баштадык. Талкуу куралдары бир эле протоколго көз каранды болбой, бирге иштей алышы үчүн DDSти азыр W3Cнин коомчулук тобу иштеп чыгууда.",
          },
        ],
      },
    ],
  },
  ru: {
    questionCountLabel: "вопросов",
    groups: [
      {
        title: "Использование Agora",
        items: [
          {
            question: "Для кого предназначена Agora?",
            answer:
              "Agora предназначена для фасилитаторов, организаторов мероприятий, команд гражданского участия, менеджеров сообществ, компаний, DAO, НКО, государственных учреждений и любых групп, которым нужно понимать людей с разными взглядами.",
          },
          {
            question:
              "Как выбрать между режимом обсуждения и режимом приоритизации?",
            answer:
              "Используйте режим обсуждения, когда вопрос все еще открыт и вы хотите собрать точки зрения, нанести разногласия на карту и найти общую основу. Используйте режим приоритизации, когда у вас уже есть предложения и нужен ранжированный список того, что важнее всего. [Прочитайте руководство по фасилитации](/resources/facilitation-guide).",
          },
          {
            question: "Можно ли использовать оба режима вместе?",
            answer:
              "Да. Начните с режима обсуждения, найдите консенсусные или мостовые предложения и перенесите их в режим приоритизации. Он использует [Solidago](https://solidago.tournesol.app/) для формирования общих приоритетов. [Посмотрите, как команда из 30 человек использовала этот процесс для совместного создания хартии ИИ](/resources/ai-charter-workshop).",
          },
        ],
      },
      {
        title: "Как работает консенсус",
        items: [
          {
            question: "Как Agora находит точки соприкосновения?",
            answer:
              "Участники оценивают высказывания, выбирая «Согласен», «Не согласен» или «Не уверен». Затем Agora анализирует паттерны этих голосов, а не формулировки высказываний, чтобы показать, где люди группируются, где расходятся и какие высказывания получают поддержку в разных группах мнений. Для создания карты Agora использует [Red Dwarf](https://github.com/polis-community/red-dwarf) — библиотеку машинного обучения с открытым исходным кодом, а не большую языковую модель (LLM). Анализ детерминирован: одни и те же голоса и настройки дают одну и ту же карту. Такая воспроизводимость упрощает проверку результатов и делает их надёжнее для этой задачи, чем при использовании одной лишь языковой модели.",
          },
          {
            question: "В чем разница между консенсусом и большинством?",
            answer:
              "Высказывание большинства поддерживает большинство участников в целом. Консенсусное высказывание поддерживается в разных группах мнений, поэтому оно не просто подавляет меньшую группу. В Agora консенсус не означает, что все согласны; он означает, что высказывание сохраняет легитимность среди основных различий во мнениях участников.",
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
              "Нет. Agora определяет группы мнений и находит точки соприкосновения с помощью детерминированного анализа того, как голосуют участники, а не с помощью генеративного ИИ. Только после этого Mistral Large даёт каждой группе название и кратко описывает её взгляды, опираясь на высказывания, которые лучше всего её характеризуют. Названия и описания помогают понять результаты, но не определяют их. Исходные высказывания остаются видны под каждой группой, а владельцы обсуждения могут отключить сводки ИИ.",
          },
          {
            question: "Как работает режим приоритизации?",
            answer:
              "Сейчас Agora использует голосование по методу «лучший — худший»: участники видят небольшие наборы предложений и выбирают самое важное и наименее важное в каждом наборе. [Solidago](https://solidago.tournesol.app/) объединяет этот выбор в общий рейтинг. Мы работаем над добавлением квадратичного голосования как ещё одного варианта.",
          },
        ],
      },
      {
        title: "Конфиденциальность и доверие",
        items: [
          {
            question:
              "Как Agora защищает конфиденциальность с помощью доказательств с нулевым разглашением?",
            answer:
              "[Доказательства с нулевым разглашением (ZKP)](https://en.wikipedia.org/wiki/Zero-knowledge_proof) позволяют участникам доказывать право на участие или уникальность, не раскрывая персональные данные. Например, можно доказать Agora свою возрастную группу, не раскрывая фактический возраст. Сейчас Agora поддерживает [ZK Passport](https://rarimo.com/), который позволяет анонимно доказывать гражданство, возраст и гендер. Свяжитесь с нами, если хотите изучить и настроить другие системы идентичности, например анонимное доказательство посещения мероприятия, GPS-локацию или даже WiFi-подключение.",
          },
          {
            question: "Участие в Agora анонимно?",
            answer:
              "Agora поддерживает участие с сохранением конфиденциальности, но анонимность зависит от настроек и от того, что люди пишут. [Почему одних ZKP недостаточно для защиты конфиденциальности](/resources/why-zk-proofs-alone-arent-enough).",
          },
          {
            question: "Как работает модерация?",
            answer:
              "Любой может пожаловаться на спам, вводящий в заблуждение, антисоциальный, сексуальный, doxxing или незаконный контент. Создатели обсуждений и модераторы могут реагировать на жалобы, а действия модерации записываются в историю модерации.",
          },
          {
            question: "Соответствует ли Agora GDPR?",
            answer:
              "Agora разрабатывается ZKorum SAS во Франции и спроектирована вокруг privacy by design, минимизации данных, прав пользователей и обязательств GDPR.",
          },
        ],
      },
      {
        title: "Открытая инфраструктура",
        items: [
          {
            question: "Agora имеет открытый исходный код?",
            answer:
              "Да. Код Agora доступен на [GitHub](https://github.com/zkorum/agora) под лицензиями открытого исходного кода. Мы поощряем аудит, обратную связь и вклад сообщества. Мы придерживаемся идеи, что демократии нужна цифровая инфраструктура, которую любой может использовать, изменять и улучшать. Наша дорожная карта продукта тоже открыта. [Помогите определить, что мы создадим дальше](https://www.agoracitizen.app/conversation/nRAynpw).",
          },
          {
            question: "Может ли Agora работать с другими инструментами?",
            answer:
              "Да. Agora поддерживает практическую совместимость через импорт, экспорт, встраивание, API в разработке и открытый исходный код. Мы также запустили инициативу [Decentralized Deliberation Stack (DDS)](https://www.w3.org/community/dds/). Теперь DDS развивает группа сообщества W3C, чтобы инструменты для обсуждений могли работать вместе без привязки к одному протоколу.",
          },
        ],
      },
    ],
  },
};

export function getFaqContent(locale: string): FaqContent {
  return faqContentByLocale[toLocale(locale) ?? "en"];
}
