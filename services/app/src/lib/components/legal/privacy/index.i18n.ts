import type { Locale } from "#lib/paraglide/runtime.js";

import type { PrivacyTopic } from "./topics.js";

export type PrivacyPolicyTag =
  | "section"
  | "p"
  | "h2"
  | "h3"
  | "h4"
  | "ul"
  | "ol"
  | "li"
  | "strong"
  | "a"
  | "table"
  | "thead"
  | "tbody"
  | "tr"
  | "th"
  | "td";

export interface PrivacyPolicyElement {
  tag: Exclude<PrivacyPolicyTag, "a">;
  id?: PrivacyTopic;
  children: readonly PrivacyPolicyNode[];
}

export interface PrivacyPolicyLink {
  tag: "a";
  children: readonly PrivacyPolicyNode[];
  href: string;
  external?: boolean;
}

export type PrivacyPolicyNode =
  string | PrivacyPolicyElement | PrivacyPolicyLink;

export interface PrivacyPolicyContent {
  title: string;
  automatedTranslationNotice: {
    title: string;
    statement: string;
    viewEnglish: string;
    viewTranslation: string;
  };
  nodes: readonly PrivacyPolicyNode[];
}

export const privacyPolicyContent = {
  en: {
    title: "Privacy Policy",
    automatedTranslationNotice: {
      title: "Automated translation",
      statement:
        "This privacy policy has been translated automatically. The English version is the only authoritative version and exclusively prevails in the event of any discrepancy.",
      viewEnglish: "View authoritative English version",
      viewTranslation: "View translation",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network is developed by ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          ' ZKorum SAS ("Agora", "we" or "us") is responsible for the personal data described in this notice. ',
        ],
      },
      {
        tag: "p",
        children: [
          " Contact: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". California residents: see section 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["Content visibility and participation records"],
          },
          {
            tag: "p",
            children: [
              " Published content and results are generally public, subject to access restrictions. Unlisted conversations may remain accessible by link; exclusion from search does not make them confidential. ",
            ],
          },
          {
            tag: "p",
            children: [" You can browse without an account. To participate: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Guests:"],
                  },
                  " Where permitted, participate through a device-based account. Losing its stored keys can prevent access. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Registered accounts:"],
                  },
                  " Available verification methods include: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          { tag: "strong", children: ["Email address:"] },
                          " A one-time code proves address ownership, not identity or uniqueness. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Phone number:"],
                          },
                          " Verified through a one-time code sent via SMS ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": Passport-based Zero-Knowledge Proof (ZKP) verification ",
                        ],
                      },
                    ],
                  },
                  " Conversations may require a particular method. Passport verification discloses eligibility information, not your passport image, number, name or photograph. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["Account upgrades:"],
              },
              " Eligible guest activity can replace fully withdrawn choices. Your current choices and whole responses take priority, even if incomplete. Saved history stays separate. We permanently close the guest account and delete remaining private guest data from live systems within 15 days of merging, subject to retention exceptions below. Registered accounts cannot merge. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Your chosen or generated username may appear with published content; it need not be your real name. ",
            ],
          },
          {
            tag: "h3",
            children: ["Who can see your information?"],
          },
          {
            tag: "p",
            children: [" Access depends on the activity and permissions: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Published content, results, usernames and project/organization contacts may be public, copied or indexed.",
                ],
              },
              {
                tag: "li",
                children: [
                  "Authentication details, private keys and account settings are not published.",
                ],
              },
              {
                tag: "li",
                children: [
                  " Participation is account-linked until detached. Participants can retrieve their own QV allocations; retaining QV inputs does not publish individual ballots or enable individual-ballot exports. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Authorized Agora staff review reports, reporter accounts, relevant content, translations, images, links and moderation decisions. Only reports about published statements or responses (including organizers’ contributions) share reasons and explanations with facilitators, never reporter account details or Agora’s review status. Avoid identifying yourself. Without sign-in, email legal@zkorum.com. For new reports, we normally keep evidence and explanations 180 days after review closes; limited audit records remain 12 months after closure or until restrictions expire, whichever is later. Documented legal or investigation holds may extend retention. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: ["What can someone download about my participation?"],
          },
          {
            tag: "p",
            children: [
              "You can request one Excel workbook (XLSX) or a ZIP file of Parquet tables for analysis. The same privacy rules apply to both formats. What you can download depends on your permissions.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Anyone with access to the conversation. "],
                  },
                  "Where exports are enabled, registered users and device-based guests can download the visible statements and when they were posted, even if they did not participate. The file includes vote totals, opinion-group results and survey totals when available in the report. Public survey results may hide small counts. The public file does not list participants’ usernames, individual votes, individual survey answers or who belongs to each group.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Organizers with owner-level permission. "],
                  },
                  "If a Mapping report counts your vote, organizers can link your username to statements, opinion groups and survey answers, including optional text. Your project answers are reused across activities in that project and can appear in individual exports once we record that you completed the project survey. Answers to an activity survey can appear even if you haven’t finished it. Public survey breakdowns never show your text. ",
                  "Organizers see choices, skips, recorded completion even after answers are cleared, and small counts. Continuing past a blank optional question records a skip. Going back or closing leaves the current question unchanged. Organizers can request counted votes with the statement, choice (agree, disagree or unsure) and available timestamp.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "One participant number links your records within an activity export. Even without a list of usernames, someone could identify you by finding the same statement and posting time under your username on Agora. We do not export login or verification details, but what you write may identify you.",
            ],
          },
          {
            tag: "p",
            children: [
              "Exports that read your answers after you withdraw them or delete your account exclude those answers. An export that already captured your answers may still include them, even if it finishes later. Clearing an optional answer can leave a skip. Earlier totals and existing files can remain (section 4.4). Anyone with a valid download link can use it. Recipients can keep or share copies we cannot recall (section 3.6). Before any new disclosure, we explain what we will share and with whom, and obtain consent where required by law.",
            ],
          },
          {
            tag: "h3",
            children: ["Planned AT Protocol migration"],
          },
          {
            tag: "p",
            children: [
              " A possible AT Protocol migration could share public content, individual votes and identifiers with independent services outside Agora's control, including outside the EEA. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Restricted-conversation arrangements remain undecided. Access controls are not end-to-end encryption and cannot prevent authorized readers from copying data. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Before migration, we will explain the changes and choices, update this notice and obtain required consent. This does not authorize publishing existing restricted participation. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["Third-party services"],
          },
          {
            tag: "p",
            children: [
              " Providers process necessary data, including network addresses: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (global) for zero-knowledge identity proofs. May process IP addresses for security and service operations. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " receives your full number for SMS verification and abuse prevention. Agora stores a protected hash and partial number/country information. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " processes network/browser signals for abuse detection and service improvement. Enabled proxy/security services also handle traffic and content. See the ",
                  {
                    tag: "a",
                    children: ["Turnstile Privacy Addendum"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " provides hosting, storage, email (addresses and messages) and diagnostics, generally in Ireland. Both Bedrock models run in the US. Amazon Ergo drafts and checks statements using selected Gathering responses, including facilitator-only responses. Mistral Large suggests initial statements on request. Organizers can disable Mistral Large’s opinion group names and summaries. Full Bedrock input/output logging is disabled. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " handles optional translation and fallback language detection in the United States. Mistral Large translates group descriptions first, with Google as backup. Automatic detection cannot be disabled. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " provides cookieless analytics from page and technical information, not credentials or drafts. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " receives diagnostics and masked, error-triggered interaction replays through our EU configuration, including browser, page, route, interaction and network information. Masking does not guarantee anonymity. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Self-hosted Reacher checks your full email address and may contact mail servers or validators. AI/translation requests omit separate account and contact identifiers but do not remove identifying information within text. ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookies and analytics"],
          },
          {
            tag: "p",
            children: [
              " We do not use advertising or cross-site tracking cookies or sell data for advertising. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Browser storage holds keys, session information, preferences and drafts until cleared. Local saving does not itself upload drafts; submission, import or requested AI processing sends relevant input. Server deletion cannot erase every device-local copy. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. When does this privacy policy apply?"],
          },
          {
            tag: "p",
            children: [
              " This notice applies when you use our website or apps, or contact us. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. Which personal data do we process and why?"],
          },
          {
            tag: "p",
            children: [
              " We receive data from you, your device and organizers/imports. The table lists purposes and legal bases; section 6 explains your rights. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["What personal data?"],
                      },
                      {
                        tag: "th",
                        children: ["Why?"],
                      },
                      {
                        tag: "th",
                        children: ["Legal basis?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Device identifiers and sessions"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Public-key identifiers, browser/device information and session status for authentication and abuse prevention. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Legitimate interest"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Retired event-ticket records"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Historical verification identifiers, dates and metadata; no longer used for access or eligibility. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Legitimate interest"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Authentication Data - Phone Number"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Number verification, protected hash, partial number/country information and anti-abuse records for authentication. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Legitimate interest"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Authentication Data - Passport Zero-Knowledge Proof (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Passport-derived uniqueness identifier, citizenship, sex and age-threshold proof for eligibility and ownership checks, without a full birth date. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Legitimate interest"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Account Information"],
                          },
                          " (Username, languages, preferences, status and permissions) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " To manage your account, preferences, permissions and notifications. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Your consent"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Actions you take"],
                          },
                          " (Conversations, statements, agree/disagree/pass votes, survey choices, best/worst and pairwise comparisons, and credit allocations for quadratic voting) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Content, choices and timestamps for participation and results. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Your consent"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP address"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " To protect the service and prevent attacks. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Legitimate interest"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Pseudonymous Technical Data"],
                          },
                          " (Identifiers, errors, counts, timings and technical context) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " For reliability and security. Infrastructure/provider logs may also contain network, request or database context. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Legitimate interest"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Communication"],
                          },
                          " (Contact details, messages, reports and dates) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " To communicate with you and handle requests or reports. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Legitimate interest in communicating with you. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Above-mentioned personal data."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " To meet legal obligations and lawful authority requests. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Our legal obligation."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Above-mentioned personal data."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " To prevent fraud, unwanted messages and unauthorized activity. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Our legal obligation."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Above-mentioned personal data."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["To defend ourselves in legal proceedings."],
                      },
                      {
                        tag: "td",
                        children: [
                          " Legitimate interest in defending legal claims. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Above-mentioned personal data."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " For a merger, acquisition or demerger, including with parties outside the EU. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Legitimate interest in business transactions. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Account Upgrade/Merge Data"],
                          },
                          " (User content, devices and preferences) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " To transfer guest activity to a registered account. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Your consent and our legitimate interest."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          { tag: "strong", children: ["Email authentication"] },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Address, account/device association, verification codes/status and anti-abuse records for authentication.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Legitimate interest in account authentication and abuse prevention.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Derived analysis and ranking information",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Opinion groups, preferences and results, using individual numerical inputs: Polis vote matrices, BWS/pairwise choices and QV credit allocations.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Consent to participation and analysis, with an additional condition for sensitive data where required. Continued retention after withdrawal requires an independent legal ground.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Projects, organizations, documents and imports",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Permissions, contacts, files and content for administration. Imports may include statements, votes, participant identifiers and timestamps about non-users.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Requested services and legitimate interests in authorized projects/imports, respecting affected people's rights and additional required legal conditions.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Automatic language detection, optional AI assistance and dynamic translation",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Text, unpublished drafts, statements/summaries and processing metadata for language detection, requested translation and AI suggestions/descriptions.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "The underlying content's legal basis; specific consent where required for optional processing.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Conversation Email Updates, where enabled",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Addresses, preferences, language, delivery history, action links and opt-outs/complaints for chosen updates and delivery management.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Consent where required; requested preference actions; legitimate interests in reliable, abuse-free delivery.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Deletion and restricted case records"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Requests, ownership checks, deadlines and limited case/cleanup evidence for erasure and preventing restoration of erased data.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Your request, legal obligations and justified security or legal-claim interests.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Content and voting patterns can reveal political opinions or other sensitive information, requiring an applicable legal condition, including explicit consent where required. Avoid unnecessary personal information about yourself or others.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. With whom do we share your personal data?"],
          },
          {
            tag: "p",
            children: [
              " 3.1. Depending on the feature and permissions, recipients include: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["You, for account access and rights requests;"],
              },
              {
                tag: "li",
                children: [
                  "Visitors, for public information and permitted exports described above;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Authorized organizers/staff, for administration, restricted responses, exports and moderation. Organizers are responsible for their subsequent use and collection;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Our personnel and providers, with appropriate access restrictions and processor arrangements; and",
                ],
              },
              {
                tag: "li",
                children: [
                  " Authorities where disclosure is legally required. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. Processing outside the EEA includes U.S. AI/translation and global verification/security services. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. Where required, transfers rely on applicable adequacy decisions or approved frameworks, or standard contractual clauses with relevant security measures. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. Contact legal@zkorum.com for recipient/location details and information about applicable transfer safeguards, including contractual safeguards. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. We may retain or share anonymous aggregates. Removing account links does not by itself guarantee anonymity: identifiable text, patterns and small-group results remain personal data. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. We issue required erasure/correction/restriction instructions and recipient notifications, but cannot remotely erase independent downloads, publications or search-engine copies. Providers may retain records for their own lawful purposes. Replying to an organizer shares your email address and message.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. How long do we keep your personal data?"],
          },
          {
            tag: "p",
            children: [
              " 4.1. We retain account data for section 2’s purposes. Withdrawing consent stops processing unless another legal basis applies. For deletion, see section 6.7. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. Acceptance immediately ends access and makes participation ineligible for new live calculations. Personal statements are hidden from live views. Retained checkpoints and snapshots may keep permitted statement text and translations without your username or profile link. Numerical inputs and saved results remain unchanged. Open results refresh asynchronously. We permanently delete your account and private account data from live systems within 15 days of acceptance. Deletion can start immediately and cannot be undone. ",
            ],
          },
          {
            tag: "p",
            children: [
              "We keep saved results' numerical inputs indefinitely for voting analysis and recalculation, removing account links during permanent cleanup.",
            ],
          },
          {
            tag: "p",
            children: ["Cleanup delays do not extend legal deadlines."],
          },
          {
            tag: "p",
            children: [
              " 4.3. Retained inputs are those used in saved results, not every ballot or calculation. Ordinary deletion does not recalculate saved numbers; separate corrections or re-analysis may change them. Historical AI descriptions are not automatically rewritten; identifying excerpts remain subject to erasure rights. Applicable erasure removes or redacts affected output/translations without generating a replacement. Reopening excludes deleted or permanently detached participation. Conversation/project deletion removes its exclusively owned results and inputs. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Closed results always use inputs retained at closing. Moderation can trigger recalculation at the same checkpoint link. Reopening fixes that link’s result. To recalculate survey totals for opinion groups, Best–Worst comparisons and pairwise comparisons, we may retain validated project and activity survey choices by checkpoint-local participant number, without free text or publication of individual choices. For quadratic voting, we keep only choices used by configured rankings, linked by ballot number within that closing calculation. Withdrawal excludes responses from future live calculations without erasing retained choices. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. Files remain while their project or another valid shared use needs them. Existing exports may contain later-deleted content; downloads expire at most 30 days after generation, without extension. Ordinary deletion does not rewrite them; new exports use current deletion state. Expired files undergo prompt cleanup. Specific erasure requests follow section 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. Verification codes and action tokens expire and are cleaned up. Necessary anti-abuse and credential-retirement records remain for their protective purpose.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. Email preferences, opt-outs and delivery records remain to honor choices and resolve failures. Account deletion invalidates your links and removes unnecessary recipient details. Raw delivery-event data are cleared after processing or failure resolution.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. Our CloudWatch application/database logs have rolling 180-day retention; provider retention varies. Account deletion does not erase every log. Restricted support, moderation, security or legal evidence may remain longer for its specific purpose, not as a whole-account archive.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. Erased data may remain in restricted backups for at most 30 days after live-system removal, unavailable for ordinary use. Copies/restores do not restart that period; deletion instructions are reapplied before restored data is exposed.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. Guest History stays in this tab. Signing in does not add guest visits to your account. For cross-device History while signed in, we store each project or activity identifier and your last visit time. Each entry expires 30 days after your last visit to that destination. We use your existing contributions and survey answers to show where you participated. Expiry removes the visit, not your contributions or answers. To protect the privacy of unlisted activities, we may use your recent visits and participation records to avoid sharing activity links with people who have not previously accessed them.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. How do we keep your personal data secure?"],
          },
          {
            tag: "p",
            children: [
              " We use proportionate access controls, encryption, restricted backups, data minimization and security monitoring. Authentication uses verification codes and cryptographic keys, not stored account passwords. No service can guarantee absolute security. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. Your rights regarding your personal data"],
          },
          {
            tag: "p",
            children: [
              " 6.1. Use account controls or contact legal@zkorum.com, including for imported data about non-users. We verify identity or ownership proportionately, not necessarily with identity documents. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. Depending on the processing and legal basis, you have the: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["right to access your data"],
              },
              {
                tag: "li",
                children: ["right to amend your data"],
              },
              {
                tag: "li",
                children: [
                  "right to object to the processing of your personal data",
                ],
              },
              {
                tag: "li",
                children: ["right to restrict data processing"],
              },
              {
                tag: "li",
                children: ["right to have your data erased"],
              },
              {
                tag: "li",
                children: ["right to withdraw your previously given consent"],
              },
              {
                tag: "li",
                children: ["right to transfer your data"],
              },
              {
                tag: "li",
                children: [
                  " right to lodge complaints with the competent data protection authority. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. We explain any legally permitted or required limitation on these rights. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. Rights requests are free. We respond without undue delay, normally within one month. Complexity or numerous requests may require up to two further months; we explain any extension within the first month. For manifestly unfounded or excessive requests, we must justify any lawful refusal or reasonable fee. Response periods do not justify delaying required erasure. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. Within your permissions, controls let you manage content/preferences and withdraw or change supported participation, subject to open/closed rules. Account deletion and content deletion are separate actions. To remove contributed text from retained checkpoints too, manage content before deleting your account. Explicit content deletion redacts text, versions, translations and attribution. Applicable erasure requests do not require manually deleting every contribution. ",
            ],
          },
          {
            tag: "p",
            children: [
              "After finalization, where supported, you can withdraw individual Mapping votes or comparison answers, or a whole QV ballot. Withdrawal preserves retained data and historical personalization. In open or reopened activities, withdrawing activity survey answers excludes your votes from that activity. Withdrawing project survey answers does so across all open or reopened activities in the project. Other surveys are unaffected. ",
            ],
          },
          {
            tag: "p",
            children: [
              "After finalization, withdrawal leaves published numbers unchanged. You cannot vote again until reopening, when withdrawn contributions are excluded. After permanent unlinking, account controls cannot retrieve, change or withdraw detached numerical records, nor can a new account reclaim them.",
            ],
          },
          {
            tag: "p",
            children: [
              "Before deleting a project, delete its published activities. Deleting the project also removes its drafts and documents. You can’t undo either action. You can only delete an organization when it owns no projects.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. Security records:"],
          },
          {
            tag: "p",
            children: [
              " Limited anti-abuse, blocked-credential, opt-out and erasure/security/legal evidence may remain for their specific purposes—not full authentication proofs, verification secrets or a general copy of your deleted account. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. How to delete your account:"],
          },
          {
            tag: "p",
            children: [
              " Request deletion in Settings. If you are the last active admin of an organization, transfer administration or delete the organization first. If we refuse your request, your account stays active. See section 4 for retention. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["On acceptance:"],
                  },
                  " Account deletion cannot be undone. Sessions are revoked, organization memberships end, and further account-related email and private work stop. Already-dispatched operations may complete. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["If you register again:"],
                  },
                  " You can use the same eligible credential immediately after verification for a new account without your former memberships or participation. ",
                ],
              },
              {
                tag: "li",
                children: [
                  { tag: "strong", children: ["During permanent cleanup:"] },
                  " We erase private data and unnecessary account links. Saved statements and translations may remain without your username or profile link. If you deleted the statement itself, its text and translations stay hidden in saved results too. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Organizations, projects, activities, public credits, logos and others’ contributions remain. Project-owned seed statements survive without your public attribution. Deleting these resources requires separate authorization.",
            ],
          },
          {
            tag: "p",
            children: [
              " Statutory erasure requests do not require waiting for scheduled cleanup. Account deletion does not waive your statutory data-protection rights. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. Complain to ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " or directly to a competent data protection authority, including France's CNIL (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. Important information for California residents"],
          },
          {
            tag: "p",
            children: [
              " 7.1. Under the California Consumer Privacy Act (CCPA), the categories collected, used and shared in the past 12 months are those described above, for the stated purposes. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. We have not sold personal information for money or other valuable consideration. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. You may request access, deletion and information about our practices through section 6. We verify requests and may require proof that an agent is authorized to act for you. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. Exercising rights will not affect prices or service quality except where law permits. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. Changes to this privacy policy"],
          },
          {
            tag: "p",
            children: [
              " 8.1. We can change this privacy policy on our own initiative at any time. If material changes to this privacy policy may affect the processing of your personal data, we will communicate these changes to you in a way that we normally communicate with you (e.g. via e-mail or via a message on the platform). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. We invite you to read the latest version of this privacy policy on our website (https://agoracitizen.network/). The privacy policy states the date our privacy policy was last changed. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. Do you have any questions?"],
          },
          {
            tag: "p",
            children: [
              " Contact our privacy manager: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  de: {
    title: "Datenschutzerklärung",
    automatedTranslationNotice: {
      title: "Automatische Übersetzung",
      statement:
        "Diese Datenschutzerklärung wurde automatisch übersetzt. Die englische Version ist die einzige maßgebliche Version und hat im Falle von Unstimmigkeiten Vorrang.",
      viewEnglish: "Verbindliche englische Fassung ansehen",
      viewTranslation: "Übersetzung anzeigen",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Das Agora Citizen Network wurde entwickelt von ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS („Agora“ oder „wir“) ist für die in dieser Erklärung beschriebenen personenbezogenen Daten verantwortlich. ",
        ],
      },
      {
        tag: "p",
        children: [
          " Kontakt: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". Für Personen mit Wohnsitz in Kalifornien gilt auch Abschnitt 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["Sichtbarkeit von Inhalten und Teilnahmeaufzeichnungen"],
          },
          {
            tag: "p",
            children: [
              " Veröffentlichte Inhalte und Ergebnisse sind grundsätzlich öffentlich, soweit keine Zugriffsbeschränkungen gelten. Nicht gelistete Diskussionen können über einen Link zugänglich bleiben; der Ausschluss aus der Suche macht sie nicht vertraulich. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Zum Lesen benötigen Sie kein Konto. Für die Teilnahme gilt: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Gäste:"],
                  },
                  " Wo dies zulässig ist, können Sie über ein gerätegebundenes Konto teilnehmen. Gehen die gespeicherten Schlüssel verloren, ist der Zugriff unter Umständen nicht mehr möglich. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Registrierte Konten:"],
                  },
                  " Verfügbare Prüfverfahren sind unter anderem: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          { tag: "strong", children: ["E-Mail-Adresse:"] },
                          " Ein Einmalcode bestätigt die Kontrolle über die Adresse, nicht Ihre Identität oder Einzigartigkeit. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Telefonnummer:"],
                          },
                          " Verifiziert mittels eines einmaligen Codes, der per SMS gesendet wird ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": Reisepass-basierte Zero-Knowledge Proof (ZKP) Verifizierung ",
                        ],
                      },
                    ],
                  },
                  " Für Diskussionen kann ein bestimmtes Verfahren erforderlich sein. Bei der Reisepassprüfung werden Angaben zur Berechtigung offengelegt, nicht Ihr Passbild, Ihre Passnummer, Ihr Name oder Ihr Foto. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["Wechsel zu einem registrierten Konto:"],
              },
              " Übertragbare Gastaktivitäten können eine Auswahl ersetzen, die Sie in Ihrem registrierten Konto vollständig zurückgenommen haben. Die aktuelle Auswahl dieses Kontos hat Vorrang. Auch jede Antwort hat als Ganzes Vorrang, selbst wenn sie noch unvollständig ist. Der gespeicherte Verlauf bleibt getrennt. Mit der Zusammenführung wird das Gastkonto endgültig geschlossen. Vorbehaltlich der Ausnahmen zur Aufbewahrung in Abschnitt 4 löschen wir die verbleibenden privaten Gastdaten innerhalb von 15 Tagen nach der Zusammenführung aus unseren Produktivsystemen. Zwei registrierte Konten lassen sich nicht zusammenführen. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Ihr gewählter oder automatisch erzeugter Benutzername kann bei veröffentlichten Inhalten erscheinen. Er muss nicht Ihr echter Name sein. ",
            ],
          },
          {
            tag: "h3",
            children: ["Wer kann Ihre Informationen sehen?"],
          },
          {
            tag: "p",
            children: [
              " Der Zugriff hängt von der Aktivität und den Berechtigungen ab: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Veröffentlichte Inhalte, Ergebnisse, Benutzernamen sowie Projekt- und Organisationskontakte können öffentlich zugänglich sein, kopiert oder indexiert werden.",
                ],
              },
              {
                tag: "li",
                children: [
                  "Anmeldedaten, private Schlüssel und Kontoeinstellungen werden nicht veröffentlicht.",
                ],
              },
              {
                tag: "li",
                children: [
                  " Teilnahme ist bis zur Entkopplung mit dem Konto verknüpft. Teilnehmende können ihre eigene Punkteverteilung bei der quadratischen Abstimmung (QV) abrufen. Die Aufbewahrung der QV-Eingaben veröffentlicht weder einzelne Stimmzettel noch ermöglicht sie deren Export. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Befugte Agora-Mitarbeitende prüfen Meldungen, meldende Konten, relevante Inhalte, Übersetzungen, Bilder, Links und Moderationsentscheidungen. Nur bei veröffentlichten Aussagen oder Antworten (auch von Organisatoren) erhalten Moderierende der Aktivität Grund und Erläuterung, nie Kontodaten der Meldenden oder Agoras Prüfstatus. Vermeiden Sie identifizierende Angaben. Ohne Anmeldung: legal@zkorum.com. Bei neuen Meldungen speichern wir Belege und Erläuterungen normalerweise 180 Tage nach Prüfabschluss, begrenzte Prüfprotokolle 12 Monate nach Abschluss oder bis zum späteren Ende einer Beschränkung. Dokumentierte rechtliche oder ermittlungsbedingte Sicherungen können diese Fristen verlängern. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "Welche Informationen über meine Teilnahme können andere herunterladen?",
            ],
          },
          {
            tag: "p",
            children: [
              "Sie können eine Excel-Arbeitsmappe (XLSX) oder ein ZIP-Archiv mit Parquet-Tabellen zur Analyse anfordern. Für beide Formate gelten dieselben Datenschutzregeln. Welche Daten Sie herunterladen können, hängt von Ihren Berechtigungen ab.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: [
                      "Alle Personen mit Zugriff auf die Diskussion. ",
                    ],
                  },
                  "Wenn Exporte aktiviert sind, können registrierte Nutzer und Gäste mit einem gerätegebundenen Konto die sichtbaren Aussagen samt Veröffentlichungszeitpunkt herunterladen, auch ohne selbst teilgenommen zu haben. Soweit im Bericht verfügbar, enthält die Datei Stimmzahlen sowie Ergebnisse zu Meinungsgruppen und Umfragen. In öffentlichen Umfrageergebnissen können kleine Fallzahlen ausgeblendet sein. Die öffentliche Datei enthält weder die Benutzernamen der Teilnehmenden noch einzelne Stimmen, individuelle Umfrageantworten oder Angaben zur Gruppenzugehörigkeit einzelner Personen.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Organisatoren mit Eigentümerberechtigung. "],
                  },
                  "Wenn Ihre Stimme in einem Bericht zum Meinungsbild zählt, können Organisatoren Ihren Benutzernamen mit Aussagen, Meinungsgruppen und Umfrageantworten einschließlich freiwilliger Texte verknüpfen. Projektantworten gelten für alle Aktivitäten des Projekts und erscheinen in Exporten mit Einzelantworten, sobald der Abschluss der Projektumfrage erfasst ist. Antworten zu einer Aktivität können auch bei unvollständiger Umfrage erscheinen. Öffentliche Auswertungen zeigen nie Ihren Text. ",
                  "Organisatoren sehen gewählte Optionen, übersprungene Fragen, kleine Fallzahlen und auch nach dem Löschen der Antworten den erfassten Umfrageabschluss. Wenn Sie bei einer leeren optionalen Frage weitergehen, wird sie als übersprungen gespeichert. Beim Zurückgehen oder Schließen bleibt die aktuelle Frage unverändert. Organisatoren können die gezählten Stimmen mit der jeweiligen Aussage, Ihrer Wahl („Stimme zu“, „Stimme nicht zu“ oder „Unsicher“) und, falls verfügbar, dem Erfassungszeitpunkt anfordern.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Innerhalb eines Exports verbindet eine Teilnehmernummer Ihre Einträge miteinander. Selbst bei einem öffentlichen Export könnte jemand Ihre Aussage und deren Zeitstempel Ihrem Benutzernamen auf Agora zuordnen. Wir exportieren keine Anmelde- oder Verifizierungsdaten. Was Sie schreiben, kann Sie jedoch erkennbar machen.",
            ],
          },
          {
            tag: "p",
            children: [
              "Exporte, die Ihre Antworten erst nach deren Rücknahme oder nach der Kontolöschung auslesen, enthalten diese Antworten nicht. Wenn Sie eine optionale Antwort löschen, kann die Frage als übersprungen vermerkt bleiben. Wurden Ihre Antworten bereits ausgelesen, kann der Export sie noch enthalten, auch wenn die Datei erst später fertig ist. Frühere Gesamtergebnisse und bestehende Dateien können erhalten bleiben (Abschnitt 4.4). Jeder mit einem gültigen Downloadlink kann ihn nutzen. Empfänger können Kopien behalten oder weitergeben. Wir können sie nicht zurückholen (Abschnitt 3.6). Vor jeder neuen Offenlegung erklären wir, welche Daten wir an wen weitergeben, und holen Ihre Einwilligung ein, soweit gesetzlich vorgeschrieben.",
            ],
          },
          {
            tag: "h3",
            children: ["Geplante AT-Protokoll-Migration"],
          },
          {
            tag: "p",
            children: [
              " Bei einem möglichen Wechsel zum AT Protocol könnten öffentliche Inhalte, einzelne Stimmen und Kennungen an unabhängige Dienste außerhalb der Kontrolle von Agora übermittelt werden, auch außerhalb des EWR. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Regelungen für zugangsbeschränkte Diskussionen stehen noch nicht fest. Zugriffskontrollen sind keine Ende-zu-Ende-Verschlüsselung und können berechtigte Leser nicht am Kopieren hindern. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Vor einer Migration erläutern wir die Änderungen und Wahlmöglichkeiten, aktualisieren diese Erklärung und holen erforderliche Einwilligungen ein. Dies gestattet keine Veröffentlichung bestehender zugangsbeschränkter Teilnahmedaten. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["Dienstleister Dritter"],
          },
          {
            tag: "p",
            children: [
              " Anbieter verarbeiten die für ihre Dienste erforderlichen Informationen, darunter Netzwerkadressen. Ihre Datenschutzhinweise erläutern die jeweilige Verarbeitung: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (global) für Zero-Knowledge-Identitätsnachweise. Kann IP-Adressen für Sicherheits- und Dienstbetrieb verarbeiten. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " erhält Ihre vollständige Telefonnummer zur SMS-Verifizierung und Missbrauchsprävention. Agora speichert einen geschützten Hash sowie Teile der Nummer und Länderinformationen. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " verarbeitet Netzwerk- und Browsersignale, um Missbrauch zu erkennen und den Dienst zu verbessern. Aktivierte Proxy- und Sicherheitsdienste verarbeiten auch Datenverkehr und Inhalte. Siehe die ",
                  {
                    tag: "a",
                    children: ["Turnstile Privacy Addendum"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " bietet Hosting, Speicher, E-Mail und Diagnose in der Regel in Irland an. Für den E-Mail-Versand sind Empfängeradressen und Nachrichteninhalte erforderlich. In den USA erstellt und prüft Amazon Ergo auf Bedrock anhand ausgewählter Antworten Vorschläge für Aussagen. Dazu können auch Antworten gehören, die nur für Moderierende sichtbar sind. Mistral Large schlägt in den USA auf Anfrage erste Aussagen vor. Wenn die Organisatoren die KI-Beschreibungen für Meinungsgruppen aktiviert haben, erstellt und übersetzt Mistral Large auch deren Namen und Zusammenfassungen. Die vollständige Protokollierung der Ein- und Ausgaben von Bedrock ist deaktiviert. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " verarbeitet Text in den USA für optionale Übersetzungen und als Ausweichdienst für die Spracherkennung. Gruppenbeschreibungen übersetzt zunächst Mistral Large. Bei Bedarf springt Google ein. Die automatische Spracherkennung lässt sich auch bei ausgeschalteter Übersetzung nicht deaktivieren. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " erstellt cookielose Analysen anhand von Seiten- und technischen Informationen, ohne Anmeldedaten oder Entwürfe zu verwenden. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " erhält über unsere EU-Konfiguration Diagnosedaten und bei Fehlern ausgelöste, maskierte Aufzeichnungen der Interaktionen, einschließlich Browser-, Seiten-, Routen-, Interaktions- und Netzwerkinformationen. Die Maskierung garantiert keine Anonymität. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Unser selbst gehosteter Reacher-Dienst prüft E-Mail-Adressen anhand der vollständigen Adresse und kann Mailserver oder Prüfdienste kontaktieren. KI- und Übersetzungsanfragen enthalten keine begleitenden Konto- oder Kontaktkennungen; identifizierende Angaben im Text selbst werden jedoch nicht entfernt. ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookies und Analysen"],
          },
          {
            tag: "p",
            children: [
              " Wir verwenden weder Werbe- noch websiteübergreifende Tracking-Cookies und verkaufen keine Daten zu Werbezwecken. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Der Browser speichert Schlüssel, Sitzungsinformationen, Einstellungen und Entwürfe, bis sein Speicher geleert wird. Lokales Speichern lädt Entwürfe nicht automatisch hoch. Erst Einreichen, Import oder angeforderte KI-Verarbeitung überträgt die betreffenden Eingaben. Eine Löschung auf dem Server kann nicht jede lokale Kopie entfernen. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. Wann gilt diese Datenschutzerklärung?"],
          },
          {
            tag: "p",
            children: [
              " Diese Erklärung gilt, wenn Sie unsere Website oder Apps nutzen oder uns kontaktieren. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "2. Welche personenbezogenen Daten verarbeiten wir und warum?",
            ],
          },
          {
            tag: "p",
            children: [
              " Wir erhalten Daten von Ihnen, Ihrem Gerät sowie von Organisatoren oder aus Importen. Die Tabelle nennt Zwecke und Rechtsgrundlagen; Abschnitt 6 erläutert Ihre Rechte. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["Welche personenbezogenen Daten?"],
                      },
                      {
                        tag: "th",
                        children: ["Warum?"],
                      },
                      {
                        tag: "th",
                        children: ["Rechtsgrundlage?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Gerätekennungen und Sitzungen"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Öffentliche Schlüsselkennungen, Browser- und Geräteinformationen sowie Sitzungsstatus zur Authentifizierung und Missbrauchsprävention. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Berechtigtes Interesse"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Altdaten zur Veranstaltungsticketprüfung",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Frühere Prüfkennungen, Daten und Metadaten; sie werden nicht mehr für Zugang oder Teilnahmeberechtigung genutzt. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Berechtigtes Interesse"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Authentifizierungsdaten – Telefonnummer",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Nummernprüfung, geschützter Hash, Teile der Nummer, Länderinformationen und Missbrauchsschutzdaten zur Authentifizierung. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Berechtigtes Interesse"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Authentifizierungsdaten – Reisepass Null-Wissen-Nachweis (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Aus dem Reisepass abgeleitete Eindeutigkeitskennung, Staatsangehörigkeit, Geschlecht und Nachweis der Altersgrenze zur Prüfung von Berechtigung und Inhaberschaft, ohne vollständiges Geburtsdatum. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Berechtigtes Interesse"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Kontoinformationen"],
                          },
                          " (Benutzername, Sprachen, Einstellungen, Status und Berechtigungen) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Zur Verwaltung Ihres Kontos, Ihrer Einstellungen, Berechtigungen und Benachrichtigungen. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Ihre Zustimmung"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Ihre Handlungen"],
                          },
                          " (Diskussionen, Aussagen, Zustimmung/Ablehnung/Überspringen, Umfrageauswahl, Best-Worst- und Paarvergleiche sowie die Punkteverteilung bei der quadratischen Abstimmung) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Inhalte, Entscheidungen und Zeitstempel für Teilnahme und Ergebnisse. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Ihre Zustimmung"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP-Adresse"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Zum Schutz des Dienstes und zur Abwehr von Angriffen. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Berechtigtes Interesse"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Pseudonyme technische Daten"],
                          },
                          " (Kennungen, Fehler, Anzahlen, Zeitmessungen und technischer Kontext) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Für Zuverlässigkeit und Sicherheit. Infrastruktur- und Anbieterprotokolle können auch Informationen zu Netzwerk, Anfragen oder Datenbank enthalten. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Berechtigtes Interesse"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Kommunikation"],
                          },
                          " (Kontaktdaten, Nachrichten, Meldungen und Daten) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Zur Kommunikation mit Ihnen und zur Bearbeitung von Anfragen oder Meldungen. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Berechtigtes Interesse an der Kommunikation mit Ihnen. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Die oben genannten personenbezogenen Daten.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Zur Erfüllung gesetzlicher Pflichten und rechtmäßiger Behördenanfragen. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Unsere gesetzliche Verpflichtung."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Die oben genannten personenbezogenen Daten.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Zur Verhinderung von Betrug, unerwünschten Nachrichten und unbefugten Aktivitäten. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Unsere gesetzliche Verpflichtung."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Die oben genannten personenbezogenen Daten.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Um uns in Rechtsverfahren zu verteidigen."],
                      },
                      {
                        tag: "td",
                        children: [
                          " Berechtigtes Interesse an der Abwehr von Rechtsansprüchen. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Die oben genannten personenbezogenen Daten.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Für Fusionen, Übernahmen oder Aufspaltungen, auch mit Beteiligten außerhalb der EU. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Berechtigtes Interesse an Unternehmenstransaktionen. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Konten-Upgrade/Datenzusammenführung"],
                          },
                          " (Nutzerinhalte, Geräte und Einstellungen) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Zur Übertragung von Gastaktivitäten auf ein registriertes Konto. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Ihre Einwilligung und unser berechtigtes Interesse.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["E-Mail-Authentifizierung"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Adresse, Konto-/Gerätezuordnung, Prüfcodes und Prüfstatus sowie Missbrauchsschutzdaten zur Authentifizierung.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Berechtigtes Interesse an der Kontoverifizierung und der Verhinderung von Missbrauch.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Abgeleitete Analyse- und Rangordnungsinformationen",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Meinungsgruppen, Präferenzen und Ergebnisse auf Basis individueller numerischer Eingaben: Polis-Stimmenmatrizen, BWS- und Paarvergleiche sowie QV-Punkteverteilungen.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Einwilligung in die Teilnahme und Analyse sowie, soweit erforderlich, eine zusätzliche Voraussetzung für sensible Daten. Für die weitere Aufbewahrung nach Widerruf ist eine eigenständige Rechtsgrundlage erforderlich.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Projekte, Organisationen, Dokumente und Importe",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Berechtigungen, Kontakte, Dateien und Inhalte für die Verwaltung. Importe können Aussagen, Stimmen, Teilnehmerkennungen und Zeitstempel von Personen enthalten, die den Dienst nicht nutzen.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Angeforderte Dienste und berechtigte Interessen an autorisierten Projekten und Importen unter Wahrung der Rechte Betroffener und weiterer erforderlicher rechtlicher Voraussetzungen.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Automatische Sprachdetektion, optionale KI-Unterstützung und dynamische Übersetzung",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Text, unveröffentlichte Entwürfe, Aussagen, Zusammenfassungen und Verarbeitungsmetadaten zur Spracherkennung, angeforderten Übersetzung sowie für KI-Vorschläge und -Beschreibungen.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Die Rechtsgrundlage des zugrunde liegenden Inhalts; wo erforderlich, gesonderte Einwilligung für die optionale Verarbeitung.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "E-Mail-Benachrichtigungen zur Diskussion, wenn aktiviert",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Adressen, Einstellungen, Sprache, Zustellverlauf, Aktionslinks sowie Abmeldungen und Beschwerden für gewählte Benachrichtigungen und deren Zustellung.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Einwilligung, soweit erforderlich; angeforderte Änderungen von Einstellungen; berechtigtes Interesse an zuverlässiger, missbrauchsfreier Zustellung.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Löschung und zugangsbeschränkte Fallaufzeichnungen",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Anträge, Nachweise der Inhaberschaft, Fristen sowie begrenzte Fall- und Löschungsnachweise zur Löschung und zur Verhinderung der Wiederherstellung gelöschter Daten.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Ihr Antrag, gesetzliche Pflichten und begründete Interessen an Sicherheit oder Rechtsansprüchen.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Inhalte und Abstimmungsmuster können politische Meinungen oder andere sensible Angaben offenbaren. Dafür ist eine einschlägige rechtliche Voraussetzung zu erfüllen, einschließlich ausdrücklicher Einwilligung, wo erforderlich. Vermeiden Sie unnötige persönliche Angaben über sich oder andere.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. Mit wem teilen wir Ihre persönlichen Daten?"],
          },
          {
            tag: "p",
            children: [
              " 3.1. Je nach Funktion und Berechtigungen zählen zu den Empfängern: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Sie selbst, für Kontozugriff und die Ausübung Ihrer Rechte;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Besucher, für öffentliche Informationen und die oben beschriebenen zulässigen Exporte;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Befugte Organisatoren und Mitarbeitende für Verwaltung, zugangsbeschränkte Antworten, Exporte und Moderation. Organisatoren sind für ihre anschließende Nutzung und Erhebung verantwortlich;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Unser Personal und unsere Anbieter mit angemessenen Zugriffsbeschränkungen und Vereinbarungen zur Auftragsverarbeitung; sowie",
                ],
              },
              {
                tag: "li",
                children: [
                  " Behörden, soweit die Offenlegung gesetzlich vorgeschrieben ist. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. Zur Verarbeitung außerhalb des EWR gehören KI- und Übersetzungsdienste in den USA sowie weltweite Prüf- und Sicherheitsdienste. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. Wo erforderlich, stützen sich Übermittlungen auf geltende Angemessenheitsbeschlüsse, genehmigte Rahmenregelungen oder Standardvertragsklauseln mit einschlägigen Sicherheitsmaßnahmen. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. Auskünfte zu Empfängern, Standorten und geltenden Schutzmaßnahmen bei Übermittlungen einschließlich vertraglicher Garantien erhalten Sie unter legal@zkorum.com. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. Wir können anonyme Aggregate aufbewahren oder weitergeben. Allein das Entfernen von Kontoverknüpfungen garantiert keine Anonymität: Identifizierbare Texte, Muster und Kleingruppenergebnisse bleiben personenbezogene Daten. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. Wir erteilen erforderliche Anweisungen zur Löschung, Berichtigung oder Einschränkung und benachrichtigen Empfänger. Unabhängige Downloads, Veröffentlichungen oder Suchmaschinenkopien können wir nicht aus der Ferne löschen. Anbieter dürfen Daten für eigene rechtmäßige Zwecke aufbewahren. Antworten Sie einem Organisator, erhält er Ihre E-Mail-Adresse und Nachricht.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: [
              "4. Wie lange speichern wir Ihre personenbezogenen Daten?",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.1. Wir bewahren Kontodaten auf, solange sie für die Zwecke in Abschnitt 2 erforderlich sind. Ein Widerruf beendet die einwilligungsbasierte Verarbeitung, sofern keine eigenständige Rechtsgrundlage gilt. Abschnitt 6.7 erläutert die Kontolöschung. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. Wird der Antrag auf Kontolöschung angenommen, endet der Zugriff sofort und die Teilnahme wird bei neuen Live-Berechnungen nicht mehr berücksichtigt. Persönliche Aussagen werden in Live-Ansichten ausgeblendet. Gespeicherte Zwischenstände und Momentaufnahmen können zulässige Aussagetexte und vorhandene Übersetzungen enthalten, jedoch weder Ihren Benutzernamen noch einen Link zu Ihrem Profil. Numerische Eingaben und gespeicherte Ergebnisse bleiben unverändert. Offene Ergebnisse werden zeitversetzt aktualisiert. Wir löschen Ihr Konto und Ihre privaten Kontodaten innerhalb von 15 Tagen nach Annahme des Antrags endgültig aus den Live-Systemen. Die Löschung kann sofort beginnen und lässt sich nicht rückgängig machen. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Die numerischen Eingaben gespeicherter Ergebnisse bewahren wir für Abstimmungsanalysen und Neuberechnungen unbefristet auf. Kontoverknüpfungen werden bei der endgültigen Bereinigung entfernt.",
            ],
          },
          {
            tag: "p",
            children: [
              "Sobald die Daten endgültig bereinigt werden können, erfolgt dies ohne unangemessene Verzögerung. Verzögerungen bei der Bereinigung verlängern keine gesetzlichen Fristen.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. Aufbewahrt werden die Eingaben, die in gespeicherte Ergebnisse eingeflossen sind, nicht jeder Stimmzettel und jede Berechnung. Bei einer gewöhnlichen Löschung werden gespeicherte Zahlen nicht neu berechnet. Gesonderte Berichtigungen oder Analysen können sie ändern. Historische KI-Beschreibungen werden nicht automatisch umgeschrieben; für identifizierende Auszüge gelten weiterhin Löschungsrechte. Bei berechtigter Löschung werden betroffene Ausgaben und Übersetzungen entfernt oder geschwärzt, ohne Ersatz zu erzeugen. Bei Wiedereröffnung bleibt gelöschte oder dauerhaft entkoppelte Teilnahme ausgeschlossen. Mit einer Diskussion oder einem Projekt werden die ausschließlich dazugehörigen Ergebnisse und Eingaben entfernt. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Bei geschlossenen Aktivitäten werden immer die beim Schließen gespeicherten Eingaben verwendet. Moderation kann das Abschlussergebnis unter demselben Zwischenstandslink aktualisieren, bis es bei Wiedereröffnung unter diesem Link festgeschrieben wird. Für Meinungsgruppenanalysen, Best-Worst-Vergleiche und paarweise Vergleiche können wir geprüfte Umfrageantworten über eine nur im jeweiligen Zwischenstand gültige Teilnehmernummer verknüpfen und aufbewahren, um aggregierte Umfrageergebnisse neu zu berechnen. Diese Datensätze enthalten keinen Freitext und veröffentlichen keine individuellen Entscheidungen. Das gilt für Antworten auf Projekt- und Aktivitätsumfragen. Bei der quadratischen Abstimmung speichern wir nur die für die eingerichteten Ranglisten verwendeten Auswahlantworten, verknüpft mit einer Stimmzettelnummer dieser Abschlussberechnung. Ein Widerruf beendet die Verwendung in künftigen Live-Berechnungen, löscht aber nicht die für diese Abschlussberechnung gespeicherte Auswahl. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. Dateien bleiben erhalten, solange ihr Projekt oder eine andere zulässige gemeinsame Nutzung sie benötigt. Bestehende Exporte können später gelöschte Inhalte enthalten. Downloads laufen spätestens 30 Tage nach Erstellung ohne Verlängerung ab. Eine gewöhnliche Löschung schreibt sie nicht um; neue Exporte berücksichtigen den aktuellen Löschstand. Abgelaufene Dateien werden zeitnah bereinigt. Für gesonderte Löschungsanträge gilt Abschnitt 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. Prüfcodes und Aktionstoken laufen ab und werden bereinigt. Erforderliche Nachweise zu Missbrauchsschutz und ausgemusterten Zugangsdaten bleiben für ihren Schutzzweck erhalten.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. E-Mail-Einstellungen, Abmeldungen und Zustellnachweise werden aufbewahrt, um Ihre Wahl zu berücksichtigen und Fehler zu beheben. Bei Kontolöschung werden Ihre Links ungültig und unnötige Empfängerdaten entfernt. Rohdaten zu Zustellereignissen werden nach Verarbeitung oder Fehlerbehebung gelöscht.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. Unsere CloudWatch-Anwendungs- und Datenbankprotokolle werden jeweils 180 Tage aufbewahrt. Fristen der Anbieter variieren. Eine Kontolöschung löscht nicht jedes Protokoll. Zugangsbeschränkte Nachweise für Support, Moderation, Sicherheit oder Rechtsangelegenheiten können länger für ihren konkreten Zweck erhalten bleiben, nicht als vollständiges Kontoarchiv.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. Gelöschte Daten können nach ihrer Entfernung aus dem laufenden System noch höchstens 30 Tage in zugangsbeschränkten Sicherungen verbleiben. Sie stehen dort nicht zur gewöhnlichen Nutzung bereit. Kopieren oder Wiederherstellen startet die Frist nicht neu; Löschanweisungen werden erneut umgesetzt, bevor wiederhergestellte Daten zugänglich werden.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. Als Gast bleibt Ihr Verlauf im aktuellen Tab. Bei der Anmeldung werden diese Besuche nicht in Ihr Konto übernommen. Wenn Sie angemeldet sind, speichern wir die Kennungen der geöffneten Projekte und Aktivitäten sowie den Zeitpunkt des jeweils letzten Besuchs, damit Sie Ihren Verlauf geräteübergreifend sehen können. Jeder Eintrag verfällt 30 Tage nach dem letzten Besuch des jeweiligen Ziels. Anhand Ihrer vorhandenen Beiträge und Umfrageantworten zeigen wir, wo Sie teilgenommen haben. Beim Ablauf wird nur der Besuch entfernt, nicht Ihre Beiträge oder Antworten. Zum Schutz nicht gelisteter Aktivitäten können wir Ihre letzten Besuche und Teilnahmeaufzeichnungen nutzen, damit Links zu Aktivitäten nicht an Personen weitergegeben werden, die diese noch nie aufgerufen haben.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "5. Wie stellen wir die Sicherheit Ihrer persönlichen Daten sicher?",
            ],
          },
          {
            tag: "p",
            children: [
              " Wir setzen angemessene Zugriffskontrollen, Verschlüsselung, zugangsbeschränkte Sicherungen, Datenminimierung und Sicherheitsüberwachung ein. Die Authentifizierung nutzt Prüfcodes und kryptografische Schlüssel statt gespeicherter Kontopasswörter. Kein Dienst kann absolute Sicherheit garantieren. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: [
              "6. Ihre Rechte bezüglich Ihrer personenbezogenen Daten",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.1. Nutzen Sie die Kontofunktionen oder schreiben Sie an legal@zkorum.com, auch bei importierten Daten über Personen ohne Konto. Identität oder Inhaberschaft prüfen wir verhältnismäßig, nicht zwingend anhand von Ausweisdokumenten. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. Je nach Verarbeitung und Rechtsgrundlage haben Sie folgende Rechte: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["Recht auf Auskunft über Ihre Daten"],
              },
              {
                tag: "li",
                children: ["Recht auf Berichtigung Ihrer Daten"],
              },
              {
                tag: "li",
                children: [
                  "Recht auf Widerspruch gegen die Verarbeitung Ihrer personenbezogenen Daten",
                ],
              },
              {
                tag: "li",
                children: ["Recht auf Einschränkung der Datenverarbeitung"],
              },
              {
                tag: "li",
                children: ["Recht auf Löschung Ihrer Daten"],
              },
              {
                tag: "li",
                children: [
                  "Recht auf Widerruf Ihrer zuvor erteilten Einwilligung",
                ],
              },
              {
                tag: "li",
                children: ["Recht auf Datenübertragbarkeit"],
              },
              {
                tag: "li",
                children: [
                  " Recht, Beschwerden bei der zuständigen Datenschutzbehörde einzureichen. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. Gesetzlich zulässige oder vorgeschriebene Einschränkungen dieser Rechte erläutern wir Ihnen. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. Die Ausübung Ihrer Rechte ist kostenlos. Wir antworten ohne unangemessene Verzögerung, in der Regel binnen eines Monats. Bei komplexen oder zahlreichen Anträgen können bis zu zwei weitere Monate nötig sein; eine Verlängerung begründen wir im ersten Monat. Bei offensichtlich unbegründeten oder exzessiven Anträgen müssen wir eine rechtmäßige Ablehnung oder angemessene Gebühr begründen. Antwortfristen rechtfertigen keinen Aufschub einer erforderlichen Löschung. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. Im Rahmen Ihrer Berechtigungen können Sie Inhalte und Einstellungen verwalten und unterstützte Beiträge nach den Regeln für offene bzw. geschlossene Aktivitäten ändern oder zurückziehen. Konto- und Inhaltslöschung sind getrennte Vorgänge. Soll Ihr Text auch aus gespeicherten Zwischenständen entfernt werden, verwalten Sie die Inhalte vor der Kontolöschung. Eine ausdrückliche Inhaltslöschung entfernt Text, Versionen, Übersetzungen und Zuordnung aus der Anzeige. Für einen berechtigten Löschungsantrag müssen Sie nicht jeden Beitrag selbst löschen. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Sobald das Abschlussergebnis feststeht und sofern diese Funktion verfügbar ist, können Sie einzelne Stimmen zum Meinungsbild oder einzelne Antworten auf Vergleiche zurückziehen. Bei der quadratischen Abstimmung können Sie nur den gesamten Stimmzettel zurückziehen. Neue Live-Berechnungen berücksichtigen zurückgezogene Eingaben nicht mehr; aufbewahrte Daten und frühere Personalisierung werden nicht gelöscht. Bei offenen oder wiedereröffneten Aktivitäten zählen Ihre Stimmen nach Rücknahme der Umfrageantworten nicht mehr. Bei einer Aktivitätsumfrage gilt das für diese Aktivität, bei einer Projektumfrage für alle offenen oder wiedereröffneten Aktivitäten im Projekt. Andere Umfragen bleiben unberührt. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Steht das Abschlussergebnis fest, ändert die Rücknahme eines Beitrags die veröffentlichten Zahlen nicht. Erst nach Wiedereröffnung können Sie wieder abstimmen. Der zurückgezogene Beitrag zählt dann nicht mehr. Nach dauerhafter Entkopplung lassen sich getrennte numerische Datensätze über das Konto weder abrufen noch ändern oder zurückziehen. Auch ein neues Konto kann sie nicht wieder beanspruchen.",
            ],
          },
          {
            tag: "p",
            children: [
              "Bevor Sie ein Projekt löschen, müssen Sie seine veröffentlichten Aktivitäten löschen. Mit dem Projekt werden auch seine Entwürfe und Dokumente entfernt. Beides lässt sich nicht rückgängig machen. Sie können eine Organisation erst löschen, wenn ihr keine Projekte mehr gehören.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. Sicherheitsaufzeichnungen:"],
          },
          {
            tag: "p",
            children: [
              " Begrenzte Nachweise zu Missbrauchsschutz, gesperrten Zugangsdaten, Abmeldungen, Löschung, Sicherheit oder Rechtsangelegenheiten können zweckgebunden erhalten bleiben. Nicht aufbewahrt werden dafür vollständige Authentifizierungsnachweise, geheime Prüfdaten oder eine allgemeine Kopie Ihres gelöschten Kontos. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. Wie Sie Ihr Konto löschen:"],
          },
          {
            tag: "p",
            children: [
              " Beantragen Sie die Löschung über die Kontofunktionen. Sind Sie der letzte aktive Admin einer Organisation, müssen Sie vor der Kontolöschung die Verwaltung übergeben oder die Organisation gesondert löschen. Lehnen wir Ihren Antrag ab, bleibt Ihr Konto aktiv. Abschnitt 4 erläutert, was ausgeblendet, gelöscht oder aufbewahrt wird. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Bei Annahme:"],
                  },
                  " Die Kontolöschung lässt sich nicht rückgängig machen. Sitzungen werden widerrufen, Mitgliedschaften in Organisationen enden und weitere kontobezogene E-Mails und private Vorgänge werden gestoppt. Bereits ausgelöste Vorgänge können noch abgeschlossen werden. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Bei erneuter Registrierung:"],
                  },
                  " Sie können dafür sofort dieselben zulässigen Zugangsdaten verwenden; die übliche Verifizierung ist weiterhin erforderlich. Sie erhalten ein neues Konto dem Ihre bisherigen Mitgliedschaften und Ihre bisherige Teilnahme nicht zugeordnet werden. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Bei der endgültigen Bereinigung:"],
                  },
                  " Wir entfernen private Kontodaten und unnötige Kontoverknüpfungen. Gespeicherte Ergebnisse können weiterhin zulässige Aussagetexte und vorhandene Übersetzungen enthalten, ohne Ihren Benutzernamen oder Profillink. Haben Sie die Aussage selbst gelöscht, bleiben ihr Text und ihre Übersetzungen auch dort verborgen. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Organisationen, Projekte und Aktivitäten bleiben bei einer Kontolöschung ebenso erhalten wie die zugehörigen öffentlichen Nennungen und Logos sowie die Beiträge anderer. Projekteigene Startaussagen bleiben ohne öffentliche Zuordnung zu Ihnen erhalten. Die Löschung dieser Inhalte und Ressourcen erfordert eine gesonderte Berechtigung.",
            ],
          },
          {
            tag: "p",
            children: [
              " Für gesetzliche Löschungsanträge müssen Sie die vorgesehene Bereinigung nicht abwarten. Mit der Kontolöschung verzichten Sie nicht auf Ihre gesetzlichen Datenschutzrechte. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. Beschwerden richten Sie an ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " oder direkt an eine zuständige Datenschutzaufsichtsbehörde, etwa die französische CNIL (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "7. Wichtige Informationen für Teilnehmende in Kalifornien",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.1. Nach dem California Consumer Privacy Act (CCPA) entsprechen die in den letzten 12 Monaten erhobenen, verwendeten und weitergegebenen Kategorien den oben genannten, jeweils für die angegebenen Zwecke. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. Wir haben keine personenbezogenen Informationen gegen Geld oder eine andere geldwerte Gegenleistung verkauft. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. Über den in Abschnitt 6 genannten Weg können Sie Auskunft, Löschung und Informationen über unsere Verfahren verlangen. Wir prüfen Anträge und können einen Nachweis verlangen, dass eine Vertretung in Ihrem Namen handeln darf. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. Die Ausübung Ihrer Rechte wirkt sich nicht auf Preise oder Dienstqualität aus, außer soweit dies gesetzlich zulässig ist. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. Änderungen dieser Datenschutzerklärung"],
          },
          {
            tag: "p",
            children: [
              " 8.1. Wir können diese Datenschutzerklärung jederzeit auf eigene Initiative ändern. Wenn wesentliche Änderungen dieser Datenschutzerklärung die Verarbeitung Ihrer personenbezogenen Daten beeinflussen können, werden wir Sie über diese Änderungen auf die Weise informieren, wie wir Sie normalerweise informieren (z. B. per E-Mail oder über eine Nachricht auf der Plattform). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. Wir laden Sie ein, die neueste Version dieser Datenschutzerklärung auf unserer Website zu lesen (https://agoracitizen.network/). Die Datenschutzerklärung gibt das Datum an, wann unsere Datenschutzerklärung zuletzt geändert wurde. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. Haben Sie Fragen?"],
          },
          {
            tag: "p",
            children: [
              " Kontaktieren Sie unsere für den Datenschutz zuständige Person: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  hi: {
    title: "गोपनीयता नीति",
    automatedTranslationNotice: {
      title: "स्वचालित अनुवाद",
      statement:
        "इस गोपनीयता नीति का स्वचालित रूप से अनुवाद किया गया है। अंग्रेजी संस्करण ही एकमात्र आधिकारिक संस्करण है और किसी भी विसंगति की स्थिति में मान्य होगा।",
      viewEnglish: "प्रामाणिक अंग्रेज़ी संस्करण देखें",
      viewTranslation: "अनुवाद देखें",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network विकसित किया गया है: ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " इस सूचना में वर्णित निजी डेटा के लिए ZKorum SAS (“Agora” या “हम”) ज़िम्मेदार है। ",
        ],
      },
      {
        tag: "p",
        children: [
          " संपर्क: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          "। कैलिफ़ोर्निया के निवासी अनुभाग 7 देखें। ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["सामग्री की दृश्यता और भागीदारी रिकॉर्ड"],
          },
          {
            tag: "p",
            children: [
              " पहुँच संबंधी प्रतिबंधों के अधीन, प्रकाशित सामग्री और परिणाम सामान्यतः सार्वजनिक होते हैं। असूचीबद्ध चर्चाएँ लिंक से उपलब्ध रह सकती हैं; खोज से बाहर होने का अर्थ यह नहीं कि वे गोपनीय हैं। ",
            ],
          },
          {
            tag: "p",
            children: [" आप बिना खाते के सामग्री देख सकते हैं। भाग लेने के लिए: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["अतिथि:"],
                  },
                  " जहाँ अनुमति हो, आप डिवाइस से जुड़े खाते के ज़रिए भाग ले सकते हैं। सहेजी गई कुंजियाँ खोने पर खाते तक पहुँच संभव नहीं रह सकती। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["पंजीकृत खाते:"],
                  },
                  " उपलब्ध सत्यापन विधियों में शामिल हैं: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          { tag: "strong", children: ["ईमेल पता:"] },
                          " एक बार इस्तेमाल होने वाला कोड पते पर आपका नियंत्रण सिद्ध करता है, आपकी पहचान या यह नहीं कि आप एक ही बार पंजीकृत हैं। ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["फ़ोन नंबर:"],
                          },
                          " एसएमएस के माध्यम से भेजे गए एक बार के कोड से सत्यापित ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": पासपोर्ट-आधारित ज़ीरो-नॉलेज प्रूफ (ZKP) सत्यापन ",
                        ],
                      },
                    ],
                  },
                  " चर्चाओं में कोई विशेष विधि आवश्यक हो सकती है। पासपोर्ट सत्यापन में पात्रता संबंधी जानकारी प्रकट होती है, आपके पासपोर्ट की छवि, नंबर, नाम या फ़ोटो नहीं। ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["खाता उन्नयन:"],
              },
              " जहाँ आपने अपने पंजीकृत खाते से कोई चयन पूरी तरह वापस ले लिया है, वहाँ उसकी जगह अतिथि के रूप में आपकी भागीदारी का पात्र हिस्सा जोड़ा जा सकता है। पंजीकृत खाते के मौजूदा चयनों और जवाबों को प्राथमिकता मिलती है। हर जवाब ज्यों का त्यों रहता है, भले ही वह अधूरा हो। सहेजा गया इतिहास अलग रहता है। विलय से अतिथि खाता हमेशा के लिए बंद हो जाता है। नीचे बताए गए डेटा रखने के अपवादों को छोड़कर, हम विलय के 15 दिनों के भीतर अतिथि खाते का बचा हुआ निजी डेटा लाइव सिस्टम से हटा देते हैं। आप दो पंजीकृत खातों को नहीं मिला सकते। ",
            ],
          },
          {
            tag: "p",
            children: [
              " प्रकाशित सामग्री के साथ आपका चुना हुआ या स्वतः बना उपयोगकर्ता नाम दिख सकता है। यह आपका असली नाम होना ज़रूरी नहीं है। ",
            ],
          },
          {
            tag: "h3",
            children: ["आपकी जानकारी कौन देख सकता है?"],
          },
          {
            tag: "p",
            children: [" पहुँच गतिविधि और अनुमतियों पर निर्भर करती है: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "प्रकाशित सामग्री, परिणाम, उपयोगकर्ता नाम और परियोजना या संगठन के संपर्क सार्वजनिक हो सकते हैं। उनकी प्रतिलिपि बनाई जा सकती है या उन्हें खोज सूचकांक में शामिल किया जा सकता है।",
                ],
              },
              {
                tag: "li",
                children: [
                  "प्रमाणीकरण विवरण, निजी कुंजियाँ और खाते की सेटिंग प्रकाशित नहीं की जातीं।",
                ],
              },
              {
                tag: "li",
                children: [
                  " संबंध हटाए जाने तक भागीदारी खाते से जुड़ी रहती है। प्रतिभागी द्विघात मतदान (QV) में अपने अंकों का बँटवारा देख सकते हैं। QV के इनपुट सुरक्षित रखने से व्यक्तिगत मतपत्र न तो प्रकाशित होते हैं, न उनका निर्यात उपलब्ध होता है। ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Agora के अधिकृत कर्मचारी रिपोर्ट, रिपोर्टकर्ता का खाता, संबंधित सामग्री, अनुवाद, चित्र, लिंक और मॉडरेशन के निर्णय देख सकते हैं। केवल प्रकाशित कथनों या उत्तरों (आयोजकों के भी) की रिपोर्ट के कारण और स्पष्टीकरण गतिविधि संचालकों को मिलते हैं, रिपोर्टकर्ता के खाते का विवरण या Agora की समीक्षा की स्थिति नहीं। अपनी पहचान न बताएं। साइन इन न कर सकें तो legal@zkorum.com पर लिखें। नई रिपोर्ट के साक्ष्य और स्पष्टीकरण सामान्यतः समीक्षा समाप्त होने के बाद 180 दिन और सीमित ऑडिट रिकॉर्ड 12 महीने या प्रतिबंध समाप्त होने तक, जो भी बाद में हो, रखे जाते हैं। दर्ज कानूनी या जाँच संबंधी आवश्यकताओं से अवधि बढ़ सकती है। ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "दूसरे लोग मेरी भागीदारी से जुड़ी कौन-सी जानकारी डाउनलोड कर सकते हैं?",
            ],
          },
          {
            tag: "p",
            children: [
              "आप एक एक्सेल वर्कबुक (XLSX) या विश्लेषण के लिए Parquet तालिकाओं की एक ZIP फ़ाइल माँग सकते हैं। दोनों प्रारूपों पर गोपनीयता के एक ही नियम लागू होते हैं। आप क्या डाउनलोड कर सकते हैं, यह आपकी अनुमतियों पर निर्भर करता है।",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["चर्चा तक पहुँच रखने वाला कोई भी व्यक्ति। "],
                  },
                  "जहाँ निर्यात की सुविधा चालू है, पंजीकृत उपयोगकर्ता और डिवाइस से जुड़े खाते वाले अतिथि दिखाई देने वाले कथन और उनके प्रकाशन का समय डाउनलोड कर सकते हैं, भले ही उन्होंने चर्चा में भाग न लिया हो। रिपोर्ट में उपलब्ध होने पर फ़ाइल में मतों की कुल संख्या, मत समूहों के परिणाम और सर्वेक्षण के कुल आँकड़े भी होते हैं। सार्वजनिक सर्वेक्षण परिणामों में कम संख्या वाले आँकड़े छिपाए जा सकते हैं। सार्वजनिक फ़ाइल में प्रतिभागियों के उपयोगकर्ता नाम, व्यक्तिगत मत, सर्वेक्षण के व्यक्तिगत उत्तर या समूहों की सदस्य सूची नहीं दी जाती।",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["स्वामी-स्तर की अनुमति वाले आयोजक। "],
                  },
                  "अगर राय के मानचित्रण की रिपोर्ट में आपका मत गिना जाता है, तो आयोजक आपके उपयोगकर्ता नाम को कथनों, मत समूहों और सर्वेक्षण के उत्तरों (वैकल्पिक टेक्स्ट सहित) से जोड़ सकते हैं। परियोजना के उत्तर सभी गतिविधियों में इस्तेमाल होते हैं और सर्वेक्षण पूरा होना दर्ज होने पर प्रतिभागीवार निर्यात में शामिल होते हैं। गतिविधि का सर्वेक्षण अधूरा होने पर भी उसके उत्तर दिख सकते हैं। सार्वजनिक आँकड़ों में आपका टेक्स्ट कभी नहीं दिखता। ",
                  "आयोजक चुने गए विकल्प, छोड़े गए प्रश्न और कम संख्या वाले आँकड़े देख सकते हैं। उत्तर मिटाने के बाद भी वे देख सकते हैं कि सर्वेक्षण पूरा होना दर्ज हुआ था। वैकल्पिक प्रश्न खाली छोड़कर आगे बढ़ने पर वह छोड़ा हुआ दर्ज होता है। पीछे जाने या सर्वेक्षण बंद करने पर मौजूदा प्रश्न का उत्तर नहीं बदलता। आयोजक गिने गए मतों का विवरण माँग सकते हैं, जिसमें कथन, चयन (सहमत, असहमत या तय नहीं) और उपलब्ध होने पर मत दर्ज होने का समय शामिल है।",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "एक निर्यात के भीतर एक ही प्रतिभागी संख्या आपके रिकॉर्ड को आपस में जोड़ती है। सार्वजनिक फ़ाइल में भी कोई व्यक्ति कथन और उसके प्रकाशन के समय का मिलान करके Agora पर आपका उपयोगकर्ता नाम पता कर सकता है। हम लॉगिन या सत्यापन संबंधी विवरण निर्यात नहीं करते, लेकिन आपकी लिखी बातों से आपकी पहचान हो सकती है।",
            ],
          },
          {
            tag: "p",
            children: [
              "अगर निर्यात के लिए डेटा आपके उत्तर वापस लेने या खाता मिटाने के बाद पढ़ा जाता है, तो वे उत्तर फ़ाइल में शामिल नहीं होते। वैकल्पिक उत्तर मिटाने पर प्रश्न छोड़ा हुआ दिख सकता है। अगर निर्यात के लिए आपके उत्तर पहले ही पढ़ लिए गए हैं, तो वे फ़ाइल में शामिल हो सकते हैं, भले ही फ़ाइल बाद में तैयार हो। पुराने कुल आँकड़े और मौजूदा फ़ाइलें बनी रह सकती हैं (अनुभाग 4.4)। मान्य डाउनलोड लिंक वाला कोई भी व्यक्ति फ़ाइल डाउनलोड कर सकता है। प्राप्तकर्ता प्रतियाँ रख या साझा कर सकते हैं। हम उन्हें वापस नहीं ले सकते (अनुभाग 3.6)। जानकारी किसी नए तरीके से साझा करने से पहले हम बताते हैं कि क्या और किसके साथ साझा करेंगे और जहाँ कानून के तहत ज़रूरी हो, आपकी सहमति लेते हैं।",
            ],
          },
          {
            tag: "h3",
            children: ["AT Protocol माइग्रेशन की योजना"],
          },
          {
            tag: "p",
            children: [
              " AT Protocol पर संभावित स्थानांतरण से सार्वजनिक सामग्री, व्यक्तिगत वोट और पहचानकर्ता Agora के नियंत्रण से बाहर स्वतंत्र सेवाओं के साथ साझा हो सकते हैं, जिनमें यूरोपीय आर्थिक क्षेत्र के बाहर की सेवाएँ भी शामिल हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              " प्रतिबंधित चर्चाओं की व्यवस्था अभी तय नहीं है। पहुँच नियंत्रण एंड-टू-एंड एन्क्रिप्शन नहीं हैं और अधिकृत पाठकों को डेटा की प्रतिलिपि बनाने से नहीं रोक सकते। ",
            ],
          },
          {
            tag: "p",
            children: [
              " स्थानांतरण से पहले हम बदलाव और विकल्प बताएँगे, यह सूचना अपडेट करेंगे और आवश्यक सहमति लेंगे। इससे मौजूदा प्रतिबंधित भागीदारी को प्रकाशित करने की अनुमति नहीं मिलती। ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["तृतीय-पक्ष सेवाएँ"],
          },
          {
            tag: "p",
            children: [
              " प्रदाता अपनी सेवाओं के लिए ज़रूरी जानकारी संसाधित करते हैं, जिसमें नेटवर्क पते शामिल हैं। उनके गोपनीयता नोटिस बताते हैं कि वे डेटा कैसे संसाधित करते हैं: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (वैश्विक) शून्य-ज्ञान पहचान प्रमाणों के लिए। सुरक्षा और सेवा संचालन के लिए आईपी पतों को संसाधित कर सकता है। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " को SMS सत्यापन और दुरुपयोग की रोकथाम के लिए आपका पूरा नंबर मिलता है। Agora एक सुरक्षित हैश और नंबर के कुछ हिस्से तथा देश संबंधी जानकारी रखता है। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " दुरुपयोग का पता लगाने और सेवा सुधारने के लिए नेटवर्क और ब्राउज़र संकेत संसाधित करता है। सक्रिय प्रॉक्सी और सुरक्षा सेवाएँ ट्रैफ़िक और सामग्री भी संभालती हैं। देखें: ",
                  {
                    tag: "a",
                    children: ["Turnstile Privacy Addendum"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " आम तौर पर आयरलैंड में होस्टिंग, डेटा भंडारण, ईमेल और तकनीकी जाँच की सेवाएँ देता है। ईमेल भेजने के लिए प्राप्तकर्ताओं के पते और संदेश ज़रूरी हैं। अमेरिका में Bedrock पर Amazon Ergo चुने गए जवाबों के आधार पर कथनों के मसौदे तैयार करता है और उनकी जाँच करता है। इनमें ऐसे जवाब भी शामिल हो सकते हैं जो केवल संचालकों को दिखाई देते हैं। अमेरिका में Mistral Large अनुरोध पर शुरुआती कथन सुझाता है। अगर आयोजकों ने मत समूहों के लिए एआई से विवरण तैयार करने का विकल्प चालू रखा है, तो यह उनके नाम और सारांश भी तैयार करता है और उनका अनुवाद करता है। Bedrock के पूरे इनपुट और आउटपुट की लॉगिंग बंद है। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " वैकल्पिक अनुवाद और ज़रूरत पड़ने पर भाषा पहचान के लिए अमेरिका में पाठ संसाधित करता है। समूहों के विवरण का अनुवाद पहले Mistral Large करता है। ज़रूरत पड़ने पर Google इसका अनुवाद करता है। अनुवाद बंद होने पर भी स्वतः भाषा पहचान बंद नहीं की जा सकती। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " पेज और तकनीकी जानकारी से बिना कुकी के विश्लेषण करता है। इसके लिए लॉगिन विवरण या ड्राफ़्ट नहीं लिए जाते। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " को हमारी यूरोपीय संघ की कॉन्फ़िगरेशन के ज़रिए निदान संबंधी डेटा और त्रुटि होने पर रिकॉर्ड किए गए छिपे विवरण वाले इंटरैक्शन रीप्ले मिलते हैं। इनमें ब्राउज़र, पेज, रूट, इंटरैक्शन और नेटवर्क की जानकारी शामिल है। विवरण छिपाने से गुमनामी की गारंटी नहीं होती। ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " हमारा स्वयं होस्ट किया गया Reacher पूरा ईमेल पता इस्तेमाल करके उसकी वैधता जाँचता है और मेल सर्वर या सत्यापन प्रदाताओं से संपर्क कर सकता है। एआई और अनुवाद अनुरोधों के साथ खाता या संपर्क पहचानकर्ता नहीं भेजे जाते, लेकिन पाठ के भीतर मौजूद पहचान योग्य जानकारी नहीं हटाई जाती। ",
            ],
          },
          {
            tag: "h3",
            children: ["कुकीज़ और विश्लेषण"],
          },
          {
            tag: "p",
            children: [
              " हम विज्ञापन या कई वेबसाइटों पर नज़र रखने वाली कुकी इस्तेमाल नहीं करते और विज्ञापन के लिए डेटा नहीं बेचते। ",
            ],
          },
          {
            tag: "p",
            children: [
              " ब्राउज़र में कुंजियाँ, सत्र की जानकारी, प्राथमिकताएँ और ड्राफ़्ट तब तक रहते हैं जब तक स्टोरेज साफ़ न किया जाए। स्थानीय रूप से सहेजने से ड्राफ़्ट अपलोड नहीं होते। भेजने, आयात करने या एआई प्रसंस्करण का अनुरोध करने पर संबंधित इनपुट भेजा जाता है। सर्वर से हटाने पर डिवाइस की हर प्रति नहीं मिटती। ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. यह गोपनीयता नीति कब लागू होती है?"],
          },
          {
            tag: "p",
            children: [
              " यह सूचना तब लागू होती है जब आप हमारी वेबसाइट या ऐप इस्तेमाल करते हैं या हमसे संपर्क करते हैं। ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. हम कौन सा व्यक्तिगत डेटा संसाधित करते हैं और क्यों?"],
          },
          {
            tag: "p",
            children: [
              " हमें आपसे, आपके डिवाइस से और आयोजकों या आयात के ज़रिए डेटा मिलता है। तालिका में उद्देश्य और क़ानूनी आधार दिए हैं; आपके अधिकार अनुभाग 6 में बताए गए हैं। ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["कौन सा व्यक्तिगत डेटा?"],
                      },
                      {
                        tag: "th",
                        children: ["क्यों?"],
                      },
                      {
                        tag: "th",
                        children: ["कानूनी आधार?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["डिवाइस पहचानकर्ता और सत्र"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " प्रमाणीकरण और दुरुपयोग की रोकथाम के लिए सार्वजनिक कुंजी पहचानकर्ता, ब्राउज़र व डिवाइस की जानकारी और सत्र की स्थिति। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["वैध हित"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["बंद हो चुकी कार्यक्रम-टिकट जाँच के रिकॉर्ड"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " पुराने सत्यापन पहचानकर्ता, तिथियाँ और मेटाडेटा; अब इनका उपयोग पहुँच या पात्रता तय करने के लिए नहीं होता। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["वैध हित"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["प्रमाणीकरण डेटा - फ़ोन नंबर"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " प्रमाणीकरण के लिए नंबर का सत्यापन, सुरक्षित हैश, नंबर का हिस्सा और देश की जानकारी तथा दुरुपयोग-रोधी रिकॉर्ड। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["वैध हित"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "प्रमाणीकरण डेटा - पासपोर्ट जीरो-नॉलेज प्रूफ (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " पात्रता और स्वामित्व की जाँच के लिए पासपोर्ट से प्राप्त अद्वितीयता पहचानकर्ता, नागरिकता, लिंग और आयु-सीमा का प्रमाण; पूरी जन्मतिथि नहीं ली जाती। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["वैध हित"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["खाता जानकारी"],
                          },
                          " (उपयोगकर्ता नाम, भाषाएँ, प्राथमिकताएँ, स्थिति और अनुमतियाँ) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " आपके खाते, प्राथमिकताओं, अनुमतियों और सूचनाओं के प्रबंधन के लिए। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["आपकी सहमति"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["आपके द्वारा की गई क्रियाएँ"],
                          },
                          " (चर्चाएँ, कथन, सहमति/असहमति/छोड़ने के वोट, सर्वेक्षण के चयन, सबसे अधिक/कम पसंद और जोड़ी में तुलनाएँ तथा द्विघात मतदान में अंकों का बँटवारा) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " भागीदारी और परिणामों के लिए सामग्री, चयन और समय-मुद्राएँ। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["आपकी सहमति"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP पता"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" सेवा की सुरक्षा और हमलों की रोकथाम के लिए। "],
                      },
                      {
                        tag: "td",
                        children: ["वैध हित"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["छद्मनामिक तकनीकी डेटा"],
                          },
                          " (पहचानकर्ता, त्रुटियाँ, गिनती, समय-माप और तकनीकी संदर्भ) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " विश्वसनीयता और सुरक्षा के लिए। बुनियादी ढाँचे और प्रदाताओं के लॉग में नेटवर्क, अनुरोध या डेटाबेस संबंधी जानकारी भी हो सकती है। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["वैध हित"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["चर्चा"],
                          },
                          " (संपर्क विवरण, संदेश, रिपोर्ट और तिथियाँ) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " आपसे संवाद करने और अनुरोधों या रिपोर्ट पर कार्रवाई करने के लिए। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" आपसे संवाद करने में वैध हित। "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["उपरोक्त व्यक्तिगत डेटा।"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " क़ानूनी दायित्व और अधिकारियों के विधिसम्मत अनुरोध पूरे करने के लिए। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["हमारा कानूनी दायित्व।"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["उपरोक्त व्यक्तिगत डेटा।"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " धोखाधड़ी, अनचाहे संदेश और अनधिकृत गतिविधि रोकने के लिए। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["हमारा कानूनी दायित्व।"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["उपरोक्त व्यक्तिगत डेटा।"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["कानूनी कार्यवाही में अपना बचाव करने के लिए।"],
                      },
                      {
                        tag: "td",
                        children: [" क़ानूनी दावों के विरुद्ध बचाव में वैध हित। "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["उपरोक्त व्यक्तिगत डेटा।"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " विलय, अधिग्रहण या विभाजन के लिए, यूरोपीय संघ के बाहर के पक्षों के साथ भी। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" व्यावसायिक लेन-देन में वैध हित। "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["खाता उन्नयन/विलय डेटा"],
                          },
                          " (उपयोगकर्ता सामग्री, डिवाइस और प्राथमिकताएँ) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " अतिथि की गतिविधि पंजीकृत खाते में स्थानांतरित करने के लिए। ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["आपकी सहमति और हमारा वैध हित।"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          { tag: "strong", children: ["ईमेल प्रमाणीकरण"] },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "प्रमाणीकरण के लिए पता, खाते या डिवाइस का संबंध, सत्यापन कोड और स्थिति तथा दुरुपयोग-रोधी रिकॉर्ड।",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "खाता प्रमाणीकरण और दुरुपयोग की रोकथाम में वैध हित।",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["व्युत्पन्न विश्लेषण और रैंकिंग जानकारी"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "व्यक्तिगत संख्यात्मक इनपुट के आधार पर राय समूह, वरीयताएँ और परिणाम: Polis वोट मैट्रिक्स, BWS व जोड़ी में तुलना के चयन और QV अंकों का बँटवारा।",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "भागीदारी और विश्लेषण के लिए सहमति तथा जहाँ आवश्यक हो, संवेदनशील डेटा के लिए एक अतिरिक्त शर्त। सहमति वापस लेने के बाद डेटा रखना जारी रखने के लिए स्वतंत्र क़ानूनी आधार चाहिए।",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["परियोजनाएँ, संगठन, दस्तावेज़ और आयात"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "प्रशासन के लिए अनुमतियाँ, संपर्क, फ़ाइलें और सामग्री। आयात में सेवा का उपयोग न करने वालों के कथन, वोट, प्रतिभागी पहचानकर्ता और समय-मुद्राएँ हो सकती हैं।",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "अनुरोधित सेवाएँ और अधिकृत परियोजनाओं व आयात में वैध हित, प्रभावित लोगों के अधिकारों और अन्य आवश्यक क़ानूनी शर्तों का सम्मान करते हुए।",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "स्वचालित भाषा पहचान, वैकल्पिक AI सहायता और गतिशील अनुवाद",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "भाषा पहचान, अनुरोधित अनुवाद और एआई के सुझावों व विवरणों के लिए पाठ, अप्रकाशित ड्राफ़्ट, कथन, सारांश और प्रसंस्करण मेटाडेटा।",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "मूल सामग्री पर लागू क़ानूनी आधार; जहाँ आवश्यक हो, वैकल्पिक प्रसंस्करण के लिए विशिष्ट सहमति।",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["चर्चा ईमेल अपडेट, यदि सक्षम है"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "चुने गए अपडेट और उनके वितरण के प्रबंधन के लिए पते, प्राथमिकताएँ, भाषा, वितरण इतिहास, कार्रवाई लिंक और सदस्यता रद्द करने के अनुरोध या शिकायतें।",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "जहाँ आवश्यक हो सहमति; प्राथमिकताओं में अनुरोधित बदलाव; विश्वसनीय और दुरुपयोग-मुक्त वितरण में वैध हित।",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "विलोपन और सीमित पहुँच वाले मामलों के रिकॉर्ड",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "डेटा मिटाने और मिटे डेटा की बहाली रोकने के लिए अनुरोध, स्वामित्व जाँच, समय-सीमाएँ और मामले व सफ़ाई के सीमित प्रमाण।",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "आपका अनुरोध, क़ानूनी दायित्व और सुरक्षा या क़ानूनी दावों से जुड़े उचित हित।",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "सामग्री और मतदान के पैटर्न से राजनीतिक राय या अन्य संवेदनशील जानकारी प्रकट हो सकती है। इसके लिए लागू क़ानूनी शर्त पूरी होनी चाहिए, जिसमें जहाँ आवश्यक हो स्पष्ट सहमति शामिल है। अपने या दूसरों के बारे में अनावश्यक निजी जानकारी देने से बचें।",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. हम आपका व्यक्तिगत डेटा किसके साथ साझा करते हैं?"],
          },
          {
            tag: "p",
            children: [" 3.1. सुविधा और अनुमतियों के अनुसार प्राप्तकर्ताओं में शामिल हैं: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["आप स्वयं, खाते तक पहुँच और अधिकारों के अनुरोधों के लिए;"],
              },
              {
                tag: "li",
                children: [
                  "आगंतुक, सार्वजनिक जानकारी और ऊपर वर्णित अनुमत निर्यात के लिए;",
                ],
              },
              {
                tag: "li",
                children: [
                  "अधिकृत आयोजक और कर्मचारी, प्रशासन, प्रतिबंधित उत्तर, निर्यात और मॉडरेशन के लिए। आयोजक अपने बाद के उपयोग और संग्रह के लिए ज़िम्मेदार हैं;",
                ],
              },
              {
                tag: "li",
                children: [
                  "हमारे कर्मचारी और प्रदाता, उपयुक्त पहुँच प्रतिबंधों और प्रसंस्करण समझौतों के अधीन; और",
                ],
              },
              {
                tag: "li",
                children: [" प्राधिकरण, जहाँ प्रकटीकरण क़ानून द्वारा आवश्यक हो। "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. यूरोपीय आर्थिक क्षेत्र के बाहर प्रसंस्करण में अमेरिका में एआई और अनुवाद तथा वैश्विक सत्यापन और सुरक्षा सेवाएँ शामिल हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. जहाँ आवश्यक हो, स्थानांतरण लागू पर्याप्तता निर्णयों, स्वीकृत ढाँचों या संबंधित सुरक्षा उपायों सहित मानक अनुबंध खंडों पर आधारित होते हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. प्राप्तकर्ताओं, स्थानों और लागू स्थानांतरण सुरक्षा उपायों, जिनमें अनुबंधगत सुरक्षा भी शामिल है, की जानकारी के लिए legal@zkorum.com पर लिखें। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. हम गुमनाम समेकित आँकड़े रख या साझा कर सकते हैं। केवल खाता संबंध हटाने से गुमनामी की गारंटी नहीं होती: पहचान योग्य पाठ, पैटर्न और छोटे समूहों के परिणाम निजी डेटा बने रहते हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. हम मिटाने, सुधार या प्रतिबंध के आवश्यक निर्देश देते हैं और प्राप्तकर्ताओं को सूचित करते हैं, लेकिन स्वतंत्र डाउनलोड, प्रकाशन या खोज इंजन की प्रतियाँ दूर से नहीं मिटा सकते। प्रदाता अपने विधिसम्मत उद्देश्यों के लिए रिकॉर्ड रख सकते हैं। आयोजक को जवाब देने पर आपका ईमेल पता और संदेश उससे साझा होते हैं।",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. हम आपका व्यक्तिगत डेटा कितने समय तक रखते हैं?"],
          },
          {
            tag: "p",
            children: [
              " 4.1. अनुभाग 2 के उद्देश्यों के लिए आवश्यक होने तक हम खाते का डेटा रखते हैं। स्वतंत्र क़ानूनी आधार न होने पर सहमति वापस लेते ही उस पर आधारित प्रसंस्करण समाप्त होता है। खाता हटाने के बारे में अनुभाग 6.7 देखें। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. खाता हटाने का अनुरोध स्वीकार होते ही आपकी पहुँच बंद हो जाती है और नई लाइव गणनाओं में आपकी भागीदारी को शामिल नहीं किया जाता। निजी कथन लाइव दृश्य से छिप जाते हैं। सहेजे गए चेकपॉइंट और स्नैपशॉट में आपका उपयोगकर्ता नाम या आपकी प्रोफ़ाइल का लिंक शामिल किए बिना अनुमत कथनों का पाठ और उनके अनुवाद रखे जा सकते हैं। संख्यात्मक इनपुट और सहेजे गए परिणाम अपरिवर्तित रहते हैं। खुले परिणाम पृष्ठभूमि में अपडेट होते हैं। अनुरोध स्वीकार होने के 15 दिनों के भीतर हम आपका खाता और खाते का निजी डेटा दोनों लाइव सिस्टम से स्थायी रूप से हटा देते हैं। हटाने की प्रक्रिया तुरंत शुरू हो सकती है और इसे पूर्ववत नहीं किया जा सकता। ",
            ],
          },
          {
            tag: "p",
            children: [
              "मतदान के विश्लेषण और पुनर्गणना के लिए हम सहेजे गए परिणामों के संख्यात्मक इनपुट अनिश्चित काल तक रखते हैं। स्थायी सफ़ाई के समय खाते से उनके संबंध हटाए जाते हैं।",
            ],
          },
          {
            tag: "p",
            children: [
              "डेटा स्थायी सफ़ाई के योग्य होते ही बिना अनुचित देरी के सफ़ाई की जाती है। सफ़ाई में देरी से क़ानूनी समय-सीमाएँ नहीं बढ़तीं।",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. केवल सहेजे गए परिणामों में इस्तेमाल इनपुट रखे जाते हैं, हर मतपत्र या गणना नहीं। सामान्य विलोपन से सहेजे गए आँकड़ों की पुनर्गणना नहीं होती; अलग से किए गए सुधार या पुनर्विश्लेषण से वे बदल सकते हैं। पुराने एआई विवरण स्वतः नहीं लिखे जाते; पहचान योग्य अंशों पर मिटाने का अधिकार बना रहता है। जहाँ यह अधिकार लागू है, प्रभावित आउटपुट और अनुवाद हटा दिए जाते हैं या उनका संबंधित अंश मिटाया जाता है, बिना नया विवरण बनाए। दोबारा खोलने पर हटाई गई या स्थायी रूप से अलग की गई भागीदारी शामिल नहीं होती। चर्चा या परियोजना हटाने पर केवल उसके स्वामित्व वाले परिणाम और इनपुट भी हटते हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              "बंद गतिविधि के परिणाम हमेशा समापन के समय सुरक्षित किए गए इनपुट से निकाले जाते हैं। मॉडरेशन से उसी सहेजे गए चरण के लिंक पर समापन परिणाम बदल सकता है; चर्चा फिर खुलने पर उस लिंक का परिणाम स्थिर हो जाता है। राय समूहों, सर्वश्रेष्ठ और सबसे खराब विकल्प की तुलना और जोड़ीवार तुलना के सर्वेक्षण के कुल आँकड़ों की पुनर्गणना के लिए हम सत्यापित सर्वेक्षण चयन उस चरण की स्थानीय प्रतिभागी संख्या से जोड़कर रख सकते हैं। इन रिकॉर्ड में खुला पाठ नहीं होता और व्यक्तिगत चयन प्रकाशित नहीं होते। यह परियोजना और गतिविधि, दोनों के सर्वेक्षणों पर लागू होता है। क्वाड्रैटिक वोटिंग में हम केवल तय रैंकिंग के लिए इस्तेमाल किए गए विकल्प रखते हैं, जिन्हें उसी समापन गणना के मतपत्र क्रमांक से जोड़ा जाता है। उत्तर वापस लेने पर आगे की लाइव गणनाओं में उसका उपयोग बंद हो जाता है, लेकिन उस समापन गणना के लिए रखे गए विकल्प नहीं मिटते। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. फ़ाइलें तब तक रहती हैं जब तक उनकी परियोजना या किसी अन्य वैध साझा उपयोग को उनकी ज़रूरत है। मौजूदा निर्यात में बाद में हटाई गई सामग्री हो सकती है; बनाने के अधिकतम 30 दिन बाद डाउनलोड की अवधि समाप्त हो जाती है और बढ़ाई नहीं जाती। सामान्य विलोपन से मौजूदा निर्यात नहीं बदलते; नए निर्यात वर्तमान स्थिति के अनुसार बनते हैं। अवधि बीतने पर फ़ाइलों की शीघ्र सफ़ाई होती है। विशेष विलोपन अनुरोधों पर अनुभाग 6 लागू होता है। ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. सत्यापन कोड और कार्रवाई के टोकन की अवधि समाप्त होने पर उनकी सफ़ाई होती है। दुरुपयोग की रोकथाम और निष्क्रिय किए गए पहचान प्रमाणों के आवश्यक रिकॉर्ड उनके सुरक्षात्मक उद्देश्य के लिए रखे जाते हैं।",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. आपकी पसंद का सम्मान करने और विफलताएँ सुलझाने के लिए ईमेल प्राथमिकताएँ, सदस्यता रद्द करने के रिकॉर्ड और वितरण रिकॉर्ड रखे जाते हैं। खाता हटाने पर आपके लिंक अमान्य होते हैं और प्राप्तकर्ता के अनावश्यक विवरण हटते हैं। वितरण घटनाओं का कच्चा डेटा प्रसंस्करण या त्रुटि समाधान के बाद मिटाया जाता है।",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. हमारे CloudWatch ऐप और डेटाबेस लॉग की हर प्रविष्टि 180 दिन तक रहती है। प्रदाताओं की अवधि अलग हो सकती है। खाता हटाने से हर लॉग नहीं मिटता। सहायता, मॉडरेशन, सुरक्षा या क़ानूनी मामलों के सीमित पहुँच वाले प्रमाण अपने विशिष्ट उद्देश्य के लिए अधिक समय तक रह सकते हैं, पूरे खाते के संग्रह के रूप में नहीं।",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. चालू सिस्टम से हटाने के बाद मिटाया गया डेटा सीमित पहुँच वाले बैकअप में अधिकतम 30 दिन रह सकता है और सामान्य उपयोग के लिए उपलब्ध नहीं होता। प्रति बनाने या बहाल करने पर यह अवधि दोबारा शुरू नहीं होती; बहाल डेटा उपलब्ध कराने से पहले मिटाने के निर्देश फिर लागू किए जाते हैं।",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. अतिथि के रूप में आपका इतिहास इसी टैब में रहता है। साइन इन करने पर ये विज़िट आपके खाते में नहीं जुड़तीं। साइन इन होने पर हम आपके खोले हुए प्रोजेक्ट और गतिविधियों के पहचानकर्ता और हर एक पर आपकी आखिरी विज़िट का समय रखते हैं, ताकि आप अलग-अलग डिवाइस पर अपना इतिहास देख सकें। हर प्रविष्टि उस प्रोजेक्ट या गतिविधि पर आखिरी विज़िट के 30 दिन बाद हट जाती है। आपकी मौजूदा भागीदारी और सर्वेक्षण के उत्तरों से हम दिखाते हैं कि आपने कहाँ भाग लिया। प्रविष्टि हटने पर आपके योगदान या उत्तर नहीं हटते। सूची में न दिखाई देने वाली गतिविधियों की गोपनीयता के लिए हम आपकी हाल की विज़िट और भागीदारी के रिकॉर्ड का उपयोग कर सकते हैं, ताकि उनके लिंक उन लोगों के साथ साझा न हों जिन्होंने उन्हें पहले नहीं खोला है।",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. हम आपके व्यक्तिगत डेटा को कैसे सुरक्षित रखते हैं?"],
          },
          {
            tag: "p",
            children: [
              " हम आनुपातिक पहुँच नियंत्रण, एन्क्रिप्शन, प्रतिबंधित बैकअप, न्यूनतम डेटा संग्रह और सुरक्षा निगरानी अपनाते हैं। प्रमाणीकरण में खाते के सहेजे हुए पासवर्ड की जगह सत्यापन कोड और क्रिप्टोग्राफ़िक कुंजियाँ इस्तेमाल होती हैं। कोई सेवा पूर्ण सुरक्षा की गारंटी नहीं दे सकती। ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. आपके व्यक्तिगत डेटा के संबंध में आपके अधिकार"],
          },
          {
            tag: "p",
            children: [
              " 6.1. खाते के विकल्प इस्तेमाल करें या legal@zkorum.com पर लिखें। यह सेवा का उपयोग न करने वालों के आयातित डेटा पर भी लागू है। पहचान या स्वामित्व की जाँच आवश्यकता के अनुपात में होती है; पहचान दस्तावेज़ हमेशा ज़रूरी नहीं होते। ",
            ],
          },
          {
            tag: "p",
            children: [" 6.2. प्रसंस्करण और क़ानूनी आधार के अनुसार आपके ये अधिकार हैं: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["अपने डेटा तक पहुंचने का अधिकार"],
              },
              {
                tag: "li",
                children: ["अपने डेटा को संशोधित करने का अधिकार"],
              },
              {
                tag: "li",
                children: ["अपने व्यक्तिगत डेटा के प्रसंस्करण पर आपत्ति करने का अधिकार"],
              },
              {
                tag: "li",
                children: ["डेटा प्रसंस्करण को प्रतिबंधित करने का अधिकार"],
              },
              {
                tag: "li",
                children: ["अपने डेटा को मिटाने का अधिकार"],
              },
              {
                tag: "li",
                children: ["अपनी पहले दी गई सहमति वापस लेने का अधिकार"],
              },
              {
                tag: "li",
                children: ["अपने डेटा को स्थानांतरित करने का अधिकार"],
              },
              {
                tag: "li",
                children: [
                  " सक्षम डेटा संरक्षण प्राधिकरण के पास शिकायत दर्ज करने का अधिकार। ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. इन अधिकारों पर क़ानून द्वारा अनुमत या आवश्यक किसी भी सीमा का कारण हम बताते हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. अधिकारों के अनुरोध निःशुल्क हैं। हम बिना अनुचित देरी के, सामान्यतः एक महीने में, जवाब देते हैं। जटिल या अनेक अनुरोधों में दो और महीने लग सकते हैं; किसी विस्तार का कारण पहले महीने में बताया जाएगा। स्पष्ट रूप से निराधार या अत्यधिक अनुरोधों के लिए विधिसम्मत अस्वीकृति या उचित शुल्क का औचित्य हमें देना होगा। जवाब देने की अवधि आवश्यक विलोपन में देरी का आधार नहीं है। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. अपनी अनुमतियों के भीतर आप सामग्री और प्राथमिकताएँ प्रबंधित कर सकते हैं तथा खुली या बंद गतिविधि के नियमों के अधीन समर्थित भागीदारी बदल या वापस ले सकते हैं। खाता हटाना और सामग्री हटाना अलग कार्रवाइयाँ हैं। सहेजे गए चरणों से भी अपना पाठ हटाने के लिए खाता हटाने से पहले सामग्री प्रबंधित करें। सामग्री को स्पष्ट रूप से हटाने पर पाठ, संस्करण, अनुवाद और लेखक की पहचान छिप जाती है। लागू विलोपन अनुरोध के लिए हर योगदान स्वयं हटाना ज़रूरी नहीं है। ",
            ],
          },
          {
            tag: "p",
            children: [
              "जहाँ यह सुविधा उपलब्ध है, वहाँ समापन परिणाम तय होने के बाद, आप किसी एक कथन पर दिया गया वोट या किसी एक तुलना का उत्तर वापस ले सकते हैं। क्वाड्रेटिक वोटिंग में केवल पूरा मतपत्र वापस लिया जा सकता है। वापस लिए गए इनपुट नई लाइव गणनाओं में शामिल नहीं होते, लेकिन सुरक्षित डेटा या पुराने वैयक्तिकृत परिणाम नहीं मिटते। खुली या दोबारा खोली गई गतिविधि के सर्वेक्षण के उत्तर वापस लेने पर उस गतिविधि में आपके वोट नहीं गिने जाते। परियोजना के सर्वेक्षण के उत्तर वापस लेने पर यह नियम परियोजना की सभी खुली या दोबारा खोली गई गतिविधियों पर लागू होता है। अन्य सर्वेक्षणों पर कोई असर नहीं पड़ता। ",
            ],
          },
          {
            tag: "p",
            children: [
              "समापन परिणाम तय होने के बाद योगदान वापस लेने से प्रकाशित आँकड़े नहीं बदलते। दोबारा खुलने तक आप फिर वोट नहीं दे सकते। गतिविधि फिर खुलने पर वह योगदान नहीं गिना जाता। स्थायी रूप से संबंध हटने के बाद खाते के विकल्पों से अलग संख्यात्मक रिकॉर्ड न प्राप्त किए जा सकते हैं, न बदले या वापस लिए जा सकते हैं। नया खाता भी उन पर दावा नहीं कर सकता।",
            ],
          },
          {
            tag: "p",
            children: [
              "परियोजना हटाने से पहले उसकी प्रकाशित गतिविधियाँ हटाएँ। परियोजना हटाने पर उसके ड्राफ़्ट और दस्तावेज़ भी हट जाते हैं। इनमें से कोई भी कार्रवाई वापस नहीं ली जा सकती। आप किसी संगठन को तभी हटा सकते हैं जब उसके स्वामित्व में कोई परियोजना न हो।",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. सुरक्षा रिकॉर्ड:"],
          },
          {
            tag: "p",
            children: [
              " दुरुपयोग रोकने, अवरुद्ध पहचान प्रमाणों, सदस्यता रद्द करने, विलोपन, सुरक्षा या क़ानूनी मामलों के सीमित प्रमाण उनके विशिष्ट उद्देश्यों के लिए रह सकते हैं। इनमें पूरे प्रमाणीकरण प्रमाण, सत्यापन के गोपनीय विवरण या हटाए गए खाते की सामान्य प्रति शामिल नहीं होती। ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. अपना खाता कैसे हटाएं:"],
          },
          {
            tag: "p",
            children: [
              " खाते के विकल्पों से खाता हटाने का अनुरोध करें। अगर आप किसी संगठन के आखिरी सक्रिय प्रशासक हैं, तो अपना खाता हटाने से पहले प्रशासन की ज़िम्मेदारी किसी और को सौंपें या संगठन को अलग से हटाएँ। अगर हम आपका अनुरोध अस्वीकार करते हैं, तो आपका खाता सक्रिय रहता है। अनुभाग 4 बताता है कि क्या छिपाया, मिटाया या रखा जाता है। ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["स्वीकृति पर:"],
                  },
                  " खाता हटाने की कार्रवाई वापस नहीं ली जा सकती। सत्र रद्द हो जाते हैं, संगठनों की सदस्यता समाप्त हो जाती है और खाते से जुड़े आगे के ईमेल व निजी कार्य बंद हो जाते हैं। पहले से भेजी गई कार्रवाइयाँ पूरी हो सकती हैं। ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["अगर आप फिर से पंजीकरण करते हैं:"],
                  },
                  " आप सामान्य सत्यापन पूरा करके उसी पात्र पहचान प्रमाण से तुरंत फिर से पंजीकरण कर सकते हैं। आपको नया खाता मिलता है, जिसमें आपकी पिछली सदस्यताएँ या भागीदारी शामिल नहीं होतीं। ",
                ],
              },
              {
                tag: "li",
                children: [
                  { tag: "strong", children: ["स्थायी सफ़ाई के दौरान:"] },
                  " हम खाते का निजी डेटा और खाते से जुड़े अनावश्यक संबंध हटाते हैं। सहेजे गए परिणामों में अनुमत कथन और मौजूदा अनुवाद आपके उपयोगकर्ता नाम या प्रोफ़ाइल लिंक के बिना दिख सकते हैं। अगर आपने कथन स्वयं हटाया था तो उसका पाठ और अनुवाद सहेजे गए परिणामों में भी छिपे रहेंगे। ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "खाता हटाने के बाद भी संगठन, परियोजनाएँ, गतिविधियाँ, उनसे जुड़े सार्वजनिक श्रेय और लोगो, और दूसरे लोगों के योगदान बने रहते हैं। परियोजना के स्वामित्व वाले शुरुआती कथन भी बने रहते हैं, लेकिन उनका श्रेय सार्वजनिक रूप से आपको नहीं दिया जाता। इन्हें हटाने के लिए अलग अनुमति चाहिए।",
            ],
          },
          {
            tag: "p",
            children: [
              " वैधानिक विलोपन का अनुरोध करने के लिए तय सफ़ाई का इंतज़ार करना ज़रूरी नहीं है। खाता हटाने से आपके वैधानिक डेटा-सुरक्षा अधिकार समाप्त नहीं होते। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. शिकायत के लिए संपर्क करें: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " या सीधे सक्षम डेटा संरक्षण प्राधिकरण से, जिसमें फ़्रांस का CNIL भी शामिल है (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. कैलिफ़ोर्निया निवासियों के लिए महत्वपूर्ण जानकारी"],
          },
          {
            tag: "p",
            children: [
              " 7.1. कैलिफ़ोर्निया उपभोक्ता गोपनीयता अधिनियम (CCPA) के अनुसार पिछले 12 महीनों में एकत्र, उपयोग और साझा की गई श्रेणियाँ ऊपर वर्णित श्रेणियाँ हैं, बताए गए उद्देश्यों के लिए। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. हमने पैसे या किसी अन्य मूल्यवान प्रतिफल के बदले निजी जानकारी नहीं बेची है। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. अनुभाग 6 के माध्यम से आप पहुँच, विलोपन और हमारी प्रक्रियाओं की जानकारी माँग सकते हैं। हम अनुरोधों का सत्यापन करते हैं और प्रतिनिधि को आपकी ओर से कार्य करने की अनुमति का प्रमाण माँग सकते हैं। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. अपने अधिकारों का प्रयोग करने पर कीमत या सेवा की गुणवत्ता नहीं बदलेगी, सिवाय जहाँ क़ानून इसकी अनुमति देता है। ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. गोपनीयता नीति में परिवर्तन"],
          },
          {
            tag: "p",
            children: [
              " 8.1. हम किसी भी समय अपनी पहल पर इस गोपनीयता नीति को बदल सकते हैं। यदि इस गोपनीयता नीति में कोई महत्वपूर्ण परिवर्तन आपकी व्यक्तिगत डेटा प्रोसेसिंग को प्रभावित कर सकता है, तो हम आपको उस तरीके से इन परिवर्तनों के बारे में सूचित करेंगे जिससे हम सामान्य रूप से आपसे संवाद करते हैं (उदाहरण के लिए, ईमेल के माध्यम से या प्लेटफ़ॉर्म पर संदेश के माध्यम से)। ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. हम आपको हमारी वेबसाइट (https://agoracitizen.network/) पर इस गोपनीयता नीति के नवीनतम संस्करण को पढ़ने के लिए आमंत्रित करते हैं। गोपनीयता नीति में वह तारीख बताई गई है जब हमारी गोपनीयता नीति में अंतिम बार बदलाव किया गया था। ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. क्या आपके कोई प्रश्न हैं?"],
          },
          {
            tag: "p",
            children: [
              " हमारे गोपनीयता प्रबंधक से संपर्क करें: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  ar: {
    title: "سياسة الخصوصية",
    automatedTranslationNotice: {
      title: "ترجمة آلية",
      statement:
        "تُرجمت سياسة الخصوصية هذه آليًا. النسخة الإنجليزية هي النسخة المعتمدة الوحيدة، ولها وحدها الأولوية في حال وجود أي اختلاف.",
      viewEnglish: "عرض النسخة الإنجليزية المعتمدة",
      viewTranslation: "عرض الترجمة",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " تتولى تطوير Agora Citizen Network شركة ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " تتولى ZKorum SAS («Agora» أو «نحن») المسؤولية عن البيانات الشخصية الموضّحة في هذا الإشعار. ",
        ],
      },
      {
        tag: "p",
        children: [
          " للتواصل: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". للمقيمين في كاليفورنيا: انظر القسم 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["إتاحة المحتوى وسجلات المشاركة"],
          },
          {
            tag: "p",
            children: [
              " يكون المحتوى المنشور والنتائج متاحين للجمهور عمومًا، مع مراعاة قيود الوصول. وقد تظل المحادثات غير المدرجة متاحة عبر الرابط؛ فاستبعادها من البحث لا يجعلها سرّية. ",
            ],
          },
          {
            tag: "p",
            children: [" يمكنك التصفّح دون حساب. وللمشاركة: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["الضيوف:"],
                  },
                  " حيثما يُسمح بذلك، يمكنك المشاركة بحساب قائم على الجهاز. وقد يمنع فقدان مفاتيحه المخزّنة الوصول إليه. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["الحسابات المسجّلة:"],
                  },
                  " تشمل وسائل التحقق المتاحة: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["عنوان البريد الإلكتروني:"],
                          },
                          " يثبت رمز يُستخدم مرة واحدة ملكية العنوان، لا الهوية أو التفرّد. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["رقم الهاتف:"],
                          },
                          " يُتحقّق منه بواسطة رمز يُستخدم مرة واحدة ويُرسل عبر SMS ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": تحقّق قائم على جواز السفر باستخدام إثبات عديم المعرفة (ZKP) ",
                        ],
                      },
                    ],
                  },
                  " قد تشترط المحادثات وسيلة معيّنة. ويكشف التحقق بجواز السفر معلومات الأهلية، لا صورة جوازك أو رقمه أو اسمك أو صورتك الشخصية. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["ترقية الحسابات:"],
              },
              " يمكن أن تحلّ مشاركاتك كضيف التي تستوفي الشروط محلّ الاختيارات التي سحبتها بالكامل من حسابك. تكون الأولوية لاختياراتك الحالية في الحساب ولإجاباتك بأكملها، حتى لو كانت غير مكتملة. يبقى السجل المحفوظ منفصلًا. يُغلق حساب الضيف نهائيًا عند الدمج. نحذف ما تبقّى من بيانات الضيف الخاصة من الأنظمة الحية خلال 15 يومًا من تاريخ الدمج، مع مراعاة استثناءات الاحتفاظ بالبيانات الواردة أدناه. لا يمكن دمج حسابين مسجّلين. ",
            ],
          },
          {
            tag: "p",
            children: [
              " قد يظهر اسم المستخدم الذي تختاره أو يُنشأ لك مع المحتوى المنشور؛ ولا يلزم أن يكون اسمك الحقيقي. ",
            ],
          },
          {
            tag: "h3",
            children: ["من يمكنه الاطلاع على معلوماتك؟"],
          },
          {
            tag: "p",
            children: [" يعتمد الوصول على النشاط والصلاحيات: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "قد يكون المحتوى المنشور والنتائج وأسماء المستخدمين وجهات اتصال المشاريع والمنظمات متاحة للجمهور وقابلة للنسخ أو الفهرسة.",
                ],
              },
              {
                tag: "li",
                children: [
                  "لا تُنشر تفاصيل المصادقة أو المفاتيح الخاصة أو إعدادات الحساب.",
                ],
              },
              {
                tag: "li",
                children: [
                  " ترتبط المشاركة بالحساب حتى فصلها عنه. ويمكن للمشاركين استرجاع توزيعات QV الخاصة بهم؛ ولا يعني الاحتفاظ بمدخلات QV نشر أوراق التصويت الفردية أو إتاحة تصديرها. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " يمكن لموظفي Agora المخوّلين مراجعة البلاغات وحساب المبلّغ والمحتوى المعني والترجمات والصور والروابط وقرارات الإشراف. لا يتلقى ميسّرو النشاط السبب والشرح إلا لبلاغات المقترحات والردود المنشورة بما فيها ما ينشره المنظمون، ولا يتلقون تفاصيل حساب المبلّغ أو حالة مراجعة Agora. تجنّب ذكر هويتك. عند تعذّر الدخول راسل legal@zkorum.com. للبلاغات الجديدة نحتفظ عادةً بالأدلة والشروح 180 يومًا بعد انتهاء المراجعة، وبسجلات تدقيق محدودة 12 شهرًا بعد انتهائها أو حتى انتهاء القيود، أيهما أبعد. قد تمتد المدد لأسباب قانونية أو تحقيقات موثّقة. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: ["ما المعلومات التي يمكن للآخرين تنزيلها عن مشاركتي؟"],
          },
          {
            tag: "p",
            children: [
              "يمكنك طلب مصنّف Excel‏ (XLSX) أو ملف ZIP يحتوي على جداول Parquet للتحليل. وتسري قواعد الخصوصية نفسها على الصيغتين. أما ما يمكنك تنزيله فيعتمد على صلاحياتك.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["كل من يحق له الوصول إلى المحادثة. "],
                  },
                  "عند تفعيل التصدير، يمكن للمستخدمين المسجّلين والضيوف الذين ترتبط حساباتهم بأجهزتهم تنزيل المقترحات الظاهرة وأوقات نشرها، حتى لو لم يشاركوا في المحادثة. ويتضمن الملف إجماليات الأصوات ونتائج مجموعات الرأي والاستبيانات متى توفرت في التقرير. وقد تُحجب الأعداد الصغيرة في نتائج الاستبيانات العامة. ولا يعرض الملف العام أسماء حسابات المشاركين، ولا أصواتهم أو إجاباتهم الفردية، ولا قائمة أعضاء كل مجموعة.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["المنظّمون الذين يتمتعون بصلاحيات المالك. "],
                  },
                  "إذا احتُسب صوتك في تقرير رسم خريطة الآراء، يمكن لهؤلاء المنظّمين ربط اسم المستخدم الخاص بك بمقترحاتك ومجموعات الرأي وإجاباتك عن الاستبيانات، بما فيها النصوص الاختيارية. تُستخدم إجاباتك عن أسئلة المشروع في جميع أنشطته، وتُدرج في ملفات التصدير التي تتضمن إجابات فردية بمجرد تسجيل إكمال استبيان المشروع. وقد تظهر إجاباتك عن أسئلة النشاط حتى إن لم تكمل استبيانه. لا تعرض النتائج التفصيلية العامة نصّك أبدًا. ",
                  "يرى المنظّمون اختياراتك والأسئلة التي تخطّيتها والأعداد الصغيرة، ويرون أن إكمال الاستبيان سُجّل حتى بعد محو الإجابات. إذا تابعت دون إجابة عن سؤال اختياري، يُسجَّل أنك تخطّيته. أمّا الرجوع أو إغلاق الاستبيان فلا يغيّر إجابتك عن السؤال الحالي. ويمكن للمنظّمين طلب الأصوات المحتسبة مع المقترح وخيارك (أوافق أو لا أوافق أو غير متأكد) ووقت التصويت إن توفّر.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "يربط رقم مشارك واحد سجلاتك بعضها ببعض ضمن عملية التصدير الواحدة. وحتى في الملف المتاح للعموم، قد يستطيع أحدهم مطابقة المقترح ووقت نشره مع اسم المستخدم على Agora. ولا نصدّر بيانات الدخول أو التحقّق من الهوية، لكن ما تكتبه قد يدلّ على هويتك.",
            ],
          },
          {
            tag: "p",
            children: [
              "إذا قرأ نظام التصدير إجاباتك بعد سحبها أو حذف حسابك، فلن يدرجها في الملف. وقد يظهر أنك تخطّيت سؤالًا اختياريًا إذا محوت إجابتك عنه. أمّا إذا قرأ النظام إجاباتك قبل السحب أو الحذف، فقد يتضمّنها الملف حتى لو أصبح جاهزًا لاحقًا. وقد تبقى الإجماليات السابقة والملفات الموجودة (القسم 4.4). ويمكن لأي شخص لديه رابط تنزيل صالح استخدامه. ويمكن للمستلمين الاحتفاظ بالنسخ أو مشاركتها، ولا نستطيع استرجاعها (القسم 3.6). وقبل أي إفصاح جديد، نوضّح ما سنشاركه ومع من، ونحصل على الموافقة متى أوجب القانون ذلك.",
            ],
          },
          {
            tag: "h3",
            children: ["الانتقال المزمع إلى AT Protocol"],
          },
          {
            tag: "p",
            children: [
              " قد يتيح انتقال محتمل إلى AT Protocol مشاركة المحتوى العام والأصوات الفردية والمعرّفات مع خدمات مستقلة خارج سيطرة Agora، بما فيها خدمات خارج المنطقة الاقتصادية الأوروبية (EEA). ",
            ],
          },
          {
            tag: "p",
            children: [
              " لم تُحسم ترتيبات المحادثات المقيّدة بعد. وضوابط الوصول ليست تشفيرًا من طرف إلى طرف، ولا تمنع القراء المصرّح لهم من نسخ البيانات. ",
            ],
          },
          {
            tag: "p",
            children: [
              " قبل الانتقال، سنوضّح التغييرات والخيارات ونحدّث هذا الإشعار ونحصل على الموافقة المطلوبة. ولا يجيز ذلك نشر المشاركة المقيّدة القائمة. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["خدمات الأطراف الثالثة"],
          },
          {
            tag: "p",
            children: [
              " يعالج مقدّمو الخدمات المعلومات اللازمة لخدماتهم، بما فيها عناوين الشبكة. وتوضّح إشعاراتهم كيفية معالجتها: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (عالمي) لإثباتات الهوية عديمة المعرفة. وقد يعالج عناوين IP لأغراض الأمن وتشغيل الخدمة. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " تتلقى رقمك الكامل للتحقق عبر SMS ومنع إساءة الاستخدام. وتخزّن Agora تجزئة محمية ومعلومات جزئية عن الرقم والبلد. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " تعالج إشارات الشبكة والمتصفّح لكشف إساءة الاستخدام وتحسين الخدمة. وتعالج خدمات الوكيل والأمن المفعّلة أيضًا حركة البيانات والمحتوى. انظر ",
                  {
                    tag: "a",
                    children: ["ملحق خصوصية Turnstile"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " توفّر خدمات الاستضافة والتخزين والبريد الإلكتروني والتشخيص، عادةً في أيرلندا. يتطلب إرسال البريد الإلكتروني عناوين المستلمين ومحتوى الرسائل. في الولايات المتحدة، يستخدم نموذج Amazon Ergo على منصة Bedrock الردود المختارة لصياغة العبارات المقترحة ومراجعتها، بما في ذلك الردود التي لا يطّلع عليها سوى الميسّرين. وفي الولايات المتحدة أيضًا، يقترح نموذج Mistral Large عبارات أولية عند الطلب. وإذا كان خيار وصف مجموعات الرأي بالذكاء الاصطناعي مفعّلًا في إعدادات المنظّمين، فإنه يُعدّ أسماء المجموعات وملخصاتها ويترجمها. خاصية تسجيل مدخلات Bedrock ومخرجاته بالكامل معطّلة. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " تعالج النص في الولايات المتحدة للترجمة الاختيارية وكشف اللغة الاحتياطي. يُترجم نموذج Mistral Large أوصاف المجموعات أولًا، ويُستعان بخدمة Google عند الحاجة. ولا يمكن تعطيل الكشف الآلي، حتى عند إيقاف الترجمة. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " توفّر تحليلات دون ملفات تعريف ارتباط باستخدام معلومات الصفحات والمعلومات التقنية، لا بيانات الاعتماد أو المسودات. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " تتلقى تشخيصات وإعادات تشغيل مموّهة للتفاعلات تُرسل عند وقوع خطأ عبر إعدادنا في الاتحاد الأوروبي، وتتضمن معلومات المتصفّح والصفحة والمسار والتفاعل والشبكة. ولا يضمن التمويه إخفاء الهوية. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " تتحقق خدمة Reacher المستضافة ذاتيًا لدينا من صلاحية البريد باستخدام عنوانك الكامل، وقد تتصل بخوادم البريد أو مقدّمي خدمات التحقق. وتستبعد طلبات الذكاء الاصطناعي والترجمة معرّفات الحساب والاتصال المرافقة، لكنها لا تزيل المعلومات الكاشفة للهوية داخل النص. ",
            ],
          },
          {
            tag: "h3",
            children: ["ملفات تعريف الارتباط والتحليلات"],
          },
          {
            tag: "p",
            children: [
              " لا نستخدم ملفات تعريف ارتباط للإعلانات أو التتبع عبر المواقع، ولا نبيع البيانات لأغراض الإعلان. ",
            ],
          },
          {
            tag: "p",
            children: [
              " يحتفظ تخزين المتصفّح بالمفاتيح ومعلومات الجلسة والتفضيلات والمسودات حتى مسحها. ولا يرفع الحفظ المحلي المسودات بحد ذاته؛ ويرسل الإرسال أو الاستيراد أو معالجة الذكاء الاصطناعي المطلوبة المدخلات المعنية. ولا يستطيع الحذف من الخادم محو كل نسخة محلية على الأجهزة. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. متى تسري سياسة الخصوصية هذه؟"],
          },
          {
            tag: "p",
            children: [
              " يسري هذا الإشعار عند استخدام موقعنا أو تطبيقاتنا أو التواصل معنا. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. ما البيانات الشخصية التي نعالجها، ولماذا؟"],
          },
          {
            tag: "p",
            children: [
              " نتلقى بيانات منك ومن جهازك ومن المنظّمين وعمليات الاستيراد. ويسرد الجدول الأغراض والأسس القانونية؛ ويوضّح القسم 6 حقوقك. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["ما البيانات الشخصية؟"],
                      },
                      {
                        tag: "th",
                        children: ["لماذا؟"],
                      },
                      {
                        tag: "th",
                        children: ["ما الأساس القانوني؟"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["معرّفات الأجهزة والجلسات"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " معرّفات المفاتيح العامة ومعلومات المتصفّح والجهاز وحالة الجلسة للمصادقة ومنع إساءة الاستخدام. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["المصلحة المشروعة"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["سجلات تذاكر الفعاليات المتوقفة"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " معرّفات تحقق تاريخية وتواريخ وبيانات وصفية؛ لم تعد تُستخدم للوصول أو الأهلية. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["المصلحة المشروعة"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["بيانات المصادقة - رقم الهاتف"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " التحقق من الرقم وتجزئة محمية ومعلومات جزئية عن الرقم والبلد وسجلات مكافحة إساءة الاستخدام للمصادقة. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["المصلحة المشروعة"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "بيانات المصادقة - إثبات عديم المعرفة قائم على جواز السفر (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " معرّف تفرّد مستمد من جواز السفر والجنسية والجنس وإثبات استيفاء الحد العمري للتحقق من الأهلية والملكية، دون تاريخ الميلاد كاملًا. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["المصلحة المشروعة"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["معلومات الحساب"],
                          },
                          " (اسم المستخدم واللغات والتفضيلات والحالة والصلاحيات) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " لإدارة حسابك وتفضيلاتك وصلاحياتك وإشعاراتك. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["موافقتك"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["الإجراءات التي تتخذها"],
                          },
                          " (المحادثات والمقترحات وأصوات الموافقة/عدم الموافقة/التجاوز وخيارات الاستبيانات ومقارنات الأفضل والأسوأ والمقارنات الثنائية pairwise وتوزيع الأرصدة للتصويت التربيعي) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " المحتوى والخيارات والطوابع الزمنية للمشاركة والنتائج. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["موافقتك"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["عنوان IP"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" لحماية الخدمة ومنع الهجمات. "],
                      },
                      {
                        tag: "td",
                        children: ["المصلحة المشروعة"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["بيانات تقنية ذات معرّفات مستعارة"],
                          },
                          " (المعرّفات والأخطاء والأعداد والقياسات الزمنية والسياق التقني) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " للموثوقية والأمن. وقد تتضمن سجلات البنية التحتية ومقدّمي الخدمات أيضًا سياق الشبكة أو الطلبات أو قاعدة البيانات. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["المصلحة المشروعة"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["التواصل"],
                          },
                          " (بيانات الاتصال والرسائل والبلاغات والتواريخ) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " للتواصل معك ومعالجة الطلبات أو البلاغات. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" المصلحة المشروعة في التواصل معك. "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["البيانات الشخصية المذكورة أعلاه."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " للوفاء بالالتزامات القانونية وطلبات السلطات المشروعة. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["التزامنا القانوني."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["البيانات الشخصية المذكورة أعلاه."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " لمنع الاحتيال والرسائل غير المرغوب فيها والنشاط غير المصرّح به. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["التزامنا القانوني."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["البيانات الشخصية المذكورة أعلاه."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["للدفاع عن أنفسنا في الإجراءات القضائية."],
                      },
                      {
                        tag: "td",
                        children: [
                          " المصلحة المشروعة في الدفاع في المطالبات القانونية. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["البيانات الشخصية المذكورة أعلاه."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " لأغراض الاندماج أو الاستحواذ أو الانقسام، بما في ذلك مع أطراف خارج الاتحاد الأوروبي. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " مصلحتنا المشروعة في إبرام معاملات تجارية. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["بيانات ترقية الحساب ودمجه"],
                          },
                          " (محتوى المستخدم والأجهزة والتفضيلات) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" لنقل نشاط الضيف إلى حساب مسجّل. "],
                      },
                      {
                        tag: "td",
                        children: ["موافقتك ومصلحتنا المشروعة."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["المصادقة عبر البريد الإلكتروني"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "العنوان وارتباطه بالحساب والجهاز ورموز التحقق وحالتها وسجلات مكافحة إساءة الاستخدام للمصادقة.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "المصلحة المشروعة في مصادقة الحساب ومنع إساءة الاستخدام.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["معلومات التحليل والترتيب المستنبطة"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "مجموعات الرأي والتفضيلات والنتائج، باستخدام المدخلات الرقمية الفردية: مصفوفات تصويت Polis وخيارات BWS/pairwise وتوزيع أرصدة QV.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "الموافقة على المشاركة والتحليل، مع شرط إضافي للبيانات الحساسة حيثما يلزم. ويتطلب استمرار الاحتفاظ بعد سحب الموافقة سندًا قانونيًا مستقلًا.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "المشاريع والمنظمات والمستندات وعمليات الاستيراد",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "الصلاحيات وجهات الاتصال والملفات والمحتوى للإدارة. وقد تشمل الواردات مقترحات وأصواتًا ومعرّفات مشاركين وطوابع زمنية لأشخاص غير مستخدمين.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "تنفيذ الخدمات المطلوبة؛ والمصالح المشروعة في تشغيل المشاريع وعمليات الاستيراد المصرّح بها، مع مراعاة حقوق الأشخاص المتأثرين وأي شرط قانوني إضافي مطلوب.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "كشف اللغة الآلي والمساعدة الاختيارية بالذكاء الاصطناعي (AI) والترجمة الديناميكية",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "النصوص والمسودات غير المنشورة والمقترحات والملخصات وبيانات المعالجة الوصفية لكشف اللغة والترجمة المطلوبة واقتراحات الذكاء الاصطناعي وأوصافه.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "الأساس القانوني للمحتوى الأصلي؛ وموافقة محدّدة حيثما تلزم للمعالجة الاختيارية.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "تحديثات المحادثات عبر البريد الإلكتروني، حيثما تكون مفعّلة",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "العناوين والتفضيلات واللغة وسجل التسليم وروابط الإجراءات وخيارات الانسحاب والشكاوى للتحديثات المختارة وإدارة التسليم.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "الموافقة حيثما تلزم؛ وإجراءات التفضيلات المطلوبة؛ والمصالح المشروعة في تسليم موثوق وخالٍ من إساءة الاستخدام.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["سجلات الحذف والقضايا المقيّدة"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "الطلبات والتحقق من الملكية والمواعيد النهائية والأدلة المحدودة للقضايا والتنظيف، لأغراض المحو ومنع استعادة البيانات الممحوة.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "طلبك والالتزامات القانونية والمصالح المبرّرة المتعلقة بالأمن أو المطالبات القانونية.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "قد يكشف المحتوى وأنماط التصويت آراء سياسية أو معلومات حساسة أخرى، مما يتطلب شرطًا قانونيًا منطبقًا، بما فيه الموافقة الصريحة حيثما تلزم. تجنّب المعلومات الشخصية غير الضرورية عن نفسك أو الآخرين.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. مع من نشارك بياناتك الشخصية؟"],
          },
          {
            tag: "p",
            children: [" 3.1. بحسب الميزة والصلاحيات، يشمل المتلقون: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["أنت، للوصول إلى الحساب وطلبات الحقوق؛"],
              },
              {
                tag: "li",
                children: [
                  "الزوار، للمعلومات العامة والصادرات المسموح بها الموضّحة أعلاه؛",
                ],
              },
              {
                tag: "li",
                children: [
                  "المنظّمون والموظفون المصرّح لهم، للإدارة والإجابات المقيّدة والتصدير والإشراف. والمنظّمون مسؤولون عن استخدامهم وجمعهم اللاحقين؛",
                ],
              },
              {
                tag: "li",
                children: [
                  "موظفونا ومقدّمو خدماتنا، مع قيود وصول وترتيبات معالجة مناسبة؛ و",
                ],
              },
              {
                tag: "li",
                children: [" السلطات حيثما يكون الإفصاح مطلوبًا قانونًا. "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. تشمل المعالجة خارج المنطقة الاقتصادية الأوروبية (EEA) الذكاء الاصطناعي والترجمة في الولايات المتحدة وخدمات التحقق والأمن العالمية. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. حيثما يلزم، يستند النقل إلى قرارات كفاية الحماية أو الأطر المعتمدة المنطبقة، أو البنود التعاقدية القياسية مع التدابير الأمنية ذات الصلة. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. تواصل مع legal@zkorum.com لمعرفة تفاصيل المتلقين والمواقع وضمانات النقل المنطبقة، بما فيها الضمانات التعاقدية. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. قد نحتفظ بنتائج تجميعية مجهولة الهوية أو نشاركها. ولا تضمن إزالة روابط الحساب وحدها إخفاء الهوية: فالنصوص والأنماط ونتائج المجموعات الصغيرة الكاشفة للهوية تظل بيانات شخصية. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. نصدر تعليمات المحو والتصحيح والتقييد وإخطارات المتلقين المطلوبة، لكن لا نستطيع محو التنزيلات أو المنشورات المستقلة أو نسخ محركات البحث عن بُعد. وقد يحتفظ مقدّمو الخدمات بسجلات لأغراضهم المشروعة الخاصة. ويكشف الرد على منظّم عنوان بريدك ورسالتك له.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. كم من الوقت نحتفظ ببياناتك الشخصية؟"],
          },
          {
            tag: "p",
            children: [
              " 4.1. نحتفظ ببيانات الحساب ما دامت لازمة لأغراض القسم 2. وينهي سحب الموافقة المعالجة القائمة عليها ما لم ينطبق سند قانوني مستقل. ويوضّح القسم 6.7 حذف الحساب. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. فور قبول طلب حذف حسابك، ينتهي وصولك إلى الحساب وتُستبعد مشاركتك من الحسابات المباشرة الجديدة. تُخفى المقترحات الشخصية من العروض الحالية. وقد تحتفظ نقاط التحقق واللقطات المحفوظة بنصوص المقترحات المسموح بعرضها وترجماتها دون اسم المستخدم الخاص بك أو رابط ملفك الشخصي. وتبقى المدخلات الرقمية والنتائج المحفوظة دون تغيير. وتُحدَّث النتائج المفتوحة بصورة غير متزامنة. نحذف حسابك وبيانات الحساب الخاصة نهائيًا من الأنظمة الحية خلال 15 يومًا من قبول الطلب. وقد يبدأ الحذف فورًا ولا يمكن التراجع عنه. ",
            ],
          },
          {
            tag: "p",
            children: [
              "نحتفظ بالمدخلات الرقمية للنتائج المحفوظة إلى أجل غير مسمى لتحليل التصويت وإعادة الحساب، ونزيل روابط الحساب أثناء التنظيف النهائي.",
            ],
          },
          {
            tag: "p",
            children: [
              "يجري التنظيف دون تأخير غير مبرر بمجرد أن تصبح البيانات مؤهلة له. ولا تمدّد تأخيرات التنظيف المهل القانونية.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. المدخلات المحتفظ بها هي المستخدمة في النتائج المحفوظة، لا كل ورقة تصويت أو عملية حساب. ولا يعيد الحذف المعتاد حساب الأرقام المحفوظة؛ وقد تغيّرها تصحيحات أو إعادة تحليل منفصلة. ولا تُعاد كتابة أوصاف الذكاء الاصطناعي التاريخية تلقائيًا؛ وتظل المقتطفات الكاشفة للهوية خاضعة لحقوق المحو. ويزيل المحو المنطبق المخرجات والترجمات المتأثرة أو ينقّحها دون توليد بديل. وتستبعد إعادة الفتح المشاركة المحذوفة أو المفصولة نهائيًا عن الحساب. ويزيل حذف المحادثة أو المشروع النتائج والمدخلات التي يملكها حصريًا. ",
            ],
          },
          {
            tag: "p",
            children: [
              "تُحسب نتائج النشاط المغلق دائمًا من المدخلات المحفوظة عند الإغلاق. وقد يغيّر الإشراف نتيجة الإغلاق على رابط نقطة التحقق نفسه حتى إعادة الفتح، وعندها يثبت ما يشير إليه الرابط. ولإعادة حساب إجماليات الاستبيان لمجموعات الرأي ومقارنات الأفضل والأسوأ والمقارنات الثنائية، قد نحتفظ بخيارات الاستبيان التي تم التحقق منها مرتبطة برقم مشارك خاص بنقطة التحقق. لا تتضمن هذه السجلات نصوصًا حرة ولا تنشر الخيارات الفردية. ينطبق ذلك على اختيارات استبياني المشروع والنشاط. في التصويت التربيعي نحتفظ فقط بالاختيارات المستخدمة في التصنيفات المحددة، ونربطها برقم ورقة اقتراع خاص بحساب الإغلاق هذا. يؤدي سحب الإجابة إلى وقف استخدامها في الحسابات الحية اللاحقة، لكنه لا يمحو الاختيارات المحتفظ بها لحساب الإغلاق. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. تبقى الملفات ما دام مشروعها أو استخدام مشترك صالح آخر يحتاج إليها. وقد تحتوي الصادرات القائمة على محتوى حُذف لاحقًا؛ وتنتهي صلاحية تنزيلها خلال 30 يومًا على الأكثر من إنشائها، دون تمديد. ولا يعيد الحذف المعتاد كتابتها؛ وتعتمد الصادرات الجديدة حالة الحذف الحالية. وتُزال الملفات المنتهية الصلاحية سريعًا. وتتبع طلبات المحو المحدّدة القسم 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. تنتهي صلاحية رموز التحقق ورموز الإجراءات وتُزال. وتبقى سجلات مكافحة إساءة الاستخدام وإخراج بيانات الاعتماد من الخدمة الضرورية لغرضها الوقائي.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. تبقى تفضيلات البريد وخيارات الانسحاب وسجلات التسليم لاحترام الخيارات وحل الإخفاقات. ويبطل حذف الحساب روابطك ويزيل تفاصيل المتلقي غير الضرورية. وتُمسح بيانات أحداث التسليم الخام بعد المعالجة أو حل الإخفاق.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. تخضع سجلات التطبيق وقاعدة البيانات لدينا في CloudWatch لاحتفاظ متجدّد لمدة 180 يومًا؛ وتختلف مدد مقدّمي الخدمات. ولا يمحو حذف الحساب كل سجل. وقد تبقى أدلة الدعم أو الإشراف أو الأمن أو القانون المقيّدة مدة أطول لغرضها المحدّد، لا كأرشيف للحساب كاملًا.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. قد تبقى البيانات الممحوة في نسخ احتياطية مقيّدة لمدة لا تتجاوز 30 يومًا بعد إزالتها من الأنظمة الحية، دون إتاحتها للاستخدام المعتاد. ولا يعيد النسخ أو الاستعادة بدء تلك المدة؛ ويُعاد تطبيق تعليمات الحذف قبل إتاحة البيانات المستعادة.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. عندما تتصفّح كضيف، يبقى السجل في علامة التبويب الحالية. ولا تُضاف هذه الزيارات إلى حسابك عند تسجيل الدخول. أثناء تسجيل الدخول نحفظ معرّفات المشاريع والأنشطة التي تفتحها ووقت آخر زيارة لكل منها لتتمكن من رؤية سجلك على أجهزتك المختلفة. تنتهي صلاحية كل إدخال بعد 30 يومًا من آخر زيارة للمشروع أو النشاط المعني. نستخدم مساهماتك وإجاباتك الحالية على الاستبيانات لإظهار مواضع مشاركتك. عند انتهاء الصلاحية تُحذف الزيارة فقط، ولا تُحذف مساهماتك أو إجاباتك. لحماية خصوصية الأنشطة غير المدرجة، قد نستخدم زياراتك الأخيرة وسجلات مشاركتك لتجنب مشاركة روابط الأنشطة مع أشخاص لم يسبق لهم الوصول إليها.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. كيف نحافظ على أمن بياناتك الشخصية؟"],
          },
          {
            tag: "p",
            children: [
              " نستخدم ضوابط وصول وتشفيرًا ونسخًا احتياطية مقيّدة وتقليلًا للبيانات ومراقبة أمنية بصورة متناسبة. وتستخدم المصادقة رموز التحقق والمفاتيح التشفيرية، لا كلمات مرور حسابات مخزّنة. ولا يمكن لأي خدمة ضمان الأمن المطلق. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. حقوقك المتعلقة ببياناتك الشخصية"],
          },
          {
            tag: "p",
            children: [
              " 6.1. استخدم أدوات الحساب أو تواصل مع legal@zkorum.com، بما في ذلك بشأن بيانات مستوردة عن غير المستخدمين. ونتحقق من الهوية أو الملكية بصورة متناسبة، وليس بالضرورة بوثائق هوية. ",
            ],
          },
          {
            tag: "p",
            children: [" 6.2. بحسب المعالجة والأساس القانوني، لك: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["الحق في الوصول إلى بياناتك"],
              },
              {
                tag: "li",
                children: ["الحق في تعديل بياناتك"],
              },
              {
                tag: "li",
                children: ["الحق في الاعتراض على معالجة بياناتك الشخصية"],
              },
              {
                tag: "li",
                children: ["الحق في تقييد معالجة البيانات"],
              },
              {
                tag: "li",
                children: ["الحق في محو بياناتك"],
              },
              {
                tag: "li",
                children: ["الحق في سحب موافقتك التي سبق أن منحتها"],
              },
              {
                tag: "li",
                children: ["الحق في نقل بياناتك"],
              },
              {
                tag: "li",
                children: [
                  " الحق في تقديم شكاوى إلى سلطة حماية البيانات المختصة. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. نوضّح أي قيد على هذه الحقوق يسمح به القانون أو يفرضه. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. طلبات الحقوق مجانية. ونرد دون تأخير غير مبرر، عادة خلال شهر. وقد يتطلب التعقيد أو كثرة الطلبات شهرين إضافيين كحد أقصى؛ ونوضّح أي تمديد خلال الشهر الأول. وللطلبات غير المستندة بوضوح إلى أساس أو المفرطة، يجب تبرير أي رفض مشروع أو رسم معقول. ولا تبرّر مدد الرد تأخير المحو المطلوب. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. تتيح الأدوات، ضمن صلاحياتك، إدارة المحتوى والتفضيلات وسحب المشاركة المدعومة أو تغييرها، مع مراعاة قواعد الفتح والإغلاق. حذف الحساب وحذف المحتوى إجراءان منفصلان. لإزالة النص من نقاط التحقق المحفوظة أيضًا، أدِر المحتوى قبل حذف الحساب. يحجب حذف المحتوى الصريح النص ونسخه وترجماته ونسبته إلى صاحبه. ولا تتطلب طلبات المحو المنطبقة حذف كل مساهمة يدويًا. ",
            ],
          },
          {
            tag: "p",
            children: [
              "بعد اعتماد نتيجة الإغلاق، إذا كانت الميزة متاحة، يمكنك سحب صوتك على مقترح واحد في رسم خريطة الآراء أو إجابتك عن مقارنة واحدة. أما في التصويت التربيعي فلا يمكنك سحب ورقة التصويت إلا كاملةً. تُستبعد المدخلات المسحوبة من الحسابات الجديدة للنتائج المباشرة دون محو البيانات المحتفظ بها أو تخصيص العروض السابقة. في الأنشطة المفتوحة أو التي أُعيد فتحها، يؤدي سحب إجاباتك عن استبيان النشاط إلى استبعاد أصواتك من نتائج ذلك النشاط. وإذا سحبت إجاباتك عن استبيان المشروع، يسري ذلك على جميع أنشطته المفتوحة أو التي أُعيد فتحها. ولا تتأثر الاستبيانات الأخرى. ",
            ],
          },
          {
            tag: "p",
            children: [
              "بعد اعتماد نتيجة الإغلاق، لا يغيّر سحب المساهمة الأرقام المنشورة. لا يمكنك التصويت مجددًا قبل إعادة الفتح. عند إعادة فتح النشاط تُستبعد المساهمة المسحوبة. وبعد فك الارتباط نهائيًا، لا تستطيع أدوات الحساب استرجاع السجلات الرقمية المفصولة أو تغييرها أو سحبها، ولا يستطيع حساب جديد استعادتها.",
            ],
          },
          {
            tag: "p",
            children: [
              "قبل حذف مشروع، احذف أنشطته المنشورة. عند حذف المشروع، تُحذف أيضًا مسوداته ومستنداته. لا يمكنك التراجع عن أيّ من الإجراءين. لا يمكنك حذف منظمة ما دامت تملك أي مشروع.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. السجلات الأمنية:"],
          },
          {
            tag: "p",
            children: [
              " قد تبقى سجلات محدودة لمكافحة إساءة الاستخدام وبيانات الاعتماد المحظورة والانسحاب وأدلة المحو والأمن والقانون لأغراضها المحدّدة، لا إثباتات مصادقة كاملة أو أسرار تحقق أو نسخة عامة من حسابك المحذوف. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. كيفية حذف حسابك:"],
          },
          {
            tag: "p",
            children: [
              " اطلب الحذف عبر أدوات الحساب. وإذا كنت آخر مسؤول نشط في منظمة، فانقل مسؤولية إدارتها إلى شخص آخر أو احذف المنظمة بإجراء منفصل قبل حذف حسابك. وإذا رفضنا طلبك، ظلّ حسابك نشطًا. ويوضّح القسم 4 ما يُخفى أو يُمحى أو يُحتفظ به. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["عند القبول:"],
                  },
                  " لا يمكن التراجع عن حذف الحساب. وتُلغى الجلسات وتنتهي العضويات في المنظمات، ويتوقف أي إرسال بريد إلكتروني أو عمل خاص لاحق مرتبط بالحساب. وقد تكتمل العمليات التي أُرسلت بالفعل. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["إذا سجّلت من جديد:"],
                  },
                  " يمكنك فورًا استخدام بيانات الاعتماد المؤهلة نفسها، مع الخضوع لإجراءات التحقق المعتادة. وتحصل على حساب جديد دون عضوياتك أو مشاركتك السابقة. ",
                ],
              },
              {
                tag: "li",
                children: [
                  { tag: "strong", children: ["أثناء التنظيف النهائي:"] },
                  " نزيل بيانات الحساب الخاصة والروابط غير الضرورية بالحساب. وقد تظل النتائج المحفوظة تعرض نص المقترح المسموح بعرضه وترجماته الموجودة، من دون اسم المستخدم أو رابط الملف الشخصي. أما إذا حذفت المقترح نفسه، فيظل نصه وترجماته مخفيين في النتائج المحفوظة أيضًا. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "تبقى المنظمات والمشاريع والأنشطة، والجهات المذكورة علنًا فيها وشعاراتها، ومساهمات الآخرين بعد حذف الحساب. وتبقى المقترحات الأولية المملوكة للمشروع دون نسبتها إليك علنًا. ويتطلب حذف هذه الموارد تصريحًا منفصلًا.",
            ],
          },
          {
            tag: "p",
            children: [
              " لا تتطلب طلبات المحو القانونية انتظار التنظيف المقرّر. ولا يعني حذف الحساب التنازل عن حقوقك القانونية في حماية البيانات. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. قدّم الشكوى إلى ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " أو مباشرة إلى سلطة مختصة بحماية البيانات، بما فيها CNIL في فرنسا (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. معلومات مهمة للمقيمين في كاليفورنيا"],
          },
          {
            tag: "p",
            children: [
              " 7.1. بموجب قانون خصوصية المستهلك في كاليفورنيا (CCPA)، فإن الفئات التي جُمعت واستُخدمت وشُوركت خلال الأشهر 12 الماضية هي المبيّنة أعلاه، للأغراض المذكورة. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. لم نبع المعلومات الشخصية مقابل مال أو أي مقابل آخر ذي قيمة. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. يمكنك طلب الوصول والحذف ومعلومات عن ممارساتنا عبر القسم 6. ونتحقق من الطلبات، وقد نطلب إثباتًا بأن الوكيل مفوّض بالتصرف نيابة عنك. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. لن تؤثر ممارسة الحقوق في الأسعار أو جودة الخدمة إلا حيثما يسمح القانون. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. التغييرات على سياسة الخصوصية هذه"],
          },
          {
            tag: "p",
            children: [
              " 8.1. يجوز لنا تغيير سياسة الخصوصية هذه بمبادرة منا في أي وقت. وإذا كانت تغييرات جوهرية في هذه السياسة قد تؤثر في معالجة بياناتك الشخصية، فسنعلمك بها بالطريقة التي نتواصل بها معك عادة (مثل البريد الإلكتروني أو رسالة على المنصة). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. ندعوك إلى قراءة أحدث نسخة من سياسة الخصوصية هذه على موقعنا الإلكتروني (https://agoracitizen.network/). وتبيّن سياسة الخصوصية تاريخ آخر تعديل لها. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. هل لديك أي أسئلة؟"],
          },
          {
            tag: "p",
            children: [
              " تواصل مع مسؤول الخصوصية لدينا: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  es: {
    title: "Política de privacidad",
    automatedTranslationNotice: {
      title: "Traducción automática",
      statement:
        "Esta política de privacidad se ha traducido automáticamente. La versión en inglés es la única versión autorizada y prevalece exclusivamente en caso de discrepancia.",
      viewEnglish: "Ver la versión autorizada en inglés",
      viewTranslation: "Ver traducción",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network está desarrollada por ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS («Agora» o «nosotros») es responsable de los datos personales descritos en este aviso. ",
        ],
      },
      {
        tag: "p",
        children: [
          " Contacto: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". Residentes en California: véase la sección 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "Visibilidad del contenido y registros de participación",
            ],
          },
          {
            tag: "p",
            children: [
              " El contenido publicado y los resultados son generalmente públicos, sujetos a restricciones de acceso. Las conversaciones no listadas pueden seguir siendo accesibles mediante enlace; excluirlas de las búsquedas no las hace confidenciales. ",
            ],
          },
          {
            tag: "p",
            children: [" Puede navegar sin una cuenta. Para participar: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Invitados:"],
                  },
                  " Cuando se permita, participe mediante una cuenta basada en el dispositivo. Perder las claves almacenadas puede impedir el acceso. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Cuentas registradas:"],
                  },
                  " Los métodos de verificación disponibles incluyen: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Dirección de correo electrónico:"],
                          },
                          " Un código de un solo uso acredita la titularidad de la dirección, no la identidad ni la unicidad. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Número de teléfono:"],
                          },
                          " Se verifica mediante un código de un solo uso enviado por SMS ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": Verificación mediante una prueba de conocimiento cero (ZKP) basada en el pasaporte ",
                        ],
                      },
                    ],
                  },
                  " Las conversaciones pueden exigir un método específico. La verificación mediante pasaporte revela información sobre el cumplimiento de los requisitos, no la imagen o el número de su pasaporte, su nombre ni su fotografía. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["Conversión de cuentas:"],
              },
              " La actividad de invitado que cumpla los requisitos puede sustituir las elecciones que haya retirado por completo de su cuenta registrada. Tienen prioridad las elecciones actuales y las respuestas de la cuenta registrada, que se conservan tal como están, aunque estén incompletas. El historial guardado se mantiene por separado. La fusión cierra definitivamente la cuenta de invitado. Eliminamos de los sistemas en producción los datos privados restantes de la cuenta de invitado en un plazo máximo de 15 días desde la fusión, salvo las excepciones de conservación indicadas más adelante. No se pueden fusionar dos cuentas registradas. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Su nombre de usuario, elegido o generado, puede aparecer con el contenido publicado; no tiene por qué ser su nombre real. ",
            ],
          },
          {
            tag: "h3",
            children: ["¿Quién puede ver su información?"],
          },
          {
            tag: "p",
            children: [
              " El acceso depende de la actividad y de los permisos: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "El contenido publicado, los resultados, los nombres de usuario y los contactos de proyectos u organizaciones pueden ser públicos, copiarse o indexarse.",
                ],
              },
              {
                tag: "li",
                children: [
                  "Los datos de autenticación, las claves privadas y los ajustes de cuenta no se publican.",
                ],
              },
              {
                tag: "li",
                children: [
                  " La participación permanece vinculada a la cuenta hasta su desvinculación. Los participantes pueden consultar sus propias asignaciones QV; conservar los datos de entrada QV no publica las papeletas individuales ni permite exportarlas. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " El personal autorizado de Agora revisa denuncias, cuentas denunciantes, contenidos pertinentes, traducciones, imágenes, enlaces y decisiones de moderación. Solo para proposiciones y respuestas publicadas, incluidas las de organizadores, los facilitadores reciben el motivo y la explicación, nunca datos de la cuenta denunciante ni el estado de revisión de Agora. Evite identificarse. Sin acceso, escriba a legal@zkorum.com. Para nuevas denuncias solemos conservar pruebas y explicaciones 180 días tras el cierre de la revisión y registros de auditoría limitados durante 12 meses tras el cierre o hasta que finalicen las restricciones, si es posterior. Las obligaciones legales o investigaciones documentadas pueden ampliar estos plazos. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "¿Qué información sobre mi participación se puede descargar?",
            ],
          },
          {
            tag: "p",
            children: [
              "Puede solicitar un libro de Excel (XLSX) o un archivo ZIP con tablas Parquet para su análisis. Se aplican las mismas reglas de privacidad a ambos formatos. Lo que puede descargar depende de sus permisos.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: [
                      "Cualquier persona con acceso a la conversación. ",
                    ],
                  },
                  "Si la exportación está habilitada, los usuarios registrados y los invitados con una cuenta vinculada al dispositivo pueden descargar los enunciados visibles y sus fechas de publicación, aunque no hayan participado. El archivo incluye los totales de votos y los resultados de grupos de opinión y encuestas que estén disponibles en el informe. En los resultados públicos de las encuestas pueden ocultarse los recuentos pequeños. El archivo público no indica los nombres de usuario de los participantes, sus votos o respuestas individuales ni quién pertenece a cada grupo.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Organizadores con permisos de propietario. "],
                  },
                  "Si un informe de Mapeo contabiliza su voto, los organizadores pueden vincular su nombre de usuario con sus enunciados, grupos de opinión y respuestas a encuestas, incluido el texto opcional. Las respuestas del proyecto se reutilizan en todas sus actividades y se incluyen en las exportaciones individuales una vez que se registra que completó la encuesta del proyecto. Las respuestas de la actividad pueden aparecer aunque no haya terminado esa encuesta. Los desgloses públicos nunca muestran su texto. ",
                  "Los organizadores ven las opciones elegidas, las preguntas omitidas y los recuentos pequeños. También ven si se registró que completó la encuesta, incluso después de borrar las respuestas. Si continúa sin responder a una pregunta opcional, esta se registra como omitida. Si vuelve atrás o cierra la encuesta, la respuesta actual no cambia. Los organizadores pueden solicitar los votos contabilizados con el enunciado, la opción elegida (de acuerdo, en desacuerdo o con dudas) y la fecha y hora del voto, si están disponibles.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Un mismo número de participante vincula sus registros dentro de una exportación. Incluso en una exportación pública, alguien podría relacionar un enunciado y su marca de tiempo con su nombre de usuario en Agora. No exportamos sus datos de acceso ni de verificación, pero alguien podría reconocerle por lo que escriba.",
            ],
          },
          {
            tag: "p",
            children: [
              "Las exportaciones que lean sus respuestas después de que las retire o elimine su cuenta las excluirán. Si borra una respuesta opcional, la pregunta puede figurar como omitida. Las exportaciones que ya hayan leído sus respuestas aún pueden incluirlas, aunque el archivo se genere más tarde. Los totales anteriores y los archivos existentes pueden conservarse (sección 4.4). Cualquiera que tenga un enlace de descarga válido puede usarlo. Los destinatarios pueden conservar o compartir copias que no podemos recuperar (sección 3.6). Antes de cualquier nueva comunicación de datos, explicamos qué compartiremos y con quién, y obtenemos su consentimiento cuando la ley lo exige.",
            ],
          },
          {
            tag: "h3",
            children: ["Migración prevista a AT Protocol"],
          },
          {
            tag: "p",
            children: [
              " Una posible migración a AT Protocol podría compartir contenido público, votos individuales e identificadores con servicios independientes fuera del control de Agora, incluso fuera del EEE. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Las modalidades para conversaciones restringidas aún no se han decidido. Los controles de acceso no son cifrado de extremo a extremo y no impiden que los lectores autorizados copien datos. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Antes de la migración, explicaremos los cambios y las opciones, actualizaremos este aviso y obtendremos el consentimiento necesario. Esto no autoriza a publicar la participación restringida existente. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["Servicios de terceros"],
          },
          {
            tag: "p",
            children: [
              " Los proveedores tratan la información necesaria para sus servicios, incluidas las direcciones de red. Sus avisos explican ese tratamiento: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (de alcance mundial) para pruebas de identidad de conocimiento cero. Puede tratar direcciones IP por motivos de seguridad y funcionamiento del servicio. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " recibe su número completo para la verificación por SMS y la prevención de abusos. Agora almacena un hash protegido e información parcial del número y del país. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " trata señales de red y navegador para detectar abusos y mejorar el servicio. Los servicios de proxy y seguridad habilitados también gestionan tráfico y contenido. Véase el ",
                  {
                    tag: "a",
                    children: ["Anexo de privacidad de Turnstile"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " ofrece servicios de alojamiento, almacenamiento, correo electrónico y diagnóstico, generalmente en Irlanda. El envío de correo requiere las direcciones de los destinatarios y el contenido de los mensajes. En Estados Unidos, Amazon Ergo utiliza en Bedrock las respuestas seleccionadas, incluidas las que solo pueden ver los facilitadores, para redactar y comprobar las afirmaciones propuestas. También en Estados Unidos, Mistral Large sugiere afirmaciones iniciales a petición del usuario. Si los organizadores tienen activadas las descripciones con IA, genera y traduce los nombres y resúmenes de los grupos de opinión. El registro completo de entradas y salidas de Bedrock está desactivado. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " trata texto en Estados Unidos para la traducción opcional y como alternativa para detectar el idioma. Para traducir las descripciones de los grupos se recurre primero a Mistral Large y, si hace falta, a Google. La detección automática no puede desactivarse, ni siquiera cuando la traducción está desactivada. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " proporciona analítica sin cookies a partir de información de páginas y datos técnicos, no de credenciales ni borradores. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " recibe diagnósticos y reproducciones de interacciones enmascaradas, activadas por errores, mediante nuestra configuración en la UE, con información del navegador, páginas, rutas, interacciones y red. El enmascaramiento no garantiza el anonimato. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Nuestro Reacher autoalojado comprueba la validez de su correo utilizando la dirección completa y puede contactar con servidores de correo o proveedores de validación. Las solicitudes de IA y traducción omiten los identificadores de cuenta y contacto que acompañan al texto, pero no eliminan la información identificativa contenida en él. ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookies y analítica"],
          },
          {
            tag: "p",
            children: [
              " No utilizamos cookies publicitarias ni de seguimiento entre sitios, ni vendemos datos con fines publicitarios. ",
            ],
          },
          {
            tag: "p",
            children: [
              " El almacenamiento del navegador conserva claves, información de sesión, preferencias y borradores hasta que se borren. Guardar localmente no sube por sí mismo los borradores; enviarlos, importarlos o solicitar su tratamiento mediante IA transmite los datos pertinentes. La eliminación del servidor no puede borrar todas las copias locales de los dispositivos. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. ¿Cuándo se aplica esta política de privacidad?"],
          },
          {
            tag: "p",
            children: [
              " Este aviso se aplica cuando utiliza nuestro sitio web o nuestras aplicaciones, o se pone en contacto con nosotros. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. ¿Qué datos personales tratamos y por qué?"],
          },
          {
            tag: "p",
            children: [
              " Recibimos datos de usted, de su dispositivo y de organizadores o importaciones. La tabla enumera las finalidades y bases jurídicas; la sección 6 explica sus derechos. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["¿Qué datos personales?"],
                      },
                      {
                        tag: "th",
                        children: ["¿Por qué?"],
                      },
                      {
                        tag: "th",
                        children: ["¿Base jurídica?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Identificadores de dispositivo y sesiones",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Identificadores de clave pública, información del navegador y dispositivo y estado de sesión para autenticación y prevención de abusos. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Interés legítimo"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Registros de entradas de eventos retirados",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Identificadores históricos de verificación, fechas y metadatos; ya no se utilizan para el acceso ni para determinar el cumplimiento de requisitos. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Interés legítimo"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Datos de autenticación: número de teléfono",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Verificación del número, hash protegido, información parcial del número y del país y registros contra el abuso para la autenticación. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Interés legítimo"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Datos de autenticación: prueba de conocimiento cero basada en el pasaporte (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Identificador de unicidad derivado del pasaporte, nacionalidad, sexo y prueba de umbral de edad para comprobar requisitos y titularidad, sin la fecha de nacimiento completa. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Interés legítimo"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Información de la cuenta"],
                          },
                          " (Nombre de usuario, idiomas, preferencias, estado y permisos) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para gestionar su cuenta, preferencias, permisos y notificaciones. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Su consentimiento"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Acciones que realiza"],
                          },
                          " (Conversaciones, proposiciones, votos de acuerdo, desacuerdo o abstención, elecciones en encuestas, comparaciones de mejor/peor opción y pairwise, y asignaciones de créditos para votación cuadrática) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Contenido, elecciones y marcas de tiempo para la participación y los resultados. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Su consentimiento"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Dirección IP"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para proteger el servicio y prevenir ataques. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Interés legítimo"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Datos técnicos seudónimos"],
                          },
                          " (Identificadores, errores, recuentos, tiempos y contexto técnico) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para la fiabilidad y la seguridad. Los registros de infraestructura y proveedores también pueden contener contexto de red, solicitudes o bases de datos. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Interés legítimo"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Comunicación"],
                          },
                          " (Datos de contacto, mensajes, denuncias y fechas) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para comunicarnos con usted y gestionar solicitudes o denuncias. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Interés legítimo en comunicarnos con usted. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Los datos personales mencionados anteriormente.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para cumplir obligaciones legales y solicitudes lícitas de las autoridades. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Nuestra obligación legal."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Los datos personales mencionados anteriormente.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para prevenir el fraude, los mensajes no deseados y la actividad no autorizada. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Nuestra obligación legal."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Los datos personales mencionados anteriormente.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Para defendernos en procedimientos judiciales.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Interés legítimo en defendernos frente a reclamaciones legales. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Los datos personales mencionados anteriormente.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para una fusión, adquisición o escisión, incluso con partes de fuera de la UE. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Interés legítimo en operaciones empresariales. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Datos de conversión o fusión de cuentas",
                            ],
                          },
                          " (Contenido del usuario, dispositivos y preferencias) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Para transferir la actividad de invitado a una cuenta registrada. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Su consentimiento y nuestro interés legítimo.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Autenticación por correo electrónico"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Dirección, asociación con la cuenta o dispositivo, códigos y estado de verificación y registros contra el abuso para la autenticación.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Interés legítimo en la autenticación de cuentas y la prevención de abusos.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Información derivada de análisis y clasificación",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Grupos de opinión, preferencias y resultados a partir de datos numéricos individuales: matrices de votos Polis, elecciones BWS/pairwise y asignaciones de créditos QV.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Consentimiento para la participación y el análisis, con una condición adicional para datos sensibles cuando sea necesaria. La conservación tras retirar el consentimiento requiere un fundamento jurídico independiente.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Proyectos, organizaciones, documentos e importaciones",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Permisos, contactos, archivos y contenido para la administración. Las importaciones pueden incluir proposiciones, votos, identificadores de participantes y marcas de tiempo de personas no usuarias.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Servicios solicitados e intereses legítimos en proyectos e importaciones autorizados, respetando los derechos de las personas afectadas y las condiciones jurídicas adicionales exigibles.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Detección automática de idioma, asistencia opcional mediante IA y traducción dinámica",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Texto, borradores no publicados, proposiciones o resúmenes y metadatos de tratamiento para detectar el idioma, realizar traducciones solicitadas y generar sugerencias o descripciones mediante IA.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "La base jurídica del contenido subyacente; consentimiento específico cuando sea necesario para el tratamiento opcional.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Actualizaciones por correo electrónico de conversaciones, cuando estén habilitadas",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Direcciones, preferencias, idioma, historial de entrega, enlaces de acción y bajas o quejas para las actualizaciones elegidas y la gestión de entregas.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Consentimiento cuando sea necesario; acciones solicitadas sobre preferencias; intereses legítimos en una entrega fiable y sin abusos.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Registros de eliminación y expedientes restringidos",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Solicitudes, comprobaciones de titularidad, plazos y pruebas limitadas de expedientes y limpieza para la supresión y para impedir que se restauren los datos suprimidos.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Su solicitud, obligaciones legales e intereses justificados de seguridad o defensa de reclamaciones legales.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "El contenido y los patrones de votación pueden revelar opiniones políticas u otra información sensible y requieren una condición jurídica aplicable, incluido el consentimiento explícito cuando sea necesario. Evite información personal innecesaria sobre usted u otras personas.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. ¿Con quién compartimos sus datos personales?"],
          },
          {
            tag: "p",
            children: [
              " 3.1. Según la función y los permisos, los destinatarios incluyen: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Usted, para el acceso a la cuenta y las solicitudes de ejercicio de derechos;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Los visitantes, para la información pública y las exportaciones permitidas descritas anteriormente;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Los organizadores y el personal autorizados, para la administración, respuestas restringidas, exportaciones y moderación. Los organizadores son responsables del uso y la recopilación posteriores que realicen;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Nuestro personal y proveedores, con las restricciones de acceso y los acuerdos de encargo del tratamiento adecuados; y",
                ],
              },
              {
                tag: "li",
                children: [
                  " Las autoridades cuando la comunicación sea legalmente obligatoria. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. El tratamiento fuera del EEE incluye servicios de IA y traducción en Estados Unidos y servicios mundiales de verificación y seguridad. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. Cuando sea necesario, las transferencias se basan en decisiones de adecuación o marcos aprobados aplicables, o en cláusulas contractuales tipo con las medidas de seguridad pertinentes. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. Contacte con legal@zkorum.com para obtener detalles sobre destinatarios y ubicaciones e información sobre las garantías de transferencia aplicables, incluidas las contractuales. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. Podemos conservar o compartir agregados anónimos. Eliminar los vínculos con la cuenta no garantiza por sí solo el anonimato: el texto identificativo, los patrones y los resultados de grupos pequeños siguen siendo datos personales. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. Damos las instrucciones de supresión, rectificación o limitación y las notificaciones a destinatarios exigidas, pero no podemos borrar a distancia descargas, publicaciones o copias de buscadores independientes. Los proveedores pueden conservar registros para sus propias finalidades lícitas. Responder a un organizador comparte su dirección de correo y su mensaje.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: [
              "4. ¿Durante cuánto tiempo conservamos sus datos personales?",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.1. Conservamos los datos de cuenta mientras sean necesarios para las finalidades de la sección 2. Retirar el consentimiento pone fin al tratamiento basado en él, salvo que se aplique un fundamento jurídico independiente. La sección 6.7 explica la eliminación de cuentas. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. En cuanto se acepta la solicitud de eliminación de la cuenta, se pierde el acceso y la participación deja de tenerse en cuenta en los nuevos cálculos en vivo. Las proposiciones personales se ocultan en las vistas actuales. Los puntos de control y las instantáneas que se conservan pueden incluir el texto permitido de las proposiciones y sus traducciones, sin el nombre de usuario del autor ni un enlace a su perfil. Los datos numéricos de entrada y los resultados guardados no cambian. Los resultados abiertos se actualizan de forma asíncrona. Eliminamos definitivamente de los sistemas en producción la cuenta y sus datos privados en un plazo máximo de 15 días desde la aceptación de la solicitud. La eliminación puede comenzar de inmediato y no se puede deshacer. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Conservamos indefinidamente los datos numéricos de entrada de los resultados guardados para analizar las votaciones y recalcular los resultados, eliminando los vínculos con la cuenta durante la limpieza permanente.",
            ],
          },
          {
            tag: "p",
            children: [
              "La limpieza se realiza sin dilación indebida una vez que los datos pueden eliminarse de forma permanente. Los retrasos en la limpieza no amplían los plazos legales.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. Los datos de entrada conservados son los utilizados en resultados guardados, no todas las papeletas ni todos los cálculos. La eliminación ordinaria no recalcula las cifras guardadas; las correcciones o los nuevos análisis independientes pueden modificarlas. Las descripciones históricas de IA no se reescriben automáticamente; los fragmentos identificativos siguen sujetos al derecho de supresión. Cuando procede la supresión, se elimina u oculta la información afectada en el resultado y sus traducciones sin generar un sustituto. La reapertura excluye la participación eliminada o desvinculada permanentemente. Eliminar una conversación o un proyecto elimina sus resultados y datos de entrada de propiedad exclusiva. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Los resultados de una actividad cerrada siempre se calculan con los datos conservados al cierre. La moderación puede cambiar el resultado del cierre bajo el mismo enlace; al reabrirse la conversación, ese enlace queda fijo. Para recalcular los totales de las encuestas por grupo de opinión, en las comparaciones de mejor y peor opción y en las comparaciones por pares, podemos conservar las opciones validadas de la encuesta asociadas a un número de participante propio del punto de control. Esos registros no contienen texto libre ni publican opciones individuales. Esto se aplica a las encuestas del proyecto y de la actividad. En la votación cuadrática conservamos solo las opciones utilizadas por las clasificaciones configuradas, asociadas a un número de papeleta propio de ese cálculo de cierre. Retirar una respuesta impide usarla en futuros cálculos en vivo, pero no borra las opciones conservadas para ese cierre. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. Los archivos permanecen mientras los necesite su proyecto u otro uso compartido válido. Las exportaciones existentes pueden contener contenido eliminado posteriormente; las descargas caducan como máximo 30 días después de su generación, sin prórroga. La eliminación ordinaria no las reescribe; las nuevas exportaciones utilizan el estado de eliminación actual. Los archivos caducados se limpian con prontitud. Las solicitudes específicas de supresión se rigen por la sección 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. Los códigos de verificación y los tokens de acción caducan y se limpian. Los registros necesarios contra el abuso y de retirada de credenciales se conservan para su finalidad protectora.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. Las preferencias de correo, bajas y registros de entrega se conservan para respetar sus elecciones y resolver fallos. Eliminar la cuenta invalida sus enlaces y elimina los datos innecesarios del destinatario. Los datos brutos de eventos de entrega se borran tras su tratamiento o la resolución del fallo.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. Nuestros registros de aplicaciones y bases de datos en CloudWatch tienen una conservación móvil de 180 días; la conservación de los proveedores varía. Eliminar la cuenta no borra todos los registros. Las pruebas restringidas de soporte, moderación, seguridad o asuntos jurídicos pueden conservarse más tiempo para su finalidad específica, no como archivo de toda la cuenta.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. Los datos suprimidos pueden permanecer en copias de seguridad restringidas un máximo de 30 días después de su eliminación de los sistemas en producción, sin estar disponibles para el uso ordinario. Las copias o restauraciones no reinician ese plazo; las instrucciones de eliminación se reaplican antes de exponer los datos restaurados.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. Como visitante, tu historial se queda en la pestaña actual. Al iniciar sesión, esas visitas no se añaden a tu cuenta. Mientras tengas la sesión iniciada, guardamos los identificadores de los proyectos y actividades que abres y la hora de tu última visita a cada uno para que puedas consultar el historial en todos tus dispositivos. Cada entrada caduca 30 días después de la última visita a ese proyecto o actividad. Usamos tus contribuciones y respuestas a encuestas existentes para mostrar dónde participaste. Al caducar la entrada se elimina la visita, no tus contribuciones ni respuestas. Para proteger la privacidad de las actividades no listadas, podemos usar tus visitas recientes y registros de participación para evitar compartir enlaces con personas que no hayan accedido antes a esas actividades.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. ¿Cómo protegemos sus datos personales?"],
          },
          {
            tag: "p",
            children: [
              " Utilizamos controles de acceso proporcionados, cifrado, copias de seguridad restringidas, minimización de datos y supervisión de seguridad. La autenticación utiliza códigos de verificación y claves criptográficas, no contraseñas de cuenta almacenadas. Ningún servicio puede garantizar una seguridad absoluta. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. Sus derechos en relación con sus datos personales"],
          },
          {
            tag: "p",
            children: [
              " 6.1. Utilice los controles de cuenta o contacte con legal@zkorum.com, también para datos importados sobre personas no usuarias. Verificamos la identidad o titularidad de forma proporcionada, no necesariamente mediante documentos de identidad. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. Según el tratamiento y la base jurídica, tiene los siguientes derechos: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["derecho de acceso a sus datos"],
              },
              {
                tag: "li",
                children: ["derecho de rectificación de sus datos"],
              },
              {
                tag: "li",
                children: [
                  "derecho de oposición al tratamiento de sus datos personales",
                ],
              },
              {
                tag: "li",
                children: ["derecho a la limitación del tratamiento de datos"],
              },
              {
                tag: "li",
                children: ["derecho de supresión de sus datos"],
              },
              {
                tag: "li",
                children: [
                  "derecho a retirar el consentimiento prestado anteriormente",
                ],
              },
              {
                tag: "li",
                children: ["derecho a la portabilidad de sus datos"],
              },
              {
                tag: "li",
                children: [
                  " derecho a presentar reclamaciones ante la autoridad competente de protección de datos. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. Explicamos cualquier limitación de estos derechos permitida o exigida por la ley. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. Las solicitudes de ejercicio de derechos son gratuitas. Respondemos sin dilación indebida, normalmente en un mes. La complejidad o el número de solicitudes puede requerir hasta dos meses adicionales; explicamos cualquier prórroga durante el primer mes. Ante solicitudes manifiestamente infundadas o excesivas, debemos justificar cualquier negativa lícita o canon razonable. Los plazos de respuesta no justifican retrasar una supresión exigible. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. Dentro de sus permisos, los controles permiten gestionar contenido y preferencias y retirar o modificar la participación admitida, según las reglas de apertura o cierre. Eliminar la cuenta y eliminar contenido son acciones distintas. Para retirar el texto también de los puntos de control conservados, gestione el contenido antes de eliminar la cuenta. La eliminación explícita de contenido suprime texto, versiones, traducciones y atribución. Las solicitudes de supresión aplicables no requieren eliminar manualmente cada contribución. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Una vez finalizado el cálculo de cierre, si se admite la retirada, podrá retirar votos individuales de Mapeo, respuestas a comparaciones o una papeleta completa de votación cuadrática. Los nuevos cálculos en directo excluirán lo retirado sin borrar los datos conservados ni la personalización histórica. En las actividades abiertas o reabiertas, si retira sus respuestas a la encuesta de una actividad, sus votos dejarán de contar en esa actividad. Si retira las respuestas a la encuesta del proyecto, esto se aplica a todas sus actividades abiertas o reabiertas. Las demás encuestas no se verán afectadas. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Una vez finalizado el cálculo de cierre, retirar una contribución no cambia las cifras publicadas. No podrá volver a votar hasta la reapertura. Si se reabre la actividad, se excluye la contribución retirada. Tras la desvinculación permanente, los controles de cuenta no pueden recuperar, modificar ni retirar los registros numéricos desvinculados, y una nueva cuenta tampoco puede reclamarlos.",
            ],
          },
          {
            tag: "p",
            children: [
              "Antes de eliminar un proyecto, elimina sus actividades publicadas. Al eliminar el proyecto, también se eliminan sus borradores y documentos. No puedes deshacer ninguna de estas acciones. Solo puedes eliminar una organización cuando ya no sea propietaria de ningún proyecto.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. Registros de seguridad:"],
          },
          {
            tag: "p",
            children: [
              " Pueden conservarse registros limitados contra el abuso, de credenciales bloqueadas y bajas, y pruebas de supresión, seguridad o asuntos jurídicos para sus finalidades específicas; no pruebas completas de autenticación, secretos de verificación ni una copia general de su cuenta eliminada. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. Cómo eliminar su cuenta:"],
          },
          {
            tag: "p",
            children: [
              " Solicite la eliminación mediante los controles de cuenta. Si es la única persona que sigue activa como administradora de una organización, transfiera la administración o elimine la organización por separado antes de eliminar su cuenta. Si rechazamos su solicitud, su cuenta permanece activa. La sección 4 explica qué se oculta, suprime o conserva. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Al aceptarse:"],
                  },
                  " La eliminación de la cuenta no se puede deshacer. Se revocan las sesiones, deja de formar parte de las organizaciones a las que pertenecía y se detienen los nuevos envíos de correo y trabajos privados vinculados a la cuenta. Las operaciones que ya se hayan puesto en marcha pueden completarse. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Si vuelve a registrarse:"],
                  },
                  " Puede usar de inmediato la misma credencial admitida, previa verificación habitual. Obtendrá una cuenta nueva sin su pertenencia anterior a organizaciones ni su participación previa. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Durante la limpieza permanente:"],
                  },
                  " Eliminamos los datos privados de la cuenta y los vínculos innecesarios con ella. Los resultados guardados aún pueden mostrar el texto permitido de sus proposiciones y las traducciones existentes, sin su nombre de usuario ni enlace a su perfil. Si eliminó la proposición en sí, su texto y sus traducciones permanecen ocultos también en los resultados guardados. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Las organizaciones, los proyectos y las actividades, junto con sus créditos públicos y logotipos, y las contribuciones de otras personas se conservan tras eliminar la cuenta. Las proposiciones iniciales que pertenecen al proyecto se conservan sin que se le atribuyan públicamente. Eliminar estos recursos requiere una autorización separada.",
            ],
          },
          {
            tag: "p",
            children: [
              " Las solicitudes legales de supresión no exigen esperar a la limpieza programada. Eliminar la cuenta no supone renunciar a los derechos legales de protección de datos. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. Presente una reclamación en ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " o directamente ante una autoridad competente de protección de datos, incluida la CNIL francesa (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "7. Información importante para residentes de California",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.1. Conforme a la Ley de Privacidad del Consumidor de California (CCPA), las categorías recopiladas, utilizadas y compartidas en los últimos 12 meses son las descritas anteriormente, para las finalidades indicadas. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. No hemos vendido información personal a cambio de dinero ni de otra contraprestación de valor. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. Puede solicitar acceso, supresión e información sobre nuestras prácticas mediante la sección 6. Verificamos las solicitudes y podemos exigir pruebas de la autorización de un representante para actuar en su nombre. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. Ejercer sus derechos no afectará a los precios ni a la calidad del servicio, salvo cuando la ley lo permita. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. Cambios en esta política de privacidad"],
          },
          {
            tag: "p",
            children: [
              " 8.1. Podemos modificar esta política de privacidad por iniciativa propia en cualquier momento. Si los cambios sustanciales de esta política de privacidad pueden afectar al tratamiento de sus datos personales, se los comunicaremos por los medios que utilizamos habitualmente para comunicarnos con usted (por ejemplo, por correo electrónico o mediante un mensaje en la plataforma). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. Le invitamos a consultar la versión más reciente de esta política de privacidad en nuestro sitio web (https://agoracitizen.network/). La política de privacidad indica la fecha de su última modificación. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. ¿Tiene alguna pregunta?"],
          },
          {
            tag: "p",
            children: [
              " Contacte con nuestro responsable de privacidad: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  fa: {
    title: "سیاست حریم خصوصی",
    automatedTranslationNotice: {
      title: "ترجمهٔ خودکار",
      statement:
        "این سیاست حریم خصوصی به‌صورت خودکار ترجمه شده است. نسخهٔ انگلیسی تنها نسخهٔ معتبر است و در صورت هرگونه مغایرت، منحصراً همان نسخه ملاک خواهد بود.",
      viewEnglish: "مشاهدهٔ نسخهٔ انگلیسی معتبر",
      viewTranslation: "مشاهدهٔ ترجمه",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network توسط شرکت ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          " توسعه می‌یابد. ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS («Agora» یا «ما») مسئول داده‌های شخصی شرح‌داده‌شده در این اطلاعیه است. ",
        ],
      },
      {
        tag: "p",
        children: [
          " تماس: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". ساکنان کالیفرنیا: بخش 7 را ببینید. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["نمایانی محتوا و سوابق مشارکت"],
          },
          {
            tag: "p",
            children: [
              " محتوا و نتایج منتشرشده عموماً عمومی‌اند، مگر آنکه محدودیت دسترسی داشته باشند. گفت‌وگوهای فهرست‌نشده ممکن است با پیوند همچنان در دسترس باشند؛ حذف از جست‌وجو آن‌ها را محرمانه نمی‌کند. ",
            ],
          },
          {
            tag: "p",
            children: [" بدون حساب می‌توانید مرور کنید. برای مشارکت: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["مهمانان:"],
                  },
                  " در صورت مجاز بودن، با حساب مبتنی بر دستگاه مشارکت کنید. از دست رفتن کلیدهای ذخیره‌شدهٔ آن ممکن است مانع دسترسی شود. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["حساب‌های ثبت‌شده:"],
                  },
                  " روش‌های تأیید موجود عبارت‌اند از: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["نشانی ایمیل:"],
                          },
                          " کد یک‌بارمصرف مالکیت نشانی را اثبات می‌کند، نه هویت یا یکتایی شخص را. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["شمارهٔ تلفن:"],
                          },
                          " با کد یک‌بارمصرف ارسالی از طریق پیامک تأیید می‌شود ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": تأیید مبتنی بر گذرنامه با اثبات دانش صفر (ZKP) ",
                        ],
                      },
                    ],
                  },
                  " گفت‌وگوها ممکن است روش خاصی را الزامی کنند. تأیید گذرنامه اطلاعات واجد شرایط بودن را آشکار می‌کند، نه تصویر یا شمارهٔ گذرنامه، نام یا عکس شما را. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["ارتقای حساب:"],
              },
              " مشارکت‌های واجد شرایط شما در حالت مهمان می‌توانند جایگزین انتخاب‌هایی شوند که در حساب ثبت‌شدهٔ خود به‌طور کامل پس گرفته‌اید. در صورت تداخل، انتخاب‌های فعلی حساب ثبت‌شده و کل هر پاسخ آن، حتی اگر ناتمام باشد، اولویت دارند. سابقهٔ ذخیره‌شده جدا می‌ماند. با ادغام، حساب مهمان برای همیشه بسته می‌شود. به‌جز موارد استثنایی نگهداری داده‌ها که در ادامه آمده‌اند، داده‌های خصوصی باقی‌ماندهٔ حساب مهمان را حداکثر ظرف 15 روز پس از ادغام از سامانه‌های عملیاتی حذف می‌کنیم. ادغام دو حساب ثبت‌شده امکان‌پذیر نیست. ",
            ],
          },
          {
            tag: "p",
            children: [
              " نام کاربری انتخابی یا تولیدشدهٔ شما ممکن است همراه محتوای منتشرشده نمایش داده شود؛ لازم نیست نام واقعی شما باشد. ",
            ],
          },
          {
            tag: "h3",
            children: ["چه کسانی می‌توانند اطلاعات شما را ببینند؟"],
          },
          {
            tag: "p",
            children: [" دسترسی به فعالیت و مجوزها بستگی دارد: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "محتوا و نتایج منتشرشده، نام‌های کاربری و اطلاعات تماس پروژه‌ها/سازمان‌ها ممکن است عمومی باشند، کپی شوند یا نمایه‌سازی شوند.",
                ],
              },
              {
                tag: "li",
                children: [
                  "جزئیات احراز هویت، کلیدهای خصوصی و تنظیمات حساب منتشر نمی‌شوند.",
                ],
              },
              {
                tag: "li",
                children: [
                  " مشارکت تا زمان قطع پیوند به حساب مرتبط است. مشارکت‌کنندگان می‌توانند تخصیص‌های QV خود را بازیابی کنند؛ نگهداری ورودی‌های QV به معنای انتشار برگه‌های رأی فردی یا امکان خروجی‌گیری از آن‌ها نیست. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " کارکنان مجاز Agora گزارش‌ها، حساب گزارش‌دهنده، محتوای مرتبط، ترجمه‌ها، تصاویر، پیوندها و تصمیم‌های نظارتی را بررسی می‌کنند. تنها برای گزاره‌ها و پاسخ‌های منتشرشده، از جمله مطالب برگزارکنندگان، تسهیلگران دلیل و توضیح را دریافت می‌کنند، نه اطلاعات حساب گزارش‌دهنده یا وضعیت بررسی Agora را. هویت خود را فاش نکنید. اگر نمی‌توانید وارد شوید به legal@zkorum.com بنویسید. برای گزارش‌های تازه معمولاً شواهد و توضیحات تا 180 روز پس از پایان بررسی و سوابق محدود حسابرسی تا 12 ماه پس از آن یا پایان محدودیت، هرکدام دیرتر باشد، نگهداری می‌شوند. الزامات مستند قانونی یا تحقیقات می‌توانند این مدت‌ها را تمدید کنند. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "دیگران چه اطلاعاتی دربارهٔ مشارکت من می‌توانند دریافت کنند؟",
            ],
          },
          {
            tag: "p",
            children: [
              "می‌توانید یک فایل اکسل (XLSX) یا یک فایل ZIP حاوی جدول‌های Parquet برای تحلیل درخواست کنید. هر دو قالب تابع مقررات یکسانی برای حریم خصوصی هستند. اینکه چه داده‌هایی را می‌توانید دریافت کنید به سطح دسترسی شما بستگی دارد.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["هر کسی که به گفت‌وگو دسترسی دارد. "],
                  },
                  "اگر خروجی‌گیری فعال باشد، کاربران ثبت‌نام‌شده و مهمانانی که حسابشان به دستگاه وابسته است می‌توانند گزاره‌های قابل مشاهده و زمان انتشارشان را دریافت کنند، حتی اگر در گفت‌وگو شرکت نکرده باشند. مجموع رأی‌ها، نتایج گروه‌های نظر و آمار کلی نظرسنجی‌ها در صورتی در فایل می‌آیند که در گزارش موجود باشند. در نتایج عمومی نظرسنجی ممکن است آمار مربوط به تعداد اندکی از افراد نمایش داده نشود. در فایل عمومی، نام کاربری شرکت‌کنندگان، رأی‌ها یا پاسخ‌های فردی و نام اعضای هر گروه درج نمی‌شود.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["برگزارکنندگانی که دسترسی در سطح مالک دارند. "],
                  },
                  "اگر رأی شما در گزارش نقشه‌برداری شمرده شود، برگزارکنندگان می‌توانند نام کاربری شما را به گزاره‌ها، گروه‌های نظر و پاسخ‌هایتان به نظرسنجی، از جمله متن اختیاری، پیوند دهند. پاسخ‌های نظرسنجی پروژه در همهٔ فعالیت‌های آن به کار می‌روند و پس از ثبت تکمیل نظرسنجی در خروجی‌های فردی می‌آیند. پاسخ‌های نظرسنجی فعالیت ممکن است حتی پیش از تکمیل آن در خروجی بیایند. متن شما هرگز در آمار تفکیکی عمومی نمایش داده نمی‌شود. ",
                  "برگزارکنندگان انتخاب‌ها، پرسش‌هایی که از آن‌ها گذشته‌اید و آمار گروه‌های کوچک را می‌بینند. ثبت تکمیل نظرسنجی حتی پس از پاک کردن پاسخ‌ها برایشان قابل مشاهده است. اگر پرسشی اختیاری را خالی بگذارید و ادامه دهید، ثبت می‌شود که از آن گذشته‌اید. با بازگشت یا بستن نظرسنجی، تغییرات پاسخ فعلی ذخیره نمی‌شود. برگزارکنندگان می‌توانند رأی‌های شمرده‌شده را همراه با گزاره، انتخاب شما (موافقم، مخالفم یا مطمئن نیستم) و در صورت موجود بودن، زمان ثبت رأی درخواست کنند.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "در هر خروجی، یک شمارهٔ مشارکت‌کننده سوابق شما را به هم پیوند می‌دهد. حتی در خروجی عمومی، ممکن است کسی گزاره و زمان ثبت آن را با نام کاربری شما در Agora تطبیق دهد. اطلاعات ورود یا احراز هویت را در خروجی نمی‌گنجانیم، اما نوشته‌هایتان ممکن است هویت شما را آشکار کند.",
            ],
          },
          {
            tag: "p",
            children: [
              "اگر هنگام تهیهٔ خروجی، پاسخ‌هایتان پس از پس گرفتن آن‌ها یا حذف حسابتان خوانده شوند، در خروجی نمی‌آیند. با پاک کردن پاسخی اختیاری ممکن است همچنان ثبت باشد که از آن پرسش گذشته‌اید. اگر پاسخ‌هایتان پیش‌تر خوانده شده باشند، ممکن است در خروجی بیایند، حتی اگر فایل بعداً آماده شود. آمار قبلی و فایل‌های موجود ممکن است باقی بمانند (بخش 4.4). هر کسی که پیوند معتبر دانلود را داشته باشد می‌تواند از آن استفاده کند. دریافت‌کنندگان می‌توانند نسخه‌ها را نگه دارند یا به اشتراک بگذارند و ما نمی‌توانیم آن‌ها را پس بگیریم (بخش 3.6). پیش از هر افشای تازه، توضیح می‌دهیم چه اطلاعاتی را در اختیار چه کسانی می‌گذاریم و هرجا قانون ایجاب کند، رضایت می‌گیریم.",
            ],
          },
          {
            tag: "h3",
            children: ["مهاجرت برنامه‌ریزی‌شده به AT Protocol"],
          },
          {
            tag: "p",
            children: [
              " مهاجرت احتمالی به AT Protocol ممکن است محتوای عمومی، رأی‌های فردی و شناسه‌ها را با خدمات مستقل خارج از کنترل Agora، از جمله خارج از منطقهٔ اقتصادی اروپا (EEA)، به اشتراک بگذارد. ",
            ],
          },
          {
            tag: "p",
            children: [
              " ترتیبات گفت‌وگوهای محدودشده هنوز تعیین نشده است. کنترل دسترسی رمزگذاری سرتاسری نیست و نمی‌تواند مانع کپی داده‌ها توسط خوانندگان مجاز شود. ",
            ],
          },
          {
            tag: "p",
            children: [
              " پیش از مهاجرت، تغییرات و انتخاب‌ها را توضیح می‌دهیم، این اطلاعیه را به‌روز می‌کنیم و رضایت لازم را می‌گیریم. این امر مجوز انتشار مشارکت محدودشدهٔ موجود نیست. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["خدمات اشخاص ثالث"],
          },
          {
            tag: "p",
            children: [
              " ارائه‌دهندگان اطلاعات لازم برای خدمات خود، از جمله نشانی‌های شبکه را پردازش می‌کنند. اطلاعیه‌های آن‌ها شیوهٔ پردازششان را توضیح می‌دهد: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (جهانی) برای اثبات هویت با دانش صفر. ممکن است نشانی‌های IP را برای امنیت و عملیات خدمات پردازش کند. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " شمارهٔ کامل شما را برای تأیید پیامکی و پیشگیری از سوءاستفاده دریافت می‌کند. Agora هش محافظت‌شده و بخشی از اطلاعات شماره/کشور را ذخیره می‌کند. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " سیگنال‌های شبکه/مرورگر را برای تشخیص سوءاستفاده و بهبود خدمات پردازش می‌کند. خدمات پراکسی/امنیتی فعال، ترافیک و محتوا را نیز پردازش می‌کنند. این سند را ببینید: ",
                  {
                    tag: "a",
                    children: ["الحاقیهٔ حریم خصوصی Turnstile"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " خدمات میزبانی، ذخیره‌سازی، ایمیل و عیب‌یابی را عموماً در ایرلند ارائه می‌کند. ارسال ایمیل به نشانی گیرندگان و متن پیام‌ها نیاز دارد. در ایالات متحده، مدل Amazon Ergo روی پلتفرم Bedrock برای تهیه و بررسی گزاره‌های پیشنهادی از پاسخ‌های انتخاب‌شده استفاده می‌کند، از جمله پاسخ‌هایی که فقط برای تسهیل‌گران قابل مشاهده‌اند. مدل Mistral Large نیز در ایالات متحده بنا به درخواست، گزاره‌های اولیه را پیشنهاد می‌دهد. اگر گزینهٔ توصیف گروه‌های دیدگاهی با هوش مصنوعی در تنظیمات برگزارکنندگان فعال باشد، این مدل نام و خلاصهٔ دیدگاه‌های هر گروه را نیز تهیه و ترجمه می‌کند. ثبت کامل ورودی‌ها و خروجی‌های Bedrock غیرفعال است. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " متن را برای ترجمهٔ اختیاری و تشخیص جایگزین زبان در ایالات متحده پردازش می‌کند. برای ترجمهٔ توضیحات گروه‌ها ابتدا از Mistral Large و در صورت نیاز از Google استفاده می‌شود. تشخیص خودکار را نمی‌توان غیرفعال کرد، حتی وقتی ترجمه خاموش است. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " تحلیل بدون کوکی را با اطلاعات صفحه و اطلاعات فنی ارائه می‌کند، نه با اعتبارنامه‌ها یا پیش‌نویس‌ها. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " از طریق پیکربندی ما در اتحادیهٔ اروپا، داده‌های عیب‌یابی و بازپخش تعاملات با اطلاعات پوشانده‌شده را که بر اثر خطا فعال می‌شوند، از جمله اطلاعات مرورگر، صفحه، مسیر، تعامل و شبکه دریافت می‌کند. پوشاندن اطلاعات، ناشناس بودن را تضمین نمی‌کند. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Reacher با میزبانی خودمان، اعتبار ایمیل را با نشانی کامل شما بررسی می‌کند و ممکن است با سرورهای ایمیل یا ارائه‌دهندگان اعتبارسنجی تماس بگیرد. درخواست‌های هوش مصنوعی/ترجمه، شناسه‌های همراهِ حساب و تماس را ندارند، اما اطلاعات هویتی داخل متن را حذف نمی‌کنند. ",
            ],
          },
          {
            tag: "h3",
            children: ["کوکی‌ها و تحلیل"],
          },
          {
            tag: "p",
            children: [
              " از کوکی‌های تبلیغاتی یا ردیابی میان‌وب‌سایتی استفاده نمی‌کنیم و داده‌ها را برای تبلیغات نمی‌فروشیم. ",
            ],
          },
          {
            tag: "p",
            children: [
              " فضای ذخیره‌سازی مرورگر، کلیدها، اطلاعات نشست، ترجیحات و پیش‌نویس‌ها را تا زمان پاک شدن نگه می‌دارد. ذخیرهٔ محلی به‌خودی‌خود پیش‌نویس‌ها را بارگذاری نمی‌کند؛ ارسال، ورود داده یا پردازش درخواستی هوش مصنوعی، ورودی مرتبط را می‌فرستد. حذف در سرور نمی‌تواند همهٔ نسخه‌های محلی دستگاه‌ها را پاک کند. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. این سیاست حریم خصوصی چه زمانی اعمال می‌شود؟"],
          },
          {
            tag: "p",
            children: [
              " این اطلاعیه هنگام استفاده از وب‌سایت یا برنامه‌های ما یا تماس با ما اعمال می‌شود. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. چه داده‌های شخصی را پردازش می‌کنیم و چرا؟"],
          },
          {
            tag: "p",
            children: [
              " داده‌ها را از شما، دستگاهتان و برگزارکنندگان/داده‌های واردشده دریافت می‌کنیم. جدول، اهداف و مبانی قانونی را فهرست می‌کند؛ بخش 6 حقوق شما را توضیح می‌دهد. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["چه داده‌های شخصی؟"],
                      },
                      {
                        tag: "th",
                        children: ["چرا؟"],
                      },
                      {
                        tag: "th",
                        children: ["مبنای قانونی؟"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["شناسه‌های دستگاه و نشست‌ها"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " شناسه‌های کلید عمومی، اطلاعات مرورگر/دستگاه و وضعیت نشست برای احراز هویت و پیشگیری از سوءاستفاده. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["منفعت مشروع"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["سوابق بلیت رویدادِ کنارگذاشته‌شده"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " شناسه‌های تأیید، تاریخ‌ها و فراداده‌های تاریخی؛ دیگر برای دسترسی یا احراز شرایط استفاده نمی‌شوند. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["منفعت مشروع"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های احراز هویت ـ شمارهٔ تلفن"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " تأیید شماره، هش محافظت‌شده، بخشی از اطلاعات شماره/کشور و سوابق مقابله با سوءاستفاده برای احراز هویت. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["منفعت مشروع"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "داده‌های احراز هویت ـ اثبات دانش صفر گذرنامه (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " شناسهٔ یکتایی برگرفته از گذرنامه، تابعیت، جنسیت و اثبات آستانهٔ سنی برای بررسی صلاحیت و مالکیت، بدون تاریخ کامل تولد. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["منفعت مشروع"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["اطلاعات حساب"],
                          },
                          " (نام کاربری، زبان‌ها، ترجیحات، وضعیت و مجوزها) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای مدیریت حساب، ترجیحات، مجوزها و اعلان‌های شما. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["رضایت شما"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["اقداماتی که انجام می‌دهید"],
                          },
                          " (گفت‌وگوها، گزاره‌ها، رأی‌های موافق/مخالف/عبور، انتخاب‌های نظرسنجی، مقایسه‌های بهترین/بدترین و pairwise، و تخصیص اعتبار برای رأی‌دهی درجه‌دوم) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " محتوا، انتخاب‌ها و مهرهای زمانی برای مشارکت و نتایج. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["رضایت شما"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["نشانی IP"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" برای حفاظت از خدمات و پیشگیری از حملات. "],
                      },
                      {
                        tag: "td",
                        children: ["منفعت مشروع"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های فنی با شناسهٔ مستعار"],
                          },
                          " (شناسه‌ها، خطاها، شمارش‌ها، زمان‌سنجی‌ها و زمینهٔ فنی) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای قابلیت اطمینان و امنیت. گزارش‌های رویداد زیرساخت/ارائه‌دهندگان ممکن است زمینهٔ شبکه، درخواست یا پایگاه داده را نیز داشته باشند. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["منفعت مشروع"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["ارتباطات"],
                          },
                          " (اطلاعات تماس، پیام‌ها، گزارش‌ها و تاریخ‌ها) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای ارتباط با شما و رسیدگی به درخواست‌ها یا گزارش‌ها. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" منفعت مشروع در ارتباط با شما. "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های شخصی یادشده."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای انجام تعهدات قانونی و درخواست‌های قانونی مقامات. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["تعهد قانونی ما."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های شخصی یادشده."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای پیشگیری از تقلب، پیام‌های ناخواسته و فعالیت غیرمجاز. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["تعهد قانونی ما."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های شخصی یادشده."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["برای دفاع از خود در رسیدگی‌های قضایی."],
                      },
                      {
                        tag: "td",
                        children: [
                          " منفعت مشروع در دفاع در برابر دعاوی حقوقی. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های شخصی یادشده."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای ادغام، تملک یا تجزیهٔ شرکت، از جمله با طرف‌های خارج از اتحادیهٔ اروپا. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" منفعت مشروع در معاملات تجاری. "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["داده‌های ارتقا/ادغام حساب"],
                          },
                          " (محتوای کاربر، دستگاه‌ها و ترجیحات) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " برای انتقال فعالیت مهمان به حساب ثبت‌شده. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["رضایت شما و منفعت مشروع ما."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["احراز هویت با ایمیل"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "نشانی، ارتباط حساب/دستگاه، کدها/وضعیت تأیید و سوابق مقابله با سوءاستفاده برای احراز هویت.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "منفعت مشروع در احراز هویت حساب و پیشگیری از سوءاستفاده.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["اطلاعات حاصل از تحلیل و رتبه‌بندی"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "گروه‌های دیدگاهی، ترجیحات و نتایج با استفاده از ورودی‌های عددی فردی: ماتریس‌های رأی Polis، انتخاب‌های BWS/pairwise و تخصیص اعتبار QV.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "رضایت به مشارکت و تحلیل، همراه با شرط اضافی برای داده‌های حساس در صورت لزوم. ادامهٔ نگهداری پس از انصراف به مبنای قانونی مستقل نیاز دارد.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "پروژه‌ها، سازمان‌ها، اسناد و داده‌های واردشده",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "مجوزها، اطلاعات تماس، فایل‌ها و محتوا برای مدیریت. داده‌های واردشده ممکن است شامل گزاره‌ها، رأی‌ها، شناسه‌های مشارکت‌کنندگان و مهرهای زمانی مربوط به غیرکاربران باشند.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "خدمات درخواستی و منافع مشروع در پروژه‌ها/ورود داده‌های مجاز، با رعایت حقوق اشخاص متأثر و سایر شرایط قانونی لازم.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "تشخیص خودکار زبان، کمک اختیاری هوش مصنوعی و ترجمهٔ پویا",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "متن، پیش‌نویس‌های منتشرنشده، گزاره‌ها/خلاصه‌ها و فرادادهٔ پردازش برای تشخیص زبان، ترجمهٔ درخواستی و پیشنهادها/توصیف‌های هوش مصنوعی.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "مبنای قانونی محتوای مربوط؛ رضایت مشخص در صورت لزوم برای پردازش اختیاری.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "به‌روزرسانی‌های ایمیلی گفت‌وگو، در صورت فعال بودن",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "نشانی‌ها، ترجیحات، زبان، سابقهٔ تحویل، پیوندهای اقدام و انصراف‌ها/شکایت‌ها برای به‌روزرسانی‌های انتخاب‌شده و مدیریت تحویل.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "رضایت در صورت لزوم؛ اقدامات درخواستی برای ترجیحات؛ منافع مشروع در تحویل قابل اعتماد و بدون سوءاستفاده.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "سوابق حذف و پرونده‌های با دسترسی محدود",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "درخواست‌ها، بررسی مالکیت، مهلت‌ها و شواهد محدود پرونده/پاک‌سازی برای محو داده و پیشگیری از بازگرداندن داده‌های محوشده.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "درخواست شما، تعهدات قانونی و منافع موجه امنیتی یا مربوط به دعاوی حقوقی.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "محتوا و الگوهای رأی‌دهی ممکن است دیدگاه‌های سیاسی یا اطلاعات حساس دیگر را آشکار کنند و به شرط قانونی قابل اعمال، از جمله رضایت صریح در صورت لزوم، نیاز داشته باشند. از ارائهٔ اطلاعات شخصی غیرضروری دربارهٔ خود یا دیگران بپرهیزید.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "3. داده‌های شخصی شما را با چه کسانی به اشتراک می‌گذاریم؟",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.1. بسته به قابلیت و مجوزها، دریافت‌کنندگان عبارت‌اند از: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "شما، برای دسترسی به حساب و درخواست‌های مربوط به حقوقتان؛",
                ],
              },
              {
                tag: "li",
                children: [
                  "بازدیدکنندگان، برای اطلاعات عمومی و خروجی‌های مجاز شرح‌داده‌شده در بالا؛",
                ],
              },
              {
                tag: "li",
                children: [
                  "برگزارکنندگان/کارکنان مجاز، برای مدیریت، پاسخ‌های محدودشده، خروجی‌گیری و نظارت بر محتوا. برگزارکنندگان مسئول استفاده و گردآوری بعدی خود هستند؛",
                ],
              },
              {
                tag: "li",
                children: [
                  "کارکنان و ارائه‌دهندگان ما، با محدودیت‌های دسترسی و ترتیبات مناسب پردازشگر؛ و",
                ],
              },
              {
                tag: "li",
                children: [" مقامات، در موارد الزام قانونی به افشا. "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. پردازش خارج از EEA شامل هوش مصنوعی/ترجمه در ایالات متحده و خدمات جهانی تأیید/امنیت است. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. در صورت لزوم، انتقال‌ها بر تصمیم‌های قابل اعمال دربارهٔ کفایت حفاظت، چارچوب‌های تأییدشده یا شروط قراردادی استاندارد همراه با تدابیر امنیتی مرتبط متکی‌اند. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. برای جزئیات دریافت‌کنندگان/مکان‌ها و اطلاعات تضمین‌های قابل اعمال انتقال، از جمله تضمین‌های قراردادی، با legal@zkorum.com تماس بگیرید. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. ممکن است نتایج تجمیعی ناشناس را نگه داریم یا به اشتراک بگذاریم. قطع پیوند حساب به‌تنهایی ناشناس بودن را تضمین نمی‌کند: متن قابل انتساب به فرد، الگوها و نتایج گروه‌های کوچک همچنان دادهٔ شخصی‌اند. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. دستورهای لازم محو/اصلاح/محدودسازی و اعلان‌های لازم برای دریافت‌کنندگان را صادر می‌کنیم، اما نمی‌توانیم دانلودها، انتشارات یا نسخه‌های موتورهای جست‌وجوی مستقل را از راه دور پاک کنیم. ارائه‌دهندگان ممکن است سوابق را برای اهداف قانونی خود نگه دارند. پاسخ به برگزارکننده، نشانی ایمیل و پیام شما را در اختیار او می‌گذارد.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. داده‌های شخصی شما را چه مدت نگه می‌داریم؟"],
          },
          {
            tag: "p",
            children: [
              " 4.1. داده‌های حساب را تا زمانی که برای اهداف بخش 2 لازم باشند نگه می‌داریم. پس‌گرفتن رضایت، پردازش مبتنی بر رضایت را پایان می‌دهد، مگر آنکه مبنای قانونی مستقلی وجود داشته باشد. بخش 6.7 حذف حساب را توضیح می‌دهد. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. به‌محض پذیرش درخواست حذف حساب، دسترسی شما قطع می‌شود و مشارکت شما دیگر در محاسبات زندهٔ جدید لحاظ نمی‌شود. گزاره‌های شخصی از نمایش‌های جاری پنهان می‌شوند. نقاط ثبت وضعیت و نماهای ذخیره‌شده ممکن است متن مجاز گزاره‌ها و ترجمه‌های آن‌ها را بدون نام کاربری شما یا پیوند به نمایه‌تان نگه دارند. ورودی‌های عددی و نتایج ذخیره‌شده تغییر نمی‌کنند. نتایج باز به‌صورت ناهمگام به‌روز می‌شوند. حساب شما و داده‌های خصوصی آن را حداکثر ظرف 15 روز پس از پذیرش درخواست، برای همیشه از سامانه‌های عملیاتی حذف می‌کنیم. فرایند حذف ممکن است بلافاصله آغاز شود و برگشت‌پذیر نیست. ",
            ],
          },
          {
            tag: "p",
            children: [
              "ورودی‌های عددی نتایج ذخیره‌شده را برای تحلیل رأی‌دهی و محاسبهٔ مجدد به‌مدت نامحدود نگه می‌داریم و در پاک‌سازی دائمی، پیوند آن‌ها با حساب را قطع می‌کنیم.",
            ],
          },
          {
            tag: "p",
            children: [
              "به‌محض آنکه داده‌ها مشمول پاک‌سازی شوند، پاک‌سازی بدون تأخیر ناروا انجام می‌شود. تأخیر در پاک‌سازی مهلت‌های قانونی را تمدید نمی‌کند.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. ورودی‌های نگهداری‌شده همان ورودی‌های به‌کاررفته در نتایج ذخیره‌شده‌اند، نه همهٔ برگه‌های رأی یا محاسبات. حذف عادی اعداد ذخیره‌شده را دوباره محاسبه نمی‌کند؛ اصلاحات جداگانه یا تحلیل مجدد ممکن است آن‌ها را تغییر دهند. توصیف‌های تاریخی هوش مصنوعی خودکار بازنویسی نمی‌شوند؛ بخش‌های حاوی اطلاعات هویتی همچنان مشمول حق محو هستند. در موارد اعمال حق محو، خروجی/ترجمه‌های مربوط حذف یا بخش‌های مشمول محو در آن‌ها پوشانده می‌شوند، بدون تولید جایگزین. با بازگشایی، مشارکت حذف‌شده یا برای همیشه جداشده کنار گذاشته می‌شود. حذف گفت‌وگو/پروژه، نتایج و ورودی‌های تحت مالکیت انحصاری آن را حذف می‌کند. ",
            ],
          },
          {
            tag: "p",
            children: [
              "نتایج فعالیت بسته همیشه بر اساس داده‌های نگهداری‌شده هنگام بسته‌شدن محاسبه می‌شوند. تصمیم‌های مدیریتی می‌توانند نتیجهٔ زمان بسته‌شدن را در همان پیوند نقطهٔ ثبت تغییر دهند؛ با بازگشایی، نتیجهٔ آن پیوند ثابت می‌شود. برای محاسبهٔ دوبارهٔ نتایج نظرسنجی در گروه‌های نظر، مقایسهٔ بهترین و بدترین گزینه و مقایسه‌های دوتایی، ممکن است گزینه‌های تأییدشدهٔ نظرسنجی را با شمارهٔ شرکت‌کننده‌ای مختص همان نقطهٔ ثبت نگه داریم. این سوابق متن آزاد ندارند و انتخاب‌های افراد را منتشر نمی‌کنند. این قاعده دربارهٔ گزینه‌های انتخاب‌شده در نظرسنجی پروژه و فعالیت صدق می‌کند. در رأی‌گیری درجه‌دو فقط انتخاب‌های مورد استفاده در رتبه‌بندی‌های تنظیم‌شده را با شمارهٔ برگهٔ رأی مخصوص همان محاسبهٔ پایان نگه می‌داریم. پس‌گرفتن پاسخ، استفاده از آن را در محاسبه‌های زندهٔ بعدی متوقف می‌کند، اما انتخاب‌های نگه‌داشته‌شده برای آن محاسبهٔ پایان را پاک نمی‌کند. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. فایل‌ها تا زمانی می‌مانند که پروژهٔ آن‌ها یا استفادهٔ مشترک معتبر دیگری به آن‌ها نیاز داشته باشد. خروجی‌های موجود ممکن است شامل محتوایی باشند که بعداً حذف شده است؛ مهلت دانلود حداکثر 30 روز پس از تولید و بدون تمدید پایان می‌یابد. حذف عادی آن‌ها را بازنویسی نمی‌کند؛ خروجی‌های جدید وضعیت فعلی حذف را لحاظ می‌کنند. فایل‌های منقضی‌شده سریع پاک‌سازی می‌شوند. درخواست‌های مشخص محو تابع بخش 6 هستند. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. کدهای تأیید و توکن‌های اقدام منقضی و پاک‌سازی می‌شوند. سوابق ضروری مقابله با سوءاستفاده و کنارگذاری اعتبارنامه‌ها برای هدف حفاظتی خود باقی می‌مانند.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. ترجیحات ایمیل، انصراف‌ها و سوابق تحویل برای رعایت انتخاب‌ها و رفع خطاها باقی می‌مانند. حذف حساب پیوندهای شما را باطل و جزئیات غیرضروری گیرنده را حذف می‌کند. داده‌های خام رویدادهای تحویل پس از پردازش یا رفع خطا پاک می‌شوند.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. گزارش‌های رویداد برنامه/پایگاه دادهٔ ما در CloudWatch، دورهٔ نگهداری چرخشی 180 روزه دارند؛ دورهٔ ارائه‌دهندگان متفاوت است. حذف حساب همهٔ گزارش‌ها را پاک نمی‌کند. شواهد با دسترسی محدود مربوط به پشتیبانی، نظارت بر محتوا، امنیت یا امور حقوقی ممکن است برای هدف خاص خود بیشتر بمانند، نه به‌عنوان بایگانی کامل حساب.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. داده‌های محوشده ممکن است حداکثر 30 روز پس از حذف از سامانهٔ زنده در پشتیبان‌های با دسترسی محدود بمانند و برای استفادهٔ عادی در دسترس نباشند. کپی/بازیابی این مدت را از نو آغاز نمی‌کند؛ پیش از در دسترس قرار گرفتن داده‌های بازیابی‌شده، دستورهای حذف دوباره اعمال می‌شوند.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. در حالت مهمان، سابقه فقط در برگهٔ فعلی می‌ماند. با ورود به حساب، این بازدیدها به حسابتان اضافه نمی‌شوند. وقتی وارد حساب شده‌اید، شناسهٔ پروژه‌ها و فعالیت‌هایی که باز می‌کنید و زمان آخرین بازدید از هرکدام را ذخیره می‌کنیم تا سابقه را در دستگاه‌های مختلف ببینید. هر مورد 30 روز پس از آخرین بازدید از همان پروژه یا فعالیت منقضی می‌شود. از مشارکت‌ها و پاسخ‌های موجود شما به نظرسنجی‌ها برای نمایش محل مشارکتتان استفاده می‌کنیم. با انقضا فقط بازدید حذف می‌شود، نه مشارکت‌ها یا پاسخ‌هایتان. برای حفظ حریم خصوصی فعالیت‌های فهرست‌نشده، ممکن است از بازدیدهای اخیر و سوابق مشارکت شما استفاده کنیم تا پیوند فعالیت‌ها را با کسانی که پیش‌تر به آن‌ها دسترسی نداشته‌اند به اشتراک نگذاریم.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. چگونه امنیت داده‌های شخصی شما را حفظ می‌کنیم؟"],
          },
          {
            tag: "p",
            children: [
              " از کنترل دسترسی متناسب، رمزگذاری، پشتیبان‌های با دسترسی محدود، کمینه‌سازی داده و پایش امنیتی استفاده می‌کنیم. احراز هویت با کد تأیید و کلیدهای رمزنگاری انجام می‌شود، نه گذرواژهٔ ذخیره‌شدهٔ حساب. هیچ خدمتی نمی‌تواند امنیت مطلق را تضمین کند. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. حقوق شما دربارهٔ داده‌های شخصی‌تان"],
          },
          {
            tag: "p",
            children: [
              " 6.1. از ابزارهای حساب استفاده کنید یا با legal@zkorum.com تماس بگیرید؛ این شامل داده‌های واردشده دربارهٔ غیرکاربران نیز می‌شود. هویت یا مالکیت را به‌طور متناسب تأیید می‌کنیم، نه لزوماً با مدارک هویتی. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. بسته به پردازش و مبنای قانونی، این حقوق را دارید: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["حق دسترسی به داده‌های خود"],
              },
              {
                tag: "li",
                children: ["حق اصلاح داده‌های خود"],
              },
              {
                tag: "li",
                children: ["حق اعتراض به پردازش داده‌های شخصی خود"],
              },
              {
                tag: "li",
                children: ["حق محدود کردن پردازش داده‌ها"],
              },
              {
                tag: "li",
                children: ["حق محو داده‌های خود"],
              },
              {
                tag: "li",
                children: ["حق پس‌گرفتن رضایت قبلی خود"],
              },
              {
                tag: "li",
                children: ["حق انتقال داده‌های خود"],
              },
              {
                tag: "li",
                children: [" حق شکایت نزد مرجع صلاحیت‌دار حفاظت از داده‌ها. "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. هر محدودیت قانونیِ مجاز یا الزامی بر این حقوق را توضیح می‌دهیم. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. درخواست‌های اعمال حقوق رایگان‌اند. بدون تأخیر ناروا و معمولاً ظرف یک ماه پاسخ می‌دهیم. پیچیدگی یا تعدد درخواست‌ها ممکن است تا دو ماه دیگر زمان بخواهد؛ هر تمدید را در ماه اول توضیح می‌دهیم. برای درخواست‌های آشکارا بی‌اساس یا بیش از حد، باید هر رد قانونی یا هزینهٔ معقول را توجیه کنیم. مهلت‌های پاسخ، تأخیر در محو الزامی را توجیه نمی‌کنند. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. در حدود مجوزهایتان، ابزارها امکان مدیریت محتوا/ترجیحات و پس‌گرفتن یا تغییر مشارکت پشتیبانی‌شده را با رعایت قواعد باز/بسته بودن فعالیت فراهم می‌کنند. حذف حساب و حذف محتوا دو اقدام جداگانه‌اند. برای حذف متن از نقاط ثبت وضعیت نگهداری‌شده نیز، پیش از حذف حساب محتوا را مدیریت کنید. حذف صریح محتوا، متن، نسخه‌ها، ترجمه‌ها و انتساب را محو می‌کند. درخواست‌های قابل اعمال محو، نیازمند حذف دستی تک‌تک مشارکت‌ها نیستند. ",
            ],
          },
          {
            tag: "p",
            children: [
              "پس از نهایی شدن نتیجهٔ اختتام، اگر این امکان فراهم باشد، می‌توانید در نقشه‌برداری رأی خود به هر گزاره یا در مقایسه‌ها پاسخ خود به هر مقایسه را جداگانه پس بگیرید. در رأی‌گیری درجه‌دوم فقط می‌توانید کل برگهٔ رأی را پس بگیرید. ورودی‌های پس‌گرفته‌شده از محاسبات زندهٔ جدید کنار گذاشته می‌شوند، بدون آنکه داده‌های نگهداری‌شده یا شخصی‌سازی نتایج گذشته پاک شوند. در فعالیت‌های باز یا بازگشایی‌شده، اگر پاسخ‌هایتان به نظرسنجی فعالیت را پس بگیرید، رأی‌هایتان در همان فعالیت شمرده نمی‌شوند. اگر پاسخ‌های نظرسنجی پروژه را پس بگیرید، این حکم برای همهٔ فعالیت‌های باز یا بازگشایی‌شدهٔ پروژه صدق می‌کند. سایر نظرسنجی‌ها تغییری نمی‌کنند. ",
            ],
          },
          {
            tag: "p",
            children: [
              "پس از نهایی شدن نتیجهٔ اختتام، پس‌گرفتن مشارکت ارقام منتشرشده را تغییر نمی‌دهد. تا بازگشایی نمی‌توانید دوباره رأی دهید. با بازگشایی فعالیت، مشارکت پس‌گرفته‌شده کنار گذاشته می‌شود. پس از قطع دائمی پیوند، ابزارهای حساب نمی‌توانند سوابق عددی جداشده را بازیابی، تغییر یا پس بگیرند؛ حساب جدید نیز نمی‌تواند آن‌ها را دوباره به خود نسبت دهد.",
            ],
          },
          {
            tag: "p",
            children: [
              "پیش از حذف پروژه، فعالیت‌های منتشرشدهٔ آن را حذف کنید. با حذف پروژه، پیش‌نویس‌ها و اسناد آن هم حذف می‌شوند. هیچ‌یک از این دو کار بازگشت‌پذیر نیست. فقط زمانی می‌توانید سازمانی را حذف کنید که دیگر مالک هیچ پروژه‌ای نباشد.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. سوابق امنیتی:"],
          },
          {
            tag: "p",
            children: [
              " شواهد محدود مقابله با سوءاستفاده، اعتبارنامه‌های مسدودشده، انصراف و محو/امنیت/امور حقوقی ممکن است برای اهداف خاص خود باقی بمانند؛ نه اثبات‌های کامل احراز هویت، اسرار تأیید یا نسخهٔ کلی حساب حذف‌شدهٔ شما. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. روش حذف حساب:"],
          },
          {
            tag: "p",
            children: [
              " از طریق ابزارهای حساب درخواست حذف کنید. اگر آخرین مدیر فعال یک سازمان هستید، پیش از حذف حساب، مدیریت را واگذار کنید یا سازمان را جداگانه حذف کنید. اگر درخواست شما را رد کنیم، حسابتان فعال می‌ماند. بخش 4 موارد پنهان‌شده، محوشده یا نگهداری‌شده را توضیح می‌دهد. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["هنگام پذیرش:"],
                  },
                  " حذف حساب قابل لغو نیست. نشست‌ها لغو می‌شوند، عضویت‌ها در سازمان‌ها پایان می‌یابند و ارسال ایمیل و انجام کارهای خصوصی مرتبط با حساب متوقف می‌شود. عملیاتی که پیش‌تر ارسال شده‌اند ممکن است تکمیل شوند. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["اگر دوباره ثبت‌نام کنید:"],
                  },
                  " پس از طی مراحل معمول تأیید، می‌توانید بلافاصله از همان اعتبارنامه، در صورت واجد شرایط بودن، استفاده کنید. حساب تازه‌ای دریافت می‌کنید که عضویت‌ها یا مشارکت پیشین شما را ندارد. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["در جریان پاک‌سازی دائمی:"],
                  },
                  " داده‌های خصوصی حساب و پیوندهای غیرضروری با آن را حذف می‌کنیم. نتایج ذخیره‌شده ممکن است همچنان متن گزاره‌هایی را که نمایششان مجاز است و ترجمه‌های موجود آن‌ها را بدون نام کاربری شما یا پیوند به نمایه‌تان نشان دهند. اگر خود گزاره را حذف کرده باشید، متن و ترجمه‌های آن در نتایج ذخیره‌شده نیز پنهان می‌مانند. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "سازمان‌ها، پروژه‌ها و فعالیت‌ها، به‌همراه انتساب‌های عمومی و نشان‌های آن‌ها، و نیز مشارکت دیگران پس از حذف حساب باقی می‌مانند. گزاره‌های آغازین متعلق به پروژه بدون انتساب عمومی به شما باقی می‌مانند. حذف این موارد به مجوز جداگانه نیاز دارد.",
            ],
          },
          {
            tag: "p",
            children: [
              " برای ارائهٔ درخواست قانونی محو لازم نیست تا پاک‌سازی برنامه‌ریزی‌شده صبر کنید. حذف حساب به معنای صرف‌نظر از حقوق قانونی حفاظت از داده‌ها نیست. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. شکایت خود را به ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " یا مستقیماً به مرجع صلاحیت‌دار حفاظت از داده‌ها، از جمله CNIL فرانسه (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              ") ارائه کنید. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. اطلاعات مهم برای ساکنان کالیفرنیا"],
          },
          {
            tag: "p",
            children: [
              " 7.1. طبق قانون حریم خصوصی مصرف‌کنندهٔ کالیفرنیا (CCPA)، دسته‌های گردآوری‌شده، استفاده‌شده و اشتراک‌گذاری‌شده در 12 ماه گذشته همان موارد بالاست، برای اهداف ذکرشده. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. اطلاعات شخصی را در برابر پول یا عوض باارزش دیگری نفروخته‌ایم. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. از طریق بخش 6 می‌توانید دسترسی، حذف و اطلاعات دربارهٔ رویه‌های ما را درخواست کنید. درخواست‌ها را تأیید می‌کنیم و ممکن است مدرک اختیار نماینده برای اقدام از طرف شما را بخواهیم. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. اعمال حقوق، جز در موارد مجاز قانونی، بر قیمت‌ها یا کیفیت خدمات اثر نمی‌گذارد. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. تغییرات این سیاست حریم خصوصی"],
          },
          {
            tag: "p",
            children: [
              " 8.1. می‌توانیم در هر زمان به ابتکار خود این سیاست حریم خصوصی را تغییر دهیم. اگر تغییرات اساسیِ این سیاست ممکن باشد بر پردازش داده‌های شخصی شما اثر بگذارد، این تغییرات را به شیوه‌ای که معمولاً با شما ارتباط برقرار می‌کنیم به اطلاعتان می‌رسانیم (برای نمونه، از طریق رایانامه یا پیام در پلتفرم). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. از شما دعوت می‌کنیم آخرین نسخهٔ این سیاست حریم خصوصی را در وب‌سایت ما (https://agoracitizen.network/) بخوانید. تاریخ آخرین تغییر سیاست حریم خصوصی در خود سیاست درج می‌شود. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. پرسشی دارید؟"],
          },
          {
            tag: "p",
            children: [
              " با مسئول حریم خصوصی ما تماس بگیرید: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  fr: {
    title: "Politique de confidentialité",
    automatedTranslationNotice: {
      title: "Traduction automatique",
      statement:
        "La présente politique de confidentialité a été traduite automatiquement. Seule la version anglaise fait foi et elle prévaut exclusivement en cas de divergence.",
      viewEnglish: "Consulter la version anglaise faisant foi",
      viewTranslation: "Voir la traduction",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network est développé par ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS (« Agora » ou « nous ») est responsable des données personnelles décrites dans la présente notice. ",
        ],
      },
      {
        tag: "p",
        children: [
          " Contact : ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". Résidents de Californie : voir la section 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["Visibilité des contenus et données de participation"],
          },
          {
            tag: "p",
            children: [
              " Les contenus publiés et les résultats sont généralement publics, sous réserve des restrictions d’accès. Les conversations non répertoriées peuvent rester accessibles par lien ; leur exclusion des recherches ne les rend pas confidentielles. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Vous pouvez consulter Agora sans compte. Pour participer : ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Invités :"],
                  },
                  " Lorsque cela est autorisé, participez au moyen d’un compte lié à l’appareil. La perte de ses clés enregistrées peut empêcher l’accès. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Comptes enregistrés :"],
                  },
                  " Les méthodes de vérification disponibles comprennent : ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Adresse e-mail :"],
                          },
                          " Un code à usage unique prouve que l’adresse vous appartient, et non votre identité ou votre unicité. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Numéro de téléphone :"],
                          },
                          " Vérifié au moyen d’un code à usage unique envoyé par SMS ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": vérification fondée sur un passeport au moyen d’une preuve à divulgation nulle de connaissance (ZKP) ",
                        ],
                      },
                    ],
                  },
                  " Les conversations peuvent exiger une méthode particulière. La vérification par passeport divulgue des informations d’admissibilité, et non l’image ou le numéro de votre passeport, votre nom ou votre photographie. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["Évolution du compte :"],
              },
              " Les éléments admissibles de votre participation en tant qu’invité peuvent remplacer les choix que vous avez entièrement retirés de votre compte enregistré. Les choix actuels de ce compte sont prioritaires, tout comme ses réponses, qui sont conservées en l’état même si elles sont incomplètes. L’historique enregistré reste séparé. La fusion ferme définitivement le compte invité. Dans les 15 jours suivant la fusion, nous supprimons de nos systèmes en production les données privées restantes du compte invité, sous réserve des exceptions prévues à la section 4 en matière de conservation. Deux comptes enregistrés ne peuvent pas être fusionnés. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Votre nom d’utilisateur choisi ou généré peut apparaître avec les contenus publiés ; il n’a pas à être votre véritable nom. ",
            ],
          },
          {
            tag: "h3",
            children: ["Qui peut voir vos informations ?"],
          },
          {
            tag: "p",
            children: [" L’accès dépend de l’activité et des autorisations : "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Les contenus publiés, résultats, noms d’utilisateur et contacts des projets ou organisations peuvent être publics, copiés ou indexés.",
                ],
              },
              {
                tag: "li",
                children: [
                  "Les données d’authentification, les clés privées et les paramètres du compte ne sont pas publiés.",
                ],
              },
              {
                tag: "li",
                children: [
                  " La participation reste liée au compte jusqu’à sa dissociation. Les participants peuvent retrouver leurs propres allocations QV ; la conservation des données d’entrée QV ne publie pas les bulletins individuels et ne permet pas leur export. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Le personnel habilité d’Agora examine les signalements, les comptes des auteurs, les contenus concernés, traductions, images, liens et décisions de modération. Pour les seules propositions et réponses publiées, y compris celles des organisateurs, les animateurs reçoivent le motif et l’explication, jamais les données du compte signalant ni l’état de l’examen d’Agora. Évitez de vous identifier. Sans accès, écrivez à legal@zkorum.com. Pour les nouveaux signalements, nous conservons normalement les preuves et explications 180 jours après clôture de l’examen et des traces d’audit limitées 12 mois après clôture ou jusqu’à la fin des restrictions si elle est ultérieure. Des obligations légales ou enquêtes documentées peuvent prolonger ces délais. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "Quelles informations sur ma participation peut-on télécharger ?",
            ],
          },
          {
            tag: "p",
            children: [
              "Vous pouvez demander un classeur Excel (XLSX) ou une archive ZIP contenant des tables Parquet pour l’analyse. Les mêmes règles de confidentialité s’appliquent aux deux formats. Les données que vous pouvez télécharger dépendent de vos droits.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: [
                      "Toute personne ayant accès à la conversation. ",
                    ],
                  },
                  "Lorsque les exports sont activés, les utilisateurs inscrits et les invités dont le compte est lié à un appareil peuvent télécharger les propositions visibles et leur date de publication, même sans avoir participé. Le fichier contient les totaux des votes et les résultats des groupes d’opinion et des questionnaires lorsqu’ils figurent dans le rapport. Les résultats publics d’un questionnaire peuvent masquer les petits effectifs. L’export public n’indique ni les noms d’utilisateur des participants, ni leurs votes ou réponses individuels, ni la composition de chaque groupe.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: [
                      "Organisateurs disposant des droits de propriétaire. ",
                    ],
                  },
                  "Si un rapport de cartographie comptabilise votre vote, ces organisateurs peuvent associer votre nom d’utilisateur à vos propositions, à vos groupes d’opinion et à vos réponses aux questionnaires, y compris le texte facultatif. Vos réponses au questionnaire du projet sont réutilisées dans toutes ses activités et figurent dans les exports individuels dès qu’Agora enregistre que vous avez terminé ce questionnaire. Vos réponses au questionnaire de l’activité peuvent y figurer même si vous ne l’avez pas terminé. Les résultats publics ne montrent jamais votre texte. ",
                  "Les organisateurs voient vos choix, les questions passées, les petits effectifs et, même après effacement des réponses, le fait que vous avez terminé le questionnaire si Agora l’a enregistré. Si vous continuez sans répondre à une question facultative, elle est enregistrée comme passée. Si vous revenez en arrière ou fermez le questionnaire, la réponse en cours reste inchangée. Les organisateurs peuvent demander les votes comptabilisés avec la proposition, le choix (« d’accord », « pas d’accord » ou « incertain ») et l’horodatage, s’il est disponible.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Dans un même export, un numéro de participant relie vos contributions entre elles. Même dans un export public, quelqu’un pourrait retrouver votre nom d’utilisateur sur Agora à partir du texte et de l’horodatage de votre proposition. Nous n’exportons pas vos données de connexion ou de vérification, mais vos écrits peuvent vous identifier.",
            ],
          },
          {
            tag: "p",
            children: [
              "Les exports qui lisent vos réponses après leur retrait ou la suppression de votre compte les excluent. Si vous effacez une réponse facultative, la question peut rester marquée comme passée. Les exports ayant déjà lu vos réponses peuvent encore les inclure, même si le fichier n’est prêt que plus tard. Les totaux antérieurs et les fichiers existants peuvent subsister (section 4.4). Toute personne disposant d’un lien de téléchargement valide peut l’utiliser. Les destinataires peuvent conserver ou partager des copies que nous ne pouvons pas récupérer (section 3.6). Avant toute nouvelle communication de données, nous expliquons quelles informations seront transmises et à qui, et recueillons votre consentement lorsque la loi l’exige.",
            ],
          },
          {
            tag: "h3",
            children: ["Migration envisagée vers AT Protocol"],
          },
          {
            tag: "p",
            children: [
              " Une éventuelle migration vers AT Protocol pourrait partager les contenus publics, les votes individuels et les identifiants avec des services indépendants échappant au contrôle d’Agora, y compris hors de l’EEE. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Les modalités applicables aux conversations à accès restreint restent à définir. Les contrôles d’accès ne constituent pas un chiffrement de bout en bout et ne peuvent empêcher les lecteurs autorisés de copier les données. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Avant la migration, nous expliquerons les changements et les choix, mettrons à jour la présente notice et recueillerons les consentements requis. Cela n’autorise pas à publier les participations existantes à accès restreint. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["Services tiers"],
          },
          {
            tag: "p",
            children: [
              " Les prestataires traitent les informations nécessaires à leurs services, notamment les adresses réseau. Leurs notices expliquent leurs traitements : ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (mondial) pour les preuves d’identité à divulgation nulle de connaissance. Peut traiter les adresses IP pour la sécurité et le fonctionnement du service. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " reçoit votre numéro complet pour la vérification par SMS et la prévention des abus. Agora conserve un hachage protégé et des informations partielles sur le numéro et le pays. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " traite les signaux du réseau et du navigateur pour détecter les abus et améliorer le service. Les services de proxy et de sécurité activés traitent aussi le trafic et les contenus. Voir l’ ",
                  {
                    tag: "a",
                    children: [
                      "Avenant de Turnstile relatif à la confidentialité",
                    ],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " assure l’hébergement, le stockage, la messagerie et les diagnostics, généralement en Irlande. L’envoi de courriels nécessite les adresses des destinataires et le contenu des messages. Aux États-Unis, Amazon Ergo utilise sur Bedrock les réponses sélectionnées, y compris celles visibles uniquement par les facilitateurs, pour rédiger et vérifier les propositions. Aux États-Unis également, Mistral Large suggère des propositions initiales sur demande. Si les organisateurs laissent activée la description des groupes d’opinion par IA, ce modèle nomme les groupes, résume leurs points de vue et traduit ces noms et résumés. La journalisation intégrale des entrées et sorties de Bedrock est désactivée. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " traite les textes aux États-Unis pour la traduction facultative et la détection de langue de secours. Pour traduire les descriptions des groupes, Agora fait d’abord appel à Mistral Large, puis à Google si nécessaire. La détection automatique ne peut pas être désactivée, même lorsque la traduction l’est. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " fournit des analyses d’audience sans cookies à partir d’informations de page et de données techniques, et non de moyens d’authentification ou de brouillons. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " reçoit des diagnostics et des relectures d’interactions masquées déclenchées par des erreurs, au moyen de notre configuration dans l’UE, comprenant des informations sur le navigateur, la page, les chemins de navigation, les interactions et le réseau. Le masquage ne garantit pas l’anonymat. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Notre service Reacher auto-hébergé vérifie la validité des e-mails à l’aide de votre adresse complète et peut contacter des serveurs de messagerie ou des prestataires de validation. Les requêtes d’IA et de traduction omettent les identifiants de compte et de contact joints, sans supprimer les informations identifiantes contenues dans les textes. ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookies et analyse d’audience"],
          },
          {
            tag: "p",
            children: [
              " Nous n’utilisons ni cookies publicitaires ni cookies de suivi entre sites et ne vendons pas de données à des fins publicitaires. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Le stockage du navigateur conserve les clés, les informations de session, les préférences et les brouillons jusqu’à leur effacement. L’enregistrement local ne téléverse pas, à lui seul, les brouillons ; la soumission, l’import ou un traitement d’IA demandé envoie les données pertinentes. La suppression sur le serveur ne peut pas effacer toutes les copies locales sur les appareils. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "1. Quand la présente politique de confidentialité s’applique-t-elle ?",
            ],
          },
          {
            tag: "p",
            children: [
              " La présente notice s’applique lorsque vous utilisez notre site web ou nos applications, ou nous contactez. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "2. Quelles données à caractère personnel traitons-nous et pourquoi ?",
            ],
          },
          {
            tag: "p",
            children: [
              " Nous recevons des données de vous, de votre appareil et des organisateurs ou imports. Le tableau indique les finalités et les bases juridiques ; la section 6 explique vos droits. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["Quelles données à caractère personnel ?"],
                      },
                      {
                        tag: "th",
                        children: ["Pourquoi ?"],
                      },
                      {
                        tag: "th",
                        children: ["Quelle base juridique ?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Identifiants d’appareil et sessions"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Identifiants de clé publique, informations de navigateur et d’appareil, et état des sessions pour l’authentification et la prévention des abus. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Intérêt légitime"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Anciens enregistrements de billets d’événement",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Identifiants historiques de vérification, dates et métadonnées ; ne sont plus utilisés pour l’accès ou l’admissibilité. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Intérêt légitime"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données d’authentification — Numéro de téléphone",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Vérification du numéro, hachage protégé, informations partielles sur le numéro et le pays, et données anti-abus pour l’authentification. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Intérêt légitime"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données d’authentification — Preuve à divulgation nulle de connaissance fondée sur un passeport (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Identifiant d’unicité dérivé du passeport, nationalité, sexe et preuve de seuil d’âge pour les contrôles d’admissibilité et de titularité, sans date de naissance complète. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Intérêt légitime"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Informations du compte"],
                          },
                          " (Nom d’utilisateur, langues, préférences, état et autorisations) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour gérer votre compte, vos préférences, vos autorisations et vos notifications. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Votre consentement"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Actions que vous effectuez"],
                          },
                          " (Conversations, propositions, votes « d’accord », « pas d’accord » ou « passer », choix aux questionnaires, comparaisons meilleur/pire et par paires, et allocations de crédits pour le vote quadratique) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Contenus, choix et horodatages pour la participation et les résultats. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Votre consentement"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Adresse IP"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour protéger le service et prévenir les attaques. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Intérêt légitime"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Données techniques pseudonymes"],
                          },
                          " (Identifiants, erreurs, décomptes, durées et contexte technique) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour la fiabilité et la sécurité. Les journaux de l’infrastructure ou des prestataires peuvent aussi contenir des éléments de contexte réseau, de requête ou de base de données. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Intérêt légitime"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Communication"],
                          },
                          " (Coordonnées, messages, signalements et dates) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour communiquer avec vous et traiter les demandes ou signalements. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Intérêt légitime à communiquer avec vous. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données à caractère personnel mentionnées ci-dessus.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour respecter les obligations légales et les demandes licites des autorités. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Notre obligation légale."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données à caractère personnel mentionnées ci-dessus.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour prévenir la fraude, les messages indésirables et les activités non autorisées. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Notre obligation légale."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données à caractère personnel mentionnées ci-dessus.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Pour assurer notre défense dans le cadre de procédures judiciaires.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Intérêt légitime à assurer notre défense en justice. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données à caractère personnel mentionnées ci-dessus.",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour une fusion, une acquisition ou une scission, y compris avec des parties établies hors de l’UE. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Notre intérêt légitime à réaliser des opérations commerciales. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données d’évolution ou de fusion du compte",
                            ],
                          },
                          " (Contenus de l’utilisateur, appareils et préférences) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Pour transférer l’activité d’un invité vers un compte enregistré. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Votre consentement et notre intérêt légitime.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Authentification par e-mail"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Adresse, association au compte et à l’appareil, codes et état de vérification, et données anti-abus pour l’authentification.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Intérêt légitime à l’authentification des comptes et à la prévention des abus.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Informations dérivées d’analyse et de classement",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Groupes d’opinion, préférences et résultats, à partir de données numériques individuelles : matrices de votes Polis, choix BWS/pairwise et allocations de crédits QV.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Consentement à la participation et à l’analyse, avec une condition supplémentaire pour les données sensibles lorsque cela est requis. La poursuite de la conservation après retrait exige un fondement juridique indépendant.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Projets, organisations, documents et imports",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Autorisations, contacts, fichiers et contenus pour l’administration. Les imports peuvent comprendre des propositions, des votes, des identifiants de participant et des horodatages concernant des non-utilisateurs.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Exécution des services demandés ; intérêts légitimes à l’exploitation des projets et imports autorisés, sous réserve des droits des personnes concernées et de toute condition juridique supplémentaire requise.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Détection automatique de la langue, assistance facultative par IA et traduction dynamique",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Textes, brouillons non publiés, propositions ou résumés et métadonnées de traitement pour la détection de langue, la traduction demandée et les suggestions ou descriptions produites par IA.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "La base juridique du contenu sous-jacent ; un consentement spécifique lorsqu’il est requis pour un traitement facultatif.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Mises à jour des conversations par e-mail, lorsque la fonctionnalité est activée",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Adresses, préférences, langue, historique de livraison, liens d’action, désabonnements et plaintes pour les mises à jour choisies et la gestion de leur livraison.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Consentement lorsqu’il est requis ; actions demandées concernant les préférences ; intérêts légitimes à une livraison fiable et sans abus.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Données de suppression et de dossiers à accès restreint",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Demandes, vérifications de titularité, échéances et éléments de preuve limités relatifs aux dossiers et au nettoyage, pour l’effacement et la prévention de la restauration de données effacées.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Votre demande, les obligations légales et les intérêts justifiés liés à la sécurité ou aux droits en justice.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Les contenus et les profils de vote peuvent révéler des opinions politiques ou d’autres informations sensibles, nécessitant une condition juridique applicable, notamment le consentement explicite lorsqu’il est requis. Évitez les informations personnelles inutiles vous concernant ou concernant autrui.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "3. Avec qui partageons-nous vos données à caractère personnel ?",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.1. Selon la fonctionnalité et les autorisations, les destinataires comprennent : ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Vous-même, pour l’accès au compte et les demandes d’exercice des droits ;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Les visiteurs, pour les informations publiques et les exports autorisés décrits ci-dessus ;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Les organisateurs ou membres du personnel autorisés, pour l’administration, les réponses à accès restreint, les exports et la modération. Les organisateurs sont responsables de leurs utilisations et collectes ultérieures ;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Notre personnel et nos prestataires, avec des restrictions d’accès et des accords de sous-traitance appropriés ; et",
                ],
              },
              {
                tag: "li",
                children: [
                  " Les autorités lorsque la divulgation est légalement requise. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. Les traitements hors de l’EEE comprennent l’IA et la traduction aux États-Unis ainsi que les services mondiaux de vérification et de sécurité. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. Lorsque cela est requis, les transferts reposent sur les décisions d’adéquation applicables, des cadres approuvés ou des clauses contractuelles types accompagnées des mesures de sécurité pertinentes. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. Contactez legal@zkorum.com pour obtenir des précisions sur les destinataires, les lieux de traitement et les garanties de transfert applicables, notamment contractuelles. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. Nous pouvons conserver ou partager des agrégats anonymes. La suppression des liens avec le compte ne garantit pas, à elle seule, l’anonymat : les textes identifiants, les profils et les résultats de petits groupes restent des données personnelles. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. Nous donnons les instructions requises d’effacement, de rectification ou de limitation et notifions les destinataires, mais ne pouvons pas effacer à distance les téléchargements indépendants, les publications ou les copies des moteurs de recherche. Les prestataires peuvent conserver des données pour leurs propres finalités licites. Répondre à un organisateur lui communique votre adresse e-mail et votre message.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: [
              "4. Combien de temps conservons-nous vos données à caractère personnel ?",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.1. Nous conservons les données du compte tant qu’elles sont nécessaires aux finalités de la section 2. Le retrait du consentement met fin aux traitements fondés sur celui-ci, sauf fondement juridique indépendant applicable. La section 6.7 explique la suppression du compte. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. Dès que votre demande de suppression est acceptée, vous perdez l’accès à votre compte et votre participation est exclue des nouveaux calculs des résultats courants. Les propositions personnelles sont masquées dans les vues courantes. Les points de contrôle et instantanés conservés peuvent contenir le texte des propositions dont la conservation est autorisée et leurs traductions, sans mention de votre nom d’utilisateur ni lien vers votre profil. Les données numériques d’entrée et les résultats enregistrés restent inchangés. Les résultats des activités ouvertes s’actualisent de manière asynchrone. Dans les 15 jours suivant l’acceptation de votre demande, votre compte et les données privées qui y sont associées sont définitivement supprimés de nos systèmes en production. La suppression peut commencer immédiatement et ne peut pas être annulée. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Nous conservons indéfiniment les données numériques ayant servi aux résultats enregistrés pour l’analyse des votes et leur recalcul, en supprimant les liens avec le compte lors du nettoyage définitif.",
            ],
          },
          {
            tag: "p",
            children: [
              "Le nettoyage s’effectue sans retard injustifié à partir du moment où les données peuvent être effacées. Les retards de nettoyage ne prolongent pas les délais légaux.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. Les données d’entrée conservées sont celles ayant servi aux résultats enregistrés, et non tous les bulletins ou calculs. La suppression ordinaire ne recalcule pas les chiffres enregistrés ; des corrections ou une nouvelle analyse distinctes peuvent les modifier. Les descriptions historiques produites par IA ne sont pas automatiquement réécrites ; les extraits identifiants restent soumis aux droits d’effacement. L’effacement applicable supprime ou occulte les résultats et traductions concernés sans générer de remplacement. La réouverture exclut les participations supprimées ou définitivement dissociées. La suppression d’une conversation ou d’un projet supprime les résultats et données d’entrée dont il est l’unique propriétaire. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Les résultats d’une activité close sont toujours calculés à partir des données conservées à la clôture. La modération peut modifier le résultat de clôture sous le même lien ; ce lien devient fixe à la réouverture. Pour recalculer les totaux du questionnaire par groupe d’opinion, pour les comparaisons du meilleur et du pire choix ou pour les comparaisons par paires, nous pouvons conserver les choix validés du questionnaire associés à un numéro de participant propre au jalon. Ces données ne contiennent pas de texte libre et ne rendent pas publics les choix individuels. Cela vaut pour les questionnaires du projet et de l’activité. Pour le vote quadratique, nous ne conservons que les choix utilisés par les classements configurés, associés à un numéro de bulletin propre au calcul de clôture. Retirer une réponse met fin à son utilisation dans les futurs calculs en direct, sans effacer les choix conservés pour cette clôture. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. Les fichiers subsistent tant que leur projet ou un autre usage partagé valide en a besoin. Les exports existants peuvent contenir des contenus supprimés ultérieurement ; leur téléchargement expire au plus tard 30 jours après leur génération, sans prolongation. La suppression ordinaire ne les réécrit pas ; les nouveaux exports tiennent compte de l’état actuel des suppressions. Les fichiers expirés sont nettoyés rapidement. Les demandes spécifiques d’effacement suivent la section 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. Les codes de vérification et les jetons d’action expirent et sont nettoyés. Les données nécessaires de lutte contre les abus et de mise hors service des moyens d’authentification subsistent pour leur finalité de protection.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. Les préférences d’e-mail, désabonnements et données de livraison subsistent pour respecter vos choix et résoudre les échecs. La suppression du compte invalide vos liens et supprime les détails inutiles sur le destinataire. Les données brutes d’événements de livraison sont effacées après traitement ou résolution de l’échec.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. Nos journaux d’application et de base de données CloudWatch ont une conservation glissante de 180 jours ; celle des prestataires varie. La suppression du compte n’efface pas tous les journaux. Des éléments de preuve à accès restreint relatifs à l’assistance, à la modération, à la sécurité ou aux questions juridiques peuvent subsister plus longtemps pour leur finalité spécifique, sans constituer une archive complète du compte.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. Les données effacées peuvent subsister dans des sauvegardes à accès restreint pendant 30 jours au maximum après leur suppression des systèmes en production, sans être disponibles pour un usage ordinaire. Les copies ou restaurations ne font pas repartir ce délai ; les instructions d’effacement sont réappliquées avant que les données restaurées ne soient exposées.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. Lorsque vous naviguez en tant qu’invité, votre historique reste dans l’onglet en cours. Ces visites ne sont pas ajoutées à votre compte à la connexion. Une fois la connexion établie, nous conservons les identifiants des projets et activités que vous ouvrez et la date de votre dernière visite à chacun pour que vous puissiez retrouver votre historique sur tous vos appareils. Chaque entrée expire 30 jours après votre dernière visite du projet ou de l’activité en question. Vos contributions et réponses aux questionnaires nous permettent d’indiquer où vous avez participé. L’expiration efface la visite, mais pas vos contributions ni vos réponses. Pour protéger la confidentialité des activités non répertoriées, nous pouvons utiliser vos visites récentes et vos données de participation afin de ne pas communiquer les liens à des personnes qui n’ont jamais accédé à ces activités.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "5. Comment assurons-nous la sécurité de vos données à caractère personnel ?",
            ],
          },
          {
            tag: "p",
            children: [
              " Nous utilisons des contrôles d’accès proportionnés, le chiffrement, des sauvegardes à accès restreint, la minimisation des données et une surveillance de sécurité. L’authentification repose sur des codes de vérification et des clés cryptographiques, et non sur des mots de passe de compte stockés. Aucun service ne peut garantir une sécurité absolue. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: [
              "6. Vos droits concernant vos données à caractère personnel",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.1. Utilisez les commandes du compte ou contactez legal@zkorum.com, y compris pour les données importées concernant des non-utilisateurs. Nous vérifions l’identité ou la titularité de manière proportionnée, sans nécessairement demander de pièce d’identité. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. Selon le traitement et sa base juridique, vous disposez des droits suivants : ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["droit d’accès à vos données"],
              },
              {
                tag: "li",
                children: ["droit de rectification de vos données"],
              },
              {
                tag: "li",
                children: [
                  "droit d’opposition au traitement de vos données à caractère personnel",
                ],
              },
              {
                tag: "li",
                children: ["droit à la limitation du traitement des données"],
              },
              {
                tag: "li",
                children: ["droit à l’effacement de vos données"],
              },
              {
                tag: "li",
                children: [
                  "droit de retirer votre consentement précédemment donné",
                ],
              },
              {
                tag: "li",
                children: ["droit à la portabilité de vos données"],
              },
              {
                tag: "li",
                children: [
                  " droit d’introduire une réclamation auprès de l’autorité de protection des données compétente. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. Nous expliquons toute limitation de ces droits autorisée ou imposée par la loi. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. Les demandes d’exercice des droits sont gratuites. Nous répondons dans les meilleurs délais, normalement sous un mois. La complexité ou le nombre de demandes peut nécessiter jusqu’à deux mois supplémentaires ; nous expliquons toute prolongation dans le premier mois. Pour les demandes manifestement infondées ou excessives, nous devons justifier tout refus légal ou frais raisonnables. Les délais de réponse ne justifient pas de retarder un effacement requis. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. Dans les limites de vos autorisations, les commandes permettent de gérer vos contenus et préférences et de retirer ou modifier les participations prises en charge, selon les règles d’ouverture et de clôture. Supprimer le compte et supprimer un contenu sont deux actions distinctes. Pour retirer aussi le texte des points de contrôle conservés, gérez vos contenus avant de supprimer votre compte. La suppression explicite d’un contenu occulte le texte, ses versions, ses traductions et son attribution. Les demandes d’effacement applicables n’exigent pas de supprimer manuellement chaque contribution. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Une fois le calcul de clôture terminé, si cette option est disponible, vous pouvez retirer séparément chaque vote sur une proposition ou chaque réponse à une comparaison. Pour le vote quadratique, seul le retrait du bulletin entier est possible. Les nouveaux calculs en direct excluent les éléments retirés sans effacer les données conservées ni la personnalisation historique. Dans les activités ouvertes ou rouvertes, le retrait de vos réponses au questionnaire d’une activité exclut vos votes des résultats de cette activité. Pour le questionnaire du projet, cette règle s’applique à toutes ses activités ouvertes ou rouvertes. Les autres questionnaires ne sont pas affectés. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Une fois le calcul de clôture terminé, le retrait d’une contribution ne modifie pas les chiffres publiés. Vous ne pourrez revoter qu’après la réouverture. À la réouverture, la contribution retirée est exclue. Après la suppression définitive des liens, les commandes du compte ne permettent plus de retrouver, modifier ou retirer les données numériques dissociées, et un nouveau compte ne peut pas les récupérer.",
            ],
          },
          {
            tag: "p",
            children: [
              "Avant de supprimer un projet, supprimez ses activités publiées. Supprimer le projet efface aussi ses brouillons et ses documents. Ces deux actions sont irréversibles. Vous ne pouvez supprimer une organisation que lorsqu’elle ne possède plus aucun projet.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. Données de sécurité :"],
          },
          {
            tag: "p",
            children: [
              " Des données limitées de lutte contre les abus, de blocage des moyens d’authentification et de désabonnement, ainsi que des éléments de preuve d’effacement, de sécurité ou juridiques peuvent subsister pour leurs finalités spécifiques — pas les preuves complètes d’authentification, les secrets de vérification ni une copie générale de votre compte supprimé. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. Comment supprimer votre compte :"],
          },
          {
            tag: "p",
            children: [
              " Demandez la suppression au moyen des commandes du compte. Si vous êtes le dernier administrateur actif d’une organisation, transmettez le rôle d’administrateur ou supprimez l’organisation séparément avant de supprimer votre compte. Si nous refusons votre demande, votre compte reste actif. La section 4 explique ce qui est masqué, effacé ou conservé. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Dès l’acceptation :"],
                  },
                  " La suppression du compte est irréversible. Les sessions sont révoquées, vos adhésions aux organisations prennent fin et les nouveaux envois d’e-mails et traitements privés liés au compte cessent. Les opérations déjà lancées peuvent s’achever. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Si vous vous inscrivez de nouveau :"],
                  },
                  " Vous pouvez réutiliser immédiatement le même moyen d’authentification, s’il est accepté, sous réserve de la vérification habituelle. Vous obtenez un nouveau compte sans vos anciennes adhésions ni participations. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Lors du nettoyage définitif :"],
                  },
                  " Nous supprimons les données privées du compte ainsi que les liens inutiles avec le compte. Les résultats enregistrés peuvent encore afficher le texte des propositions dont la conservation est permise et leurs traductions existantes, sans votre nom d’utilisateur ni lien vers votre profil. Si vous avez supprimé la proposition elle-même, son texte et ses traductions restent masqués dans les résultats enregistrés aussi. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Les organisations, les projets et les activités subsistent après la suppression du compte, de même que leurs crédits publics et leurs logos et les contributions d’autrui. Les propositions initiales appartenant au projet subsistent sans vous être publiquement attribuées. La suppression de ces ressources nécessite une autorisation distincte.",
            ],
          },
          {
            tag: "p",
            children: [
              " Les demandes légales d’effacement n’exigent pas d’attendre le nettoyage prévu. La suppression du compte n’emporte pas renonciation à vos droits légaux en matière de protection des données. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. Adressez une réclamation à ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " ou directement à une autorité de protection des données compétente, notamment la CNIL en France (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "7. Informations importantes pour les résidents de Californie",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.1. Au titre du California Consumer Privacy Act (CCPA), les catégories collectées, utilisées et partagées au cours des 12 derniers mois sont celles décrites ci-dessus, pour les finalités indiquées. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. Nous n’avons pas vendu d’informations personnelles contre de l’argent ou toute autre contrepartie ayant une valeur. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. Vous pouvez demander l’accès, la suppression et des informations sur nos pratiques selon la section 6. Nous vérifions les demandes et pouvons exiger la preuve qu’un mandataire est autorisé à agir pour vous. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. L’exercice de vos droits n’affectera ni les prix ni la qualité du service, sauf lorsque la loi le permet. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "8. Modifications de la présente politique de confidentialité",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.1. Nous pouvons modifier la présente politique de confidentialité de notre propre initiative à tout moment. Si des modifications importantes de la présente politique sont susceptibles d’affecter le traitement de vos données à caractère personnel, nous vous les communiquerons par un moyen que nous utilisons habituellement pour communiquer avec vous (par exemple, par e-mail ou au moyen d’un message sur la plateforme). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. Nous vous invitons à consulter la dernière version de la présente politique de confidentialité sur notre site web (https://agoracitizen.network/). La politique de confidentialité indique la date de sa dernière modification. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. Avez-vous des questions ?"],
          },
          {
            tag: "p",
            children: [
              " Contactez notre responsable de la confidentialité : ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  he: {
    title: "מדיניות פרטיות",
    automatedTranslationNotice: {
      title: "תרגום אוטומטי",
      statement:
        "מדיניות פרטיות זו תורגמה באופן אוטומטי. הנוסח באנגלית הוא הנוסח המחייב היחיד, והוא בלבד גובר במקרה של אי־התאמה כלשהי.",
      viewEnglish: "הצגת הנוסח המחייב באנגלית",
      viewTranslation: "הצגת התרגום",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network מפותחת בידי ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          ' ZKorum SAS ("Agora", "אנו" או "אנחנו") אחראית לנתונים האישיים המתוארים בהודעה זו. ',
        ],
      },
      {
        tag: "p",
        children: [
          " ליצירת קשר: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". תושבי קליפורניה: ראו סעיף 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["חשיפת תוכן ורשומות השתתפות"],
          },
          {
            tag: "p",
            children: [
              " תוכן ותוצאות שפורסמו הם בדרך כלל פומביים, בכפוף להגבלות גישה. שיחות שאינן מופיעות ברשימות עשויות להישאר נגישות בקישור; אי־הכללה בחיפוש אינה הופכת אותן לחסויות. ",
            ],
          },
          {
            tag: "p",
            children: [" תוכלו לגלוש ללא חשבון. כדי להשתתף: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["אורחים:"],
                  },
                  " כשמותר, ניתן להשתתף באמצעות חשבון המבוסס על מכשיר. אובדן המפתחות השמורים עלול למנוע גישה. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["חשבונות רשומים:"],
                  },
                  " שיטות האימות הזמינות כוללות: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["כתובת דואר אלקטרוני:"],
                          },
                          " קוד חד־פעמי מוכיח בעלות על הכתובת, לא זהות או ייחודיות. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["מספר טלפון:"],
                          },
                          " מאומת באמצעות קוד חד־פעמי הנשלח ב־SMS ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": אימות המבוסס על דרכון באמצעות הוכחת אפס־ידע (ZKP) ",
                        ],
                      },
                    ],
                  },
                  " שיחות עשויות לדרוש שיטה מסוימת. אימות דרכון חושף מידע זכאות, לא את תמונת הדרכון, מספרו, שמכם או תצלומכם. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["שדרוגי חשבון:"],
              },
              " פעילות אורח שעומדת בתנאי המיזוג יכולה להחליף בחירות שביטלתם לחלוטין בחשבון הרשום שלכם. הבחירות הנוכחיות בחשבון הרשום מקבלות עדיפות, וכך גם כל תשובה כפי שנשמרה בו, גם אם טרם הושלמה. ההיסטוריה השמורה תישאר נפרדת. המיזוג סוגר את חשבון האורח לצמיתות. אנו מוחקים מהמערכות הפעילות את הנתונים הפרטיים שנותרו בחשבון האורח בתוך 15 ימים ממועד המיזוג, בכפוף לחריגים המפורטים להלן בנוגע לשמירת נתונים. לא ניתן למזג שני חשבונות רשומים. ",
            ],
          },
          {
            tag: "p",
            children: [
              " שם המשתמש שבחרתם או שנוצר עבורכם עשוי להופיע עם תוכן שפורסם; אין חובה שיהיה שמכם האמיתי. ",
            ],
          },
          {
            tag: "h3",
            children: ["מי יכול לראות את המידע שלכם?"],
          },
          {
            tag: "p",
            children: [" הגישה תלויה בפעילות ובהרשאות: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "תוכן שפורסם, תוצאות, שמות משתמש ופרטי קשר של מיזמים וארגונים עשויים להיות פומביים, מועתקים או מאונדקסים.",
                ],
              },
              {
                tag: "li",
                children: [
                  "פרטי אימות, מפתחות פרטיים והגדרות חשבון אינם מתפרסמים.",
                ],
              },
              {
                tag: "li",
                children: [
                  " השתתפות מקושרת לחשבון עד ניתוק הקישור. משתתפים יכולים לאחזר את הקצאות QV שלהם; שמירת קלט QV אינה מפרסמת הצבעות אישיות ואינה מאפשרת ייצוא שלהן. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " עובדי Agora המורשים בודקים דיווחים, את חשבון המדווח, תוכן רלוונטי, תרגומים, תמונות, קישורים והחלטות פיקוח. רק בדיווחים על הצהרות ותשובות שפורסמו, כולל של מארגנים, מנחי הפעילות מקבלים סיבה והסבר, ללא פרטי חשבון המדווח או מצב הבדיקה של Agora. הימנעו מפרטים מזהים. ללא גישה כתבו אל legal@zkorum.com. בדיווחים חדשים נשמרות בדרך כלל ראיות והסברים במשך 180 ימים מסיום הבדיקה, ורשומות ביקורת מוגבלות במשך 12 חודשים מסיומה או עד תום ההגבלות, לפי המאוחר. דרישות משפטיות או חקירות מתועדות עשויות להאריך תקופות אלו. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: ["איזה מידע על ההשתתפות שלי אפשר להוריד?"],
          },
          {
            tag: "p",
            children: [
              "תוכלו לבקש חוברת עבודה אחת של Excel‏ (XLSX) או קובץ ZIP ובו טבלאות Parquet לניתוח. אותם כללי פרטיות חלים על שני הפורמטים. ההרשאות שלכם קובעות מה תוכלו להוריד.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["כל מי שיש לו גישה לשיחה. "],
                  },
                  "כאשר הייצוא מופעל, משתמשים רשומים ואורחים שהחשבון שלהם מקושר למכשיר יכולים להוריד את ההיגדים הגלויים ואת מועדי פרסומם, גם אם לא השתתפו בשיחה. הקובץ כולל את סיכומי ההצבעות ואת התוצאות של קבוצות הדעה והסקרים, ככל שהם זמינים בדוח. בתוצאות סקר פומביות ייתכן שיוסתרו נתונים הנוגעים למספר קטן של משיבים. הקובץ הפומבי אינו מציג את שמות המשתמש של המשתתפים, את ההצבעות או התשובות האישיות שלהם או את רשימת החברים בכל קבוצה.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["מארגנים בעלי הרשאות ברמת הבעלים. "],
                  },
                  "אם הקול שלכם נספר בדוח מיפוי, המארגנים יכולים לקשר את שם המשתמש שלכם להיגדים, לקבוצות דעה ולתשובות לסקר, כולל טקסט שהוספתם לפי בחירה. התשובות לסקר הפרויקט משמשות בכל פעילויות הפרויקט ונכללות בייצוא נתונים אישיים מרגע שתועדה השלמת הסקר. תשובות לסקר הפעילות עשויות להופיע גם אם לא סיימתם אותו. בפירוט התוצאות לציבור הטקסט שלכם לעולם אינו מוצג. ",
                  "המארגנים רואים אילו אפשרויות בחרתם, על אילו שאלות דילגתם, תיעוד של השלמת הסקר גם לאחר מחיקת התשובות ונתוני ספירה גם במספרים קטנים. אם תמשיכו בלי לענות על שאלת רשות, יירשם שדילגתם עליה. חזרה לאחור או סגירת הסקר לא ישנו את התשובה לשאלה הנוכחית. המארגנים יכולים לבקש את ההצבעות שנספרו בצירוף ההיגד, הבחירה (הסכמה, אי־הסכמה או חוסר ודאות) ומועד ההצבעה, אם הוא זמין.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "בתוך כל קובץ ייצוא, מספר משתתף אחד מקשר בין הרשומות שלכם. אפילו בקובץ פומבי אפשר להשוות בין היגד וחותמת הזמן שלו לבין המידע המוצג ב־Agora ולמצוא את שם המשתמש שלכם. איננו מייצאים פרטי כניסה או אימות, אך התוכן שכתבתם עלול לזהות אתכם.",
            ],
          },
          {
            tag: "p",
            children: [
              "אם הנתונים נקראים לצורך ייצוא לאחר משיכת התשובות או מחיקת החשבון, התשובות לא ייכללו בקובץ. מחיקת תשובה לשאלת רשות עשויה להשאיר סימון שדילגתם עליה. אם התשובות כבר נקראו לצורך ייצוא, הן עדיין עשויות להיכלל בקובץ גם אם יהיה מוכן רק בהמשך. סיכומים קודמים וקבצים קיימים עשויים להישמר (סעיף 4.4). כל מי שברשותו קישור תקף להורדה יכול להשתמש בו. הנמענים יכולים לשמור או לשתף עותקים שאין באפשרותנו לקחת בחזרה (סעיף 3.6). לפני כל מסירה חדשה של מידע נסביר איזה מידע נמסור ולמי, ונקבל הסכמה ככל שנדרש על פי דין.",
            ],
          },
          {
            tag: "h3",
            children: ["מעבר מתוכנן ל־AT Protocol"],
          },
          {
            tag: "p",
            children: [
              " מעבר אפשרי ל־AT Protocol עשוי לשתף תוכן פומבי, הצבעות אישיות ומזהים עם שירותים עצמאיים שאינם בשליטת Agora, לרבות מחוץ לאזור הכלכלי האירופי (EEA). ",
            ],
          },
          {
            tag: "p",
            children: [
              " ההסדרים לשיחות מוגבלות טרם הוכרעו. בקרות גישה אינן הצפנה מקצה לקצה ואינן יכולות למנוע מקוראים מורשים להעתיק נתונים. ",
            ],
          },
          {
            tag: "p",
            children: [
              " לפני המעבר נסביר את השינויים והאפשרויות, נעדכן הודעה זו ונקבל הסכמה נדרשת. אין בכך היתר לפרסם השתתפות קיימת בעלת גישה מוגבלת. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["שירותי צדדים שלישיים"],
          },
          {
            tag: "p",
            children: [
              " ספקים מעבדים מידע הנחוץ לשירותיהם, לרבות כתובות רשת. הודעותיהם מסבירות את העיבוד שלהם: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (גלובלי) לצורך הוכחות זהות באפס־ידע. עשוי לעבד כתובות IP לצורכי אבטחה ותפעול השירות. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " מקבלת את מספרכם המלא לאימות ב־SMS ולמניעת שימוש לרעה. Agora שומרת גיבוב מוגן ומידע חלקי על המספר והמדינה. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " מעבדת אותות רשת ודפדפן לזיהוי שימוש לרעה ולשיפור השירות. שירותי תיווך ואבטחה שהופעלו מטפלים גם בתעבורה ובתוכן. ראו את ",
                  {
                    tag: "a",
                    children: ["נספח הפרטיות של Turnstile"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " מספקת שירותי אירוח, אחסון, דואר אלקטרוני ואבחון, בדרך כלל באירלנד. לשליחת דואר אלקטרוני נדרשים כתובות הנמענים ותוכן ההודעות. בארצות הברית, מודל Amazon Ergo ב־Bedrock משתמש בתשובות שנבחרו, כולל תשובות שרק המנחים יכולים לראות, כדי לנסח ולבדוק את ההיגדים המוצעים. גם מודל Mistral Large פועל בארצות הברית ומציע היגדים ראשוניים לפי בקשה. אם האפשרות לתיאור קבוצות הדעה באמצעות בינה מלאכותית פעילה בהגדרות המארגנים, המודל גם יוצר ומתרגם את שמות הקבוצות ואת סיכומי עמדותיהן. רישום מלא של הקלט והפלט של Bedrock מושבת. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " מעבדת טקסט בארצות הברית לתרגום אופציונלי ולזיהוי שפה כחלופה. לתרגום תיאורי הקבוצות פונים תחילה ל־Mistral Large ובמידת הצורך ל־Google. לא ניתן להשבית זיהוי אוטומטי, גם כשהתרגום כבוי. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " מספקת ניתוח נתוני שימוש ללא עוגיות, על סמך מידע על דפים ומידע טכני, לא פרטי אימות או טיוטות. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " מקבלת אבחון ושחזורים ממוסכים של אינטראקציות המופעלים בעקבות שגיאה, דרך התצורה שלנו באיחוד האירופי, לרבות מידע על דפדפן, דף, נתיב, אינטראקציות ורשת. מיסוך אינו מבטיח אנונימיות. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Reacher המתארח אצלנו בודק את תקפות הדואר האלקטרוני באמצעות כתובתכם המלאה ועשוי לפנות לשרתי דואר או לספקי אימות. בקשות AI ותרגום אינן מצרפות מזהי חשבון ופרטי קשר, אך אינן מסירות מידע מזהה מתוך הטקסט. ",
            ],
          },
          {
            tag: "h3",
            children: ["עוגיות וניתוח נתוני שימוש"],
          },
          {
            tag: "p",
            children: [
              " איננו משתמשים בעוגיות פרסום או מעקב בין אתרים ואיננו מוכרים נתונים לצורכי פרסום. ",
            ],
          },
          {
            tag: "p",
            children: [
              " אחסון הדפדפן מחזיק מפתחות, מידע מושב, העדפות וטיוטות עד לניקויו. שמירה מקומית כשלעצמה אינה מעלה טיוטות; שליחה, ייבוא או עיבוד AI שהתבקש שולחים את הקלט הרלוונטי. מחיקה בשרת אינה יכולה למחוק כל עותק מקומי במכשיר. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. מתי חלה מדיניות פרטיות זו?"],
          },
          {
            tag: "p",
            children: [
              " הודעה זו חלה כשאתם משתמשים באתר או ביישומים שלנו, או פונים אלינו. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. אילו נתונים אישיים אנו מעבדים ומדוע?"],
          },
          {
            tag: "p",
            children: [
              " אנו מקבלים נתונים מכם, ממכשירכם וממארגנים או מייבואים. הטבלה מפרטת מטרות ובסיסים משפטיים; סעיף 6 מסביר את זכויותיכם. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["אילו נתונים אישיים?"],
                      },
                      {
                        tag: "th",
                        children: ["מדוע?"],
                      },
                      {
                        tag: "th",
                        children: ["מהו הבסיס המשפטי?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["מזהי מכשיר ומושבים"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " מזהי מפתח ציבורי, מידע על דפדפן ומכשיר ומצב מושב, לצורך אימות ומניעת שימוש לרעה. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["אינטרס לגיטימי"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["רשומות כרטיסים לאירועים שהוצאו משימוש"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " מזהי אימות היסטוריים, תאריכים ומטא־נתונים; אינם משמשים עוד לגישה או לזכאות. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["אינטרס לגיטימי"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["נתוני אימות — מספר טלפון"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " אימות מספר, גיבוב מוגן, מידע חלקי על המספר והמדינה ורשומות למניעת שימוש לרעה, לצורכי אימות. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["אינטרס לגיטימי"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "נתוני אימות — הוכחת אפס־ידע המבוססת על דרכון (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " מזהה ייחודיות הנגזר מדרכון, אזרחות, מין והוכחת עמידה בסף גיל, לבדיקות זכאות ובעלות, ללא תאריך לידה מלא. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["אינטרס לגיטימי"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["מידע על החשבון"],
                          },
                          " (שם משתמש, שפות, העדפות, מצב והרשאות) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " לניהול החשבון, ההעדפות, ההרשאות וההתראות שלכם. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["הסכמתכם"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["פעולות שאתם מבצעים"],
                          },
                          " (שיחות, הצהרות, הצבעות הסכמה/אי־הסכמה/דילוג, בחירות בסקרים, השוואות הטוב ביותר/הגרוע ביותר ו־pairwise והקצאות נקודות להצבעה ריבועית) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " תוכן, בחירות וחותמות זמן לצורך השתתפות ותוצאות. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["הסכמתכם"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["כתובת IP"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" להגנה על השירות ולמניעת מתקפות. "],
                      },
                      {
                        tag: "td",
                        children: ["אינטרס לגיטימי"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["נתונים טכניים פסאודונימיים"],
                          },
                          " (מזהים, שגיאות, ספירות, מדידות זמן והקשר טכני) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " לצורך אמינות ואבטחה. יומני תשתית וספקים עשויים להכיל גם הקשר של רשת, בקשות או מסד נתונים. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["אינטרס לגיטימי"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["תקשורת"],
                          },
                          " (פרטי קשר, הודעות, דיווחים ותאריכים) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " לתקשורת עמכם ולטיפול בבקשות או בדיווחים. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" אינטרס לגיטימי בתקשורת עמכם. "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["הנתונים האישיים המוזכרים לעיל."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " לעמידה בחובות חוקיות ובבקשות חוקיות של רשויות. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["חובתנו החוקית."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["הנתונים האישיים המוזכרים לעיל."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " למניעת הונאה, הודעות בלתי רצויות ופעילות בלתי מורשית. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["חובתנו החוקית."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["הנתונים האישיים המוזכרים לעיל."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["כדי להתגונן בהליכים משפטיים."],
                      },
                      {
                        tag: "td",
                        children: [
                          " אינטרס לגיטימי בהתגוננות מפני תביעות משפטיות. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["הנתונים האישיים המוזכרים לעיל."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " לצורך מיזוג, רכישה או פיצול, לרבות עם צדדים מחוץ לאיחוד האירופי. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " האינטרס הלגיטימי שלנו להתקשר בעסקאות עסקיות. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["נתוני שדרוג ומיזוג חשבון"],
                          },
                          " (תוכן משתמשים, מכשירים והעדפות) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" להעברת פעילות אורח לחשבון רשום. "],
                      },
                      {
                        tag: "td",
                        children: ["הסכמתכם והאינטרס הלגיטימי שלנו."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["אימות באמצעות דואר אלקטרוני"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "כתובת, שיוך לחשבון ולמכשיר, קודי אימות ומצבם ורשומות מניעת שימוש לרעה, לצורך אימות.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "אינטרס לגיטימי באימות חשבונות ובמניעת שימוש לרעה.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["מידע נגזר של ניתוח ודירוג"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "קבוצות דעה, העדפות ותוצאות, באמצעות קלט מספרי אישי: מטריצות הצבעה של Polis, בחירות BWS/pairwise והקצאות נקודות QV.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "הסכמה להשתתפות ולניתוח, עם תנאי נוסף לנתונים רגישים כשנדרש. המשך שמירה לאחר ביטול הסכמה מחייב בסיס משפטי עצמאי.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["מיזמים, ארגונים, מסמכים וייבוא"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "הרשאות, פרטי קשר, קבצים ותוכן לצורכי ניהול. ייבואים עשויים לכלול הצהרות, הצבעות, מזהי משתתפים וחותמות זמן של מי שאינם משתמשים.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "ביצוע השירותים שהתבקשו; אינטרסים לגיטימיים בהפעלת מיזמים וייבואים מורשים, בכפוף לזכויות האנשים המושפעים ולכל תנאי משפטי נוסף הנדרש.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "זיהוי שפה אוטומטי, סיוע אופציונלי של בינה מלאכותית (AI) ותרגום דינמי",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "טקסט, טיוטות שלא פורסמו, הצהרות או סיכומים ומטא־נתוני עיבוד, לזיהוי שפה, לתרגום שהתבקש ולהצעות ותיאורי AI.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "הבסיס המשפטי של התוכן שביסוד הפעולה; הסכמה מסוימת כשנדרשת לעיבוד אופציונלי.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "עדכוני שיחה בדואר אלקטרוני, כאשר הם מופעלים",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "כתובות, העדפות, שפה, היסטוריית מסירה, קישורי פעולה וביטולי הרשמה או תלונות, לעדכונים שנבחרו ולניהול המסירה.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "הסכמה ככל שהיא נדרשת לעדכונים אופציונליים; ביצוע פעולות העדפה שהתבקשו; אינטרסים לגיטימיים בתקינות המסירה ובמניעת הודעות בלתי רצויות או פוגעניות.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "רשומות מחיקה ורשומות מתיקים שהגישה אליהם מוגבלת",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "בקשות, בדיקות בעלות, מועדים וראיות מוגבלות על תיקים וניקוי, למחיקה ולמניעת השבה של נתונים שנמחקו.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "בקשתכם, חובות חוקיות ואינטרסים מוצדקים של אבטחה או תביעות משפטיות.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "תוכן ודפוסי הצבעה עשויים לחשוף דעות פוליטיות או מידע רגיש אחר, המחייב תנאי משפטי מתאים, לרבות הסכמה מפורשת כשנדרשת. הימנעו ממידע אישי מיותר על עצמכם או על אחרים.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. עם מי אנו משתפים את נתוניכם האישיים?"],
          },
          {
            tag: "p",
            children: [" 3.1. בהתאם לתכונה ולהרשאות, מקבלי המידע כוללים: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["אתכם, לגישה לחשבון ולבקשות למימוש זכויות;"],
              },
              {
                tag: "li",
                children: [
                  "מבקרים, למידע פומבי ולייצואים המותרים שתוארו לעיל;",
                ],
              },
              {
                tag: "li",
                children: [
                  "מארגנים וצוות מורשים, לניהול, לתשובות מוגבלות, לייצוא ולפיקוח על תוכן. מארגנים אחראים לשימוש ולאיסוף הנוספים שלהם;",
                ],
              },
              {
                tag: "li",
                children: [
                  "אנשינו וספקינו, בכפוף להגבלות גישה ולהסדרי עיבוד מתאימים; וכן",
                ],
              },
              {
                tag: "li",
                children: [" רשויות כשהחשיפה נדרשת לפי דין. "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. עיבוד מחוץ ל־EEA כולל AI ותרגום בארצות הברית ושירותי אימות ואבטחה גלובליים. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. כשנדרש, העברות מסתמכות על החלטות נאותות או מסגרות מאושרות החלות עליהן, או על סעיפים חוזיים סטנדרטיים עם אמצעי אבטחה רלוונטיים. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. פנו ל־legal@zkorum.com לפרטים על מקבלים ומיקומים ועל אמצעי ההגנה החלים על העברות, לרבות אמצעים חוזיים. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. אנו עשויים לשמור או לשתף נתונים מצרפיים אנונימיים. הסרת קישורים לחשבון אינה כשלעצמה מבטיחה אנונימיות: טקסט מזהה, דפוסים ותוצאות של קבוצות קטנות נשארים נתונים אישיים. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. אנו נותנים הוראות מחיקה, תיקון והגבלה והודעות למקבלים כנדרש, אך איננו יכולים למחוק מרחוק הורדות, פרסומים או עותקי מנועי חיפוש עצמאיים. ספקים עשויים לשמור רשומות למטרות חוקיות משלהם. תשובה למארגן משתפת עמו את כתובת הדואר האלקטרוני ואת ההודעה שלכם.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. למשך כמה זמן אנו שומרים את נתוניכם האישיים?"],
          },
          {
            tag: "p",
            children: [
              " 4.1. אנו שומרים נתוני חשבון כל עוד הם נחוצים למטרות סעיף 2. ביטול הסכמה מסיים עיבוד המבוסס עליה, אלא אם חל בסיס משפטי עצמאי. סעיף 6.7 מסביר כיצד מוחקים חשבון. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. עם אישור הבקשה למחיקת החשבון, הגישה לחשבון נפסקת מיד וההשתתפות שלכם לא תיכלל עוד בחישובים חדשים בזמן אמת. הצהרות אישיות מוסתרות מהתצוגות העדכניות. נקודות ביקורת ותמונות מצב שנשמרו עשויות לכלול נוסחי הצהרות שמותר להציג ואת תרגומיהן, ללא שם המשתמש שלכם או קישור לפרופיל שלכם. הקלט המספרי והתוצאות שנשמרו אינם משתנים. תוצאות פתוחות מתעדכנות באופן אסינכרוני. אנו מוחקים לצמיתות את החשבון שלכם ואת נתוני החשבון הפרטיים שלכם מהמערכות הפעילות בתוך 15 ימים מאישור הבקשה. המחיקה עשויה להתחיל מיד ואי אפשר לבטל אותה. ",
            ],
          },
          {
            tag: "p",
            children: [
              "אנו שומרים ללא הגבלת זמן את הקלט המספרי ששימש לתוצאות שנשמרו, לצורך ניתוח הצבעות וחישוב מחדש, ומסירים קישורים לחשבון בניקוי הסופי.",
            ],
          },
          {
            tag: "p",
            children: [
              "הניקוי מתבצע ללא דיחוי בלתי מוצדק מרגע שניתן למחוק את הנתונים לצמיתות. עיכובים בניקוי אינם מאריכים מועדים הקבועים בדין.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. הקלט שנשמר הוא זה ששימש לתוצאות שנשמרו, לא כל הצבעה או חישוב. מחיקה רגילה אינה מחשבת מחדש מספרים שנשמרו; תיקונים נפרדים או ניתוח חוזר עשויים לשנותם. תיאורי AI היסטוריים אינם נכתבים מחדש אוטומטית; קטעים מזהים נשארים כפופים לזכויות מחיקה. מחיקה לפי דין מסירה את הפלט והתרגומים המושפעים או מוחקת מהם מידע, ללא יצירת תחליף. פתיחה מחדש אינה כוללת השתתפות שנמחקה או שקישורה נותק לצמיתות. מחיקת שיחה או מיזם מסירה תוצאות וקלט שבבעלותם הבלעדית. ",
            ],
          },
          {
            tag: "p",
            children: [
              "תוצאות של פעילות סגורה מחושבות תמיד לפי הנתונים שנשמרו בעת הסגירה. החלטות ניהול תוכן עשויות לעדכן את תוצאת הסגירה באותו קישור לנקודת הביקורת; עם הפתיחה מחדש התוצאה בקישור מתקבעת. כדי לחשב מחדש את תוצאות הסקר לפי קבוצת דעה, בהשוואות בין האפשרות הטובה ביותר לגרועה ביותר ובהשוואות בזוגות, אנו עשויים לשמור בחירות מאומתות בסקר המקושרות למספר משתתף מקומי לנקודת הביקורת. רשומות אלה אינן מכילות מלל חופשי ואינן מפרסמות בחירות אישיות. הדבר חל על תשובות הבחירה בסקר הפרויקט ובסקר הפעילות. בהצבעה ריבועית נשמרות רק הבחירות המשמשות בדירוגים שהוגדרו, בשיוך למספר פתק הצבעה מקומי לחישוב הסגירה. משיכת תשובה מפסיקה את השימוש בה בחישובים חיים עתידיים, אך אינה מוחקת את הבחירות שנשמרו לחישוב הסגירה הזה. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. קבצים נשארים כל עוד המיזם שלהם או שימוש משותף תקף אחר זקוקים להם. ייצואים קיימים עשויים להכיל תוכן שנמחק לאחר מכן; ההורדות פוקעות לכל המאוחר 30 ימים לאחר היצירה, ללא הארכה. מחיקה רגילה אינה משכתבת אותם; ייצואים חדשים משקפים את מצב המחיקה הנוכחי. קבצים שפג תוקפם מנוקים בהקדם. בקשות מחיקה מסוימות מטופלות לפי סעיף 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. קודי אימות ואסימוני פעולה פוקעים ומנוקים. רשומות נחוצות למניעת שימוש לרעה ולהוצאת אמצעי אימות משימוש נשארות למטרת ההגנה שלהן.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. העדפות דואר אלקטרוני, ביטולי הרשמה ורשומות מסירה נשארים לכיבוד הבחירות ולטיפול בכשלים. מחיקת חשבון מבטלת את קישוריכם ומסירה פרטי נמען שאינם נחוצים. נתוני אירועי מסירה גולמיים מנוקים לאחר עיבוד או פתרון כשל.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. יומני היישום ומסד הנתונים שלנו ב־CloudWatch נשמרים לתקופה מתגלגלת של 180 ימים; תקופות הספקים משתנות. מחיקת חשבון אינה מוחקת כל יומן. ראיות מוגבלות לתמיכה, פיקוח על תוכן, אבטחה או צורך משפטי עשויות להישאר זמן רב יותר למטרתן המסוימת, לא כארכיון של החשבון כולו.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. נתונים שנמחקו עשויים להישאר בגיבויים מוגבלים עד 30 ימים לאחר הסרתם בפועל מהמערכת הפעילה, ללא זמינות לשימוש רגיל. העתקה או שחזור אינם מתחילים תקופה זו מחדש; הוראות המחיקה מוחלות מחדש לפני חשיפת נתונים משוחזרים.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. בגלישה כאורחים ההיסטוריה נשארת בכרטיסייה הנוכחית. הכניסה לחשבון אינה מוסיפה אליו את הביקורים האלה. בזמן החיבור לחשבון אנחנו שומרים את המזהים של הפרויקטים והפעילויות שפתחת ואת מועד הביקור האחרון בכל אחד מהם, כדי להציג את ההיסטוריה במכשירים השונים שלך. כל רשומה נמחקת 30 יום לאחר הביקור האחרון באותו פרויקט או באותה פעילות. התרומות והתשובות הקיימות שלך לסקרים משמשות להצגת המקומות שבהם השתתפת. רק רשומת הביקור נמחקת, ולא התרומות או התשובות שלך. כדי להגן על פרטיותן של פעילויות שאינן מופיעות ברשימה, אנו עשויים להשתמש בביקורים האחרונים וברישומי ההשתתפות שלך כדי להימנע משיתוף קישורים עם מי שלא ניגשו לפעילויות אלה בעבר.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. כיצד אנו שומרים על אבטחת נתוניכם האישיים?"],
          },
          {
            tag: "p",
            children: [
              " אנו משתמשים בבקרות גישה מידתיות, בהצפנה, בגיבויים מוגבלים, במזעור נתונים ובניטור אבטחה. האימות משתמש בקודי אימות ובמפתחות קריפטוגרפיים, לא בסיסמאות חשבון שמורות. שום שירות אינו יכול להבטיח אבטחה מוחלטת. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. זכויותיכם בנוגע לנתוניכם האישיים"],
          },
          {
            tag: "p",
            children: [
              " 6.1. השתמשו בבקרות החשבון או פנו ל־legal@zkorum.com, גם לגבי נתונים מיובאים של מי שאינם משתמשים. אנו מאמתים זהות או בעלות באופן מידתי, לא בהכרח באמצעות מסמכי זיהוי. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. בהתאם לעיבוד ולבסיס המשפטי, עומדות לכם הזכויות הבאות: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["הזכות לגשת לנתוניכם"],
              },
              {
                tag: "li",
                children: ["הזכות לתקן את נתוניכם"],
              },
              {
                tag: "li",
                children: ["הזכות להתנגד לעיבוד נתוניכם האישיים"],
              },
              {
                tag: "li",
                children: ["הזכות להגביל את עיבוד הנתונים"],
              },
              {
                tag: "li",
                children: ["הזכות למחיקת נתוניכם"],
              },
              {
                tag: "li",
                children: ["הזכות לבטל הסכמה שנתתם בעבר"],
              },
              {
                tag: "li",
                children: ["הזכות לנייד את נתוניכם"],
              },
              {
                tag: "li",
                children: [" הזכות להגיש תלונות לרשות המוסמכת להגנת נתונים. "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. אנו מסבירים כל הגבלה על זכויות אלה המותרת או הנדרשת לפי דין. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. בקשות למימוש זכויות הן ללא תשלום. אנו משיבים ללא דיחוי בלתי מוצדק, בדרך כלל בתוך חודש. מורכבות או ריבוי בקשות עשויים לחייב עד חודשיים נוספים; נסביר כל הארכה במהלך החודש הראשון. בבקשות חסרות בסיס בעליל או מופרזות, עלינו להצדיק כל סירוב חוקי או תשלום סביר. תקופות המענה אינן מצדיקות עיכוב במחיקה נדרשת. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. במסגרת הרשאותיכם, הבקרות מאפשרות לנהל תוכן והעדפות ולבטל או לשנות השתתפות נתמכת, בכפוף לכללי פעילות פתוחה או סגורה. מחיקת חשבון ומחיקת תוכן הן פעולות נפרדות. להסרת הטקסט גם מנקודות ביקורת שנשמרו, נהלו את התוכן לפני מחיקת החשבון. מחיקת תוכן מפורשת מסירה טקסט, גרסאות, תרגומים וייחוס. בקשות מחיקה לפי דין אינן מחייבות מחיקה ידנית של כל תרומה. ",
            ],
          },
          {
            tag: "p",
            children: [
              "לאחר השלמת חישוב תוצאות הסגירה, אם האפשרות זמינה, ניתן למשוך בנפרד כל הצבעה בפעילות מיפוי או כל תשובה להשוואה. בהצבעה ריבועית ניתן למשוך רק את פתק ההצבעה כולו. הנתונים שמשכתם לא ייכללו בחישובים חדשים בזמן אמת, בלי למחוק נתונים שנשמרו או התאמה אישית בתוצאות קודמות. בפעילויות פתוחות או שנפתחו מחדש, משיכת התשובות לסקר הפעילות מפסיקה את ספירת הקולות שלכם באותה פעילות. משיכת התשובות לסקר הפרויקט מפסיקה את ספירת הקולות שלכם בכל פעילויות הפרויקט הפתוחות או שנפתחו מחדש. סקרים אחרים לא יושפעו. ",
            ],
          },
          {
            tag: "p",
            children: [
              "לאחר השלמת חישוב תוצאות הסגירה, משיכת תרומה אינה משנה את המספרים שפורסמו. לא ניתן להצביע שוב עד לפתיחה מחדש. עם הפתיחה מחדש התרומה שנמשכה אינה נספרת. לאחר ניתוק סופי, בקרות החשבון אינן מאפשרות לאחזר, לשנות או לבטל רשומות מספריות שקישורן נותק, וגם חשבון חדש אינו יכול להשיב אותן.",
            ],
          },
          {
            tag: "p",
            children: [
              "לפני מחיקת פרויקט יש למחוק את הפעילויות שפורסמו בו. מחיקת הפרויקט מסירה גם את הטיוטות והמסמכים שלו. אי אפשר לבטל אף אחת משתי הפעולות. אפשר למחוק ארגון רק כשאין עוד פרויקטים בבעלותו.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. רשומות אבטחה:"],
          },
          {
            tag: "p",
            children: [
              " רשומות מוגבלות למניעת שימוש לרעה, חסימת אמצעי אימות, ביטול הרשמה וראיות למחיקה, אבטחה או צורך משפטי עשויות להישאר למטרותיהן המסוימות — לא הוכחות אימות מלאות, סודות אימות או עותק כללי של חשבונכם שנמחק. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. כיצד למחוק את חשבונכם:"],
          },
          {
            tag: "p",
            children: [
              " בקשו מחיקה באמצעות בקרות החשבון. אם אתם מנהלים פעילים בארגון ואין בו מנהל פעיל נוסף, העבירו את ניהולו לאחרים או מחקו אותו בפעולה נפרדת לפני מחיקת חשבונכם. אם נדחה את בקשתכם, חשבונכם יישאר פעיל. סעיף 4 מסביר מה מוסתר, נמחק או נשמר. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["עם אישור הבקשה:"],
                  },
                  " לא ניתן לבטל את מחיקת החשבון. המושבים מבוטלים, החברות בארגונים מסתיימת, ומשלוח הודעות דואר אלקטרוני ועיבוד פרטי הקשורים לחשבון נפסקים. פעולות שכבר נשלחו לביצוע עשויות להסתיים. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["אם תירשמו מחדש:"],
                  },
                  " תוכלו להשתמש מיד באותו אמצעי אימות, אם הוא מתאים להרשמה, בכפוף להליך האימות הרגיל. ייפתח לכם חשבון חדש, ללא החברות הקודמת בארגונים וללא ההשתתפות הקודמת שלכם. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["במהלך הניקוי הסופי:"],
                  },
                  " אנו מוחקים את נתוני החשבון הפרטיים ומסירים קישורים מיותרים לחשבון. בתוצאות שנשמרו עדיין עשויים להופיע נוסחי הצהרות שמותר להציג ותרגומים קיימים שלהן, ללא שם המשתמש שלכם או קישור לפרופיל שלכם. אם מחקתם את ההצהרה עצמה, הטקסט והתרגומים שלה נשארים מוסתרים גם בתוצאות שנשמרו. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "ארגונים, מיזמים ופעילויות, הקרדיטים הפומביים והלוגואים שלהם, וכן תרומות של אחרים, נשארים לאחר מחיקת החשבון. הצהרות פתיחה שבבעלות מיזם נשארות ללא ייחוס פומבי אליכם. מחיקת פריטים אלה מחייבת הרשאה נפרדת.",
            ],
          },
          {
            tag: "p",
            children: [
              " אין צורך להמתין לניקוי המתוכנן כדי להגיש בקשת מחיקה מכוח הדין. מחיקת חשבון אינה ויתור על זכויותיכם להגנת נתונים לפי דין. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. הגישו תלונה ל־ ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " או ישירות לרשות מוסמכת להגנת נתונים, לרבות CNIL בצרפת (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. מידע חשוב לתושבי קליפורניה"],
          },
          {
            tag: "p",
            children: [
              " 7.1. לפי חוק פרטיות הצרכן של קליפורניה (CCPA), הקטגוריות שנאספו, שימשו ושותפו ב־12 החודשים האחרונים הן אלה שתוארו לעיל, למטרות שצוינו. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. לא מכרנו מידע אישי תמורת כסף או תמורה אחרת בעלת ערך. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. תוכלו לבקש גישה, מחיקה ומידע על נהלינו באמצעות סעיף 6. אנו מאמתים בקשות ועשויים לדרוש הוכחה שנציג מוסמך לפעול בשמכם. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. מימוש זכויות לא ישפיע על מחירים או על איכות השירות, אלא כשמותר לפי דין. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. שינויים במדיניות פרטיות זו"],
          },
          {
            tag: "p",
            children: [
              " 8.1. אנו רשאים לשנות מדיניות פרטיות זו ביוזמתנו בכל עת. אם שינויים מהותיים במדיניות פרטיות זו עשויים להשפיע על עיבוד נתוניכם האישיים, נודיע לכם עליהם בדרך שבה אנו מתקשרים עמכם בדרך כלל (למשל בדואר אלקטרוני או בהודעה בפלטפורמה). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. אנו מזמינים אתכם לקרוא את הגרסה העדכנית של מדיניות פרטיות זו באתר האינטרנט שלנו (https://agoracitizen.network/). מדיניות הפרטיות מציינת את התאריך שבו שונתה לאחרונה. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. האם יש לכם שאלות?"],
          },
          {
            tag: "p",
            children: [
              " פנו לאחראי הפרטיות שלנו: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  ja: {
    title: "プライバシーポリシー",
    automatedTranslationNotice: {
      title: "自動翻訳",
      statement:
        "本プライバシーポリシーは自動翻訳されたものです。英語版のみが正文であり、相違がある場合には英語版のみが優先して適用されます。",
      viewEnglish: "正文である英語版を表示",
      viewTranslation: "翻訳を表示",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Networkの開発元は ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          "です。 ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS（「Agora」または「当社」）は、本通知に記載する個人データについて責任を負います。 ",
        ],
      },
      {
        tag: "p",
        children: [
          " 連絡先： ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          "。カリフォルニア州居住者の方は第7節をご覧ください。 ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["コンテンツの公開範囲と参加記録"],
          },
          {
            tag: "p",
            children: [
              " 公開されたコンテンツと結果は、アクセス制限に従うことを条件として、原則公開されます。一覧非掲載の対話もリンクからアクセスできる場合があり、検索対象からの除外は機密性を保証しません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " アカウントなしで閲覧できます。参加方法は次のとおりです： ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["ゲスト："],
                  },
                  " 許可されている場合、端末ベースのアカウントで参加できます。保存された鍵を紛失すると、アクセスできなくなる場合があります。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["登録済みアカウント："],
                  },
                  " 利用可能な確認方法は次のとおりです： ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["メールアドレス："],
                          },
                          " ワンタイムコードはアドレスを管理していることを証明しますが、身元や一人につき一つであることを証明しません。 ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["電話番号："],
                          },
                          " SMSで送信されるワンタイムコードで確認します。 ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          "：パスポートに基づくゼロ知識証明（ZKP）による確認 ",
                        ],
                      },
                    ],
                  },
                  " 対話によっては特定の方法が必要です。パスポート確認では参加資格に関する情報を開示しますが、パスポート画像、番号、氏名や顔写真は開示しません。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["アカウントのアップグレード："],
              },
              " 登録済みアカウントで以前の選択をすべて取り下げた項目には、統合の対象となるゲストの参加記録を移行できます。登録済みアカウントの現在の選択が優先され、回答は未完了でも登録済みアカウント側の回答全体が優先されます。保存済みの履歴は別々に残ります。統合するとゲストアカウントは閉鎖され、復元できません。以下に定める保持の例外を除き、ゲストの非公開データのうち残っているものを統合から15日以内に稼働中のシステムから削除します。二つの登録済みアカウントを統合することはできません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 選択または自動生成されたユーザー名は、公開コンテンツとともに表示される場合があり、実名である必要はありません。 ",
            ],
          },
          {
            tag: "h3",
            children: ["誰が利用者の情報を見ることができますか？"],
          },
          {
            tag: "p",
            children: [" アクセスできる範囲は活動と権限によって異なります： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "公開コンテンツ、結果、ユーザー名、プロジェクト・組織の連絡先は、公開、複製または検索エンジンに登録される場合があります。",
                ],
              },
              {
                tag: "li",
                children: [
                  "認証情報、秘密鍵およびアカウント設定は公開しません。",
                ],
              },
              {
                tag: "li",
                children: [
                  " 参加情報は、切り離すまでアカウントに関連付けられます。参加者は自身のQV配分を取得できます。QV入力の保持は、個別の投票の公開や個別投票のエクスポートを可能にするものではありません。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Agoraの権限のある担当者は通報、通報者のアカウント、関連コンテンツ、翻訳、画像、リンク、モデレーションの判断を確認できます。公開された意見文や回答（主催者によるものを含む）の通報に限り、進行役にも理由と説明を共有します。通報者のアカウント情報やAgoraの審査状況は共有しません。個人を特定できる情報は書かないでください。ログインできない場合はlegal@zkorum.comにご連絡ください。新規通報の証拠と説明は通常、審査終了後180日間、限定的な監査記録は終了後12か月間または制限の終了までのいずれか遅い方まで保持します。記録された法的措置や調査のため延長する場合があります。 ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "私の参加について、誰がどのような情報をダウンロードできますか？",
            ],
          },
          {
            tag: "p",
            children: [
              "Excel ブック（XLSX）か、分析用の Parquet 形式の表をまとめた ZIP ファイルのどちらかを選べます。どちらの形式にも同じプライバシー上のルールが適用されます。ダウンロードできる情報は、ご自身の権限によって異なります。",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["対話にアクセスできる方："],
                  },
                  "エクスポートが有効な場合、登録利用者と端末に紐付いたゲストは、その対話に参加していなくても、表示されている意見文とその投稿日時をダウンロードできます。レポートに集計結果があれば、得票数、意見グループの結果、アンケートの集計値もファイルに含まれます。公開されるアンケート結果では、少人数の集計値が伏せられることがあります。公開ファイルには、参加者のユーザー名、個々の投票やアンケート回答、各グループの所属者は記載されません。",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["所有者権限を持つ主催者："],
                  },
                  "マッピングのレポートであなたの票が集計されると、主催者はユーザー名を意見文、所属する意見グループ、アンケート回答（任意で追記した文章を含む）と結び付けられます。プロジェクト共通の回答は各アクティビティで再利用され、回答完了が記録されると参加者別のエクスポートに含まれます。アクティビティのアンケートは未完了でも回答が含まれる場合があります。公開される集計の内訳に追記した文章は表示されません。",
                  "主催者は、選んだ項目、スキップした質問、少人数の集計値を確認できます。回答を消去しても完了記録は確認できます。任意の質問を空欄のまま進むとスキップとして記録されます。戻るか閉じると、現在の質問への回答は変更されません。主催者は、集計対象の各票について、意見文、選んだ回答（「同意」「同意しない」「わからない」）、記録日時（ある場合）の出力を依頼できます。",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "一つのエクスポート内では、同じ参加者番号で記録を結び付けられます。公開のエクスポートでも、意見文と投稿日時を Agora 上のユーザー名と照合できることがあります。ログインや本人確認の情報は出力しませんが、書いた内容から本人が特定される場合があります。",
            ],
          },
          {
            tag: "p",
            children: [
              "回答の取り下げやアカウント削除の後にデータを読み込むエクスポートでは、該当する回答は除外されます。任意の回答を消去すると、スキップの記録が残る場合があります。すでに回答を読み込んでいた場合は、ファイルの完成が後でも回答が含まれることがあります。以前の集計値や作成済みのファイルは残る場合があります（第4.4節）。有効なダウンロードリンクを持つ方はどなたでも利用できます。受領者はコピーを保管・共有でき、当社は回収できません（第3.6節）。新たな開示の前に、開示する情報と開示先を説明し、法令で必要な場合は同意を得ます。",
            ],
          },
          {
            tag: "h3",
            children: ["計画中のAT Protocolへの移行"],
          },
          {
            tag: "p",
            children: [
              " AT Protocolへの移行を行う場合、公開コンテンツ、個々の投票および識別子が、EEA域外を含むAgoraの管理外の独立したサービスと共有される可能性があります。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " アクセス制限付き対話の扱いは未定です。アクセス制御はエンドツーエンド暗号化ではなく、権限を持つ閲覧者によるデータの複製を防げません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 移行前に変更と選択肢を説明し、本通知を更新し、必要な同意を得ます。これは、既存のアクセス制限付き参加情報の公開を許可するものではありません。 ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["第三者のサービス"],
          },
          {
            tag: "p",
            children: [
              " 事業者は、ネットワークアドレスを含む、サービスに必要な情報を処理します。各事業者の通知に処理内容が記載されています： ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " （世界各地）は、ゼロ知識による本人確認の証明に用います。セキュリティおよびサービス運用のためにIPアドレスを処理する場合があります。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " はSMS確認と不正防止のため電話番号全体を受け取ります。Agoraは保護されたハッシュと、番号の一部・国の情報を保存します。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " は不正検出とサービス改善のためネットワーク・ブラウザーのシグナルを処理します。有効なプロキシ・セキュリティサービスも通信とコンテンツを扱います。次をご覧ください： ",
                  {
                    tag: "a",
                    children: ["Turnstileプライバシー補足規定"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " は主にアイルランドでホスティング、ストレージ、メール、診断の各サービスを提供します。メールの送信には宛先アドレスと本文が必要です。米国では、Bedrock上のAmazon Ergoが、選択された回答をもとに意見の草案を作成し、内容を確認します。これにはファシリテーターだけが閲覧できる回答も含まれます。Mistral Largeも米国で、リクエストに応じて議論の出発点となる意見を提案します。主催者の設定でAIによる意見グループの説明が有効な場合は、グループ名と要約の作成・翻訳も行います。Bedrockの入出力をすべて記録する機能は無効です。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " は任意の翻訳と、代替手段としての言語検出のため、米国でテキストを処理します。グループの説明の翻訳にはまずMistral Largeを使い、必要に応じてGoogleを使います。翻訳が無効の場合も含め、自動言語検出は無効にできません。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " はページ情報と技術情報によるCookieを使わない分析を提供します。資格情報や下書きは用いません。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " は当社のEU設定を通じ、診断情報とエラー時のマスキング済み操作リプレイを受け取ります。ブラウザー、ページ、ルート、操作およびネットワーク情報を含みます。マスキングは匿名性を保証しません。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 自社ホスティングのReacherはメールアドレス全体で有効性を確認し、メールサーバーや検証事業者に接続する場合があります。AI・翻訳の要求には付随するアカウント・連絡先の識別子を含めませんが、本文中の個人を識別する情報は除去しません。 ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookieと分析"],
          },
          {
            tag: "p",
            children: [
              " 広告用またはサイト横断追跡用Cookieを使用せず、広告のためにデータを販売しません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " ブラウザーのストレージには、消去されるまで鍵、セッション情報、設定、下書きが残ります。ローカル保存自体では下書きをアップロードしませんが、送信、インポート、要求したAI処理では関連入力を送信します。サーバー側の削除では、端末内のすべての複製を消去できません。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. 本プライバシーポリシーはいつ適用されますか？"],
          },
          {
            tag: "p",
            children: [
              " 本通知は、当社のウェブサイトやアプリの利用時、および当社への連絡時に適用されます。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. どの個人データを、どのような理由で処理しますか？"],
          },
          {
            tag: "p",
            children: [
              " 利用者、端末、主催者・インポートからデータを受け取ります。以下の表に目的と法的根拠を示し、第6節で利用者の権利を説明します。 ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["どの個人データですか？"],
                      },
                      {
                        tag: "th",
                        children: ["何のためですか？"],
                      },
                      {
                        tag: "th",
                        children: ["法的根拠は何ですか？"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["端末識別子とセッション"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 認証と不正防止のための公開鍵識別子、ブラウザー・端末情報、セッション状態。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正当な利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["廃止されたイベントチケット確認の記録"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 過去の確認識別子、日付、メタデータ。アクセスや参加資格には、もはや使用しません。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正当な利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["認証データ：電話番号"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 認証のための番号確認、保護されたハッシュ、番号の一部・国の情報、不正防止の記録。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正当な利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "認証データ：パスポートのゼロ知識証明（Rarimo）",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 参加資格と所有者の確認のための、パスポート由来の一意性識別子、国籍、性別、年齢基準を満たす証明。完全な生年月日は含みません。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正当な利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["アカウント情報"],
                          },
                          " （ユーザー名、言語、設定、状態、権限） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " アカウント、設定、権限、通知の管理のため。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["利用者の同意"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["利用者の行動"],
                          },
                          " （対話、意見文、賛成・反対・パスの投票、アンケートの選択、最良・最悪の比較と一対比較、二次投票のクレジット配分） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 参加と結果のためのコンテンツ、選択、タイムスタンプ。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["利用者の同意"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IPアドレス"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" サービスの保護と攻撃の防止のため。 "],
                      },
                      {
                        tag: "td",
                        children: ["正当な利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["仮名化された技術データ"],
                          },
                          " （識別子、エラー、件数、所要時間、技術的な文脈情報） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 信頼性と安全性のため。インフラ・事業者のログには、ネットワーク、リクエスト、データベースに関する情報も含まれる場合があります。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正当な利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["連絡"],
                          },
                          " （連絡先、メッセージ、通報、日付） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 利用者との連絡、要求・通報への対応のため。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 利用者と連絡する正当な利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上記の個人データ。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 法的義務と当局の適法な要求に従うため。 "],
                      },
                      {
                        tag: "td",
                        children: ["当社の法的義務。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上記の個人データ。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 不正行為、望まれないメッセージ、無許可の活動を防ぐため。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["当社の法的義務。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上記の個人データ。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "法的手続きにおいて当社を防御するためです。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 法的請求に対して防御する正当な利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上記の個人データ。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " EU域外の当事者を含む、合併、買収、会社分割のため。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 事業取引を行うことに関する当社の正当な利益。 ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "アカウントのアップグレード・統合に関するデータ",
                            ],
                          },
                          " （利用者のコンテンツ、端末、設定） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " ゲストの活動を登録済みアカウントへ移すため。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["利用者の同意および当社の正当な利益。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["メールによる認証"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "認証のためのアドレス、アカウント・端末との関連付け、確認コード・状態、不正防止の記録。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "アカウントの認証および不正利用防止に関する正当な利益。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["派生する分析情報および順位付け情報"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "個別の数値入力（Polisの投票行列、BWS・pairwise（一対比較）の選択、QVのクレジット配分）を用いる意見グループ、選好、結果。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "参加と分析への同意、および必要な場合は機微なデータの追加条件。撤回後の継続保持には、独立した法的根拠が必要です。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "プロジェクト、組織、文書およびインポート",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "管理のための権限、連絡先、ファイル、コンテンツ。インポートには、非利用者に関する意見文、投票、参加者識別子、タイムスタンプが含まれる場合があります。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "要求されたサービスの履行、および権限に基づくプロジェクト・インポートの運用に関する正当な利益。ただし、影響を受ける人々の権利および追加で必要となる法的条件に従います。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "自動言語検出、任意のAI支援および動的翻訳",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "言語検出、要求された翻訳、AIの提案・説明のためのテキスト、未公開の下書き、意見文・要約、処理メタデータ。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "元のコンテンツに適用される法的根拠、および任意の処理について必要な場合の個別の同意。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["対話のメール更新通知（有効な場合）"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "選択した更新通知と配信管理のためのアドレス、設定、言語、配信履歴、操作リンク、受信拒否・苦情。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "必要な場合の同意、要求された設定操作、信頼性が高く不正のない配信を行う正当な利益。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["削除およびアクセス制限付きの事案記録"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "消去および消去済みデータの復元防止のための要求、所有者確認、期限、限定的な事案・消去処理の証拠。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "利用者の要求、法的義務、正当化されるセキュリティまたは法的請求に関する利益。",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "コンテンツや投票パターンは政治的意見などの機微な情報を明らかにする場合があり、必要な場合の明示的同意を含む、適用可能な法的条件が必要です。ご自身や他の人の不要な個人情報は提供しないでください。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. 個人データは誰と共有しますか？"],
          },
          {
            tag: "p",
            children: [
              " 3.1. 機能と権限に応じて、受領者には次の者が含まれます： ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "アカウントへのアクセスと権利の請求のための利用者ご本人。",
                ],
              },
              {
                tag: "li",
                children: [
                  "上記の公開情報と許可されたエクスポートを受け取る閲覧者。",
                ],
              },
              {
                tag: "li",
                children: [
                  "管理、アクセス制限付きの回答、エクスポート、モデレーションを行う権限のある主催者・スタッフ。主催者はその後の利用と収集について責任を負います。",
                ],
              },
              {
                tag: "li",
                children: [
                  "適切なアクセス制限と処理者との取決めが適用される当社の担当者および事業者。ならびに",
                ],
              },
              {
                tag: "li",
                children: [" 法令により開示が必要な場合の当局。 "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. 欧州経済領域（EEA）域外の処理には、米国のAI・翻訳、および世界各地の確認・セキュリティサービスが含まれます。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. 必要な場合、移転は、適用される十分性認定や承認済みの枠組み、または関連する安全措置を伴う標準契約条項に基づきます。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. 受領者・所在地の詳細、および契約上の保護措置を含む移転の保護措置については、legal@zkorum.comまでお問い合わせください。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. 匿名の集計情報を保持・共有する場合があります。アカウントとの関連付けの除去だけでは匿名性を保証しません。個人を識別する本文、パターン、少人数グループの結果は引き続き個人データです。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. 必要な消去・訂正・制限の指示と受領者への通知を行いますが、独立したダウンロード、公開物、検索エンジンの複製を遠隔消去することはできません。事業者は独自の適法な目的で記録を保持する場合があります。主催者に返信すると、メールアドレスとメッセージが共有されます。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. 個人データはどのくらいの期間保持しますか？"],
          },
          {
            tag: "p",
            children: [
              " 4.1. 第2節の目的に必要な間、アカウントデータを保持します。同意の撤回により、独立した法的根拠がある場合を除き、同意に基づく処理を終了します。アカウントの削除は第6.7節で説明します。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. アカウントの削除要求が受理されると、直ちにアクセスできなくなり、参加情報は稼働中のシステムで新たに行う計算の対象外になります。個人の意見文は現在の画面に表示されなくなります。保持されたチェックポイントやスナップショットには、表示が認められる意見文の本文と翻訳が、ユーザー名やプロフィールへのリンクを伴わずに残る場合があります。数値入力と保存済みの結果は変わりません。進行中の結果は非同期で更新します。削除要求の受理から15日以内に、アカウントと非公開のアカウントデータを稼働中のシステムから恒久的に削除します。削除は受理直後に始まる場合があり、取り消すことはできません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "保存済み結果の数値入力は、投票の分析と再計算のため無期限に保持し、恒久的な消去処理の際にアカウントとの関連付けを除去します。",
            ],
          },
          {
            tag: "p",
            children: [
              "データが消去処理の対象となった後は、不当な遅滞なく処理を進めます。消去処理が遅れても、法定期限は延長されません。",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. 保持するのは保存済み結果に使用した入力であり、すべての投票や計算ではありません。通常の削除では保存済み数値を再計算しませんが、別途の訂正や再分析により変わる場合があります。過去のAI説明は自動的には書き換えませんが、個人を識別する引用には引き続き消去の権利が適用されます。適用される消去では、代替を生成せずに、対象の出力・翻訳を削除または伏字処理します。再開時には削除済みまたは恒久的に切り離された参加情報を除外します。対話・プロジェクトの削除では、それが単独で所有する結果と入力を削除します。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "終了したアクティビティの結果は、常に終了時に保持した入力に基づいて計算されます。モデレーションにより同じチェックポイントのリンク先にある終了時の結果が更新されることがありますが、対話を再開するとリンク先の結果は固定されます。意見グループ別の集計や、ベスト・ワースト比較と一対比較でのアンケート集計をやり直すため、確認済みのアンケートの選択回答を、そのチェックポイント内だけの参加者番号とともに保持することがあります。この記録には自由記述を含めず、個人の選択を公開しません。 これはプロジェクトとアクティビティの両方のアンケートに適用されます。二次投票では、設定されたランキングに使用する選択肢だけを、その終了時の計算内でのみ有効な投票番号に結び付けて保持します。回答を撤回すると以後のライブ計算には使われませんが、その終了時の計算用に保持した選択内容は消去されません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. ファイルは、そのプロジェクトまたは他の有効な共有用途で必要な間、保持します。既存のエクスポートには後から削除されたコンテンツが含まれる場合があります。ダウンロードは生成後最長30日で期限切れとなり、延長しません。通常の削除ではそれらを書き換えず、新しいエクスポートには現在の削除状態を反映します。期限切れファイルは速やかに消去処理します。個別の消去要求は第6節に従います。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. 確認コードと操作用トークンは期限切れとなり、消去処理します。必要な不正防止と資格情報の使用終了の記録は、保護目的のため保持します。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. メール設定、受信拒否、配信記録は、選択の尊重と失敗の解決のため保持します。アカウント削除で利用者のリンクを無効にし、不要な受信者情報を除去します。未加工の配信イベントデータは、処理または失敗の解決後に消去します。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. 当社のCloudWatchアプリケーション・データベースログは直近180日間保持します。事業者の保持期間は異なります。アカウント削除ですべてのログが消去されるわけではありません。アクセス制限付きのサポート、モデレーション、セキュリティ、法的証拠は、個別の目的でさらに長く残る場合がありますが、アカウント全体のアーカイブではありません。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. 消去されたデータは、現用システムからの実際の除去後、アクセス制限付きバックアップに最長30日間残る場合があり、通常の利用には使用できません。複製・復元でこの期間が再起算されることはなく、復元データを公開する前に削除指示を再適用します。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. ゲストの閲覧履歴は現在のタブ内にのみ残り、ログインしてもアカウントには追加されません。ログイン中は、複数の端末から履歴を確認できるように、開いたプロジェクトやアクティビティの識別子と、それぞれの最終訪問日時を保存します。各履歴は、そのプロジェクトまたはアクティビティを最後に訪れてから30日後に削除されます。既存の投稿や投票、アンケート回答などをもとに参加状況を表示します。履歴が削除されても、投稿や投票、回答は削除されません。 限定公開のアクティビティのプライバシーを守るため、過去にアクセスしたことのない方にリンクを共有しないよう、最近の訪問履歴と参加記録を利用する場合があります。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. 個人データの安全性をどのように確保しますか？"],
          },
          {
            tag: "p",
            children: [
              " 必要性に見合ったアクセス制御、暗号化、アクセス制限付きバックアップ、データ最小化、セキュリティ監視を用います。認証には保存されたアカウントパスワードではなく、確認コードと暗号鍵を使います。絶対的な安全性を保証できるサービスはありません。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. 個人データに関する利用者の権利"],
          },
          {
            tag: "p",
            children: [
              " 6.1. アカウント操作機能をご利用いただくか、legal@zkorum.comまでご連絡ください。非利用者に関するインポートデータも対象です。必要性に見合った本人・所有者確認を行いますが、必ずしも本人確認書類を用いるわけではありません。 ",
            ],
          },
          {
            tag: "p",
            children: [" 6.2. 処理と法的根拠に応じて、次の権利があります： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["自身のデータにアクセスする権利"],
              },
              {
                tag: "li",
                children: ["自身のデータを訂正する権利"],
              },
              {
                tag: "li",
                children: ["個人データの処理に異議を申し立てる権利"],
              },
              {
                tag: "li",
                children: ["データの処理を制限する権利"],
              },
              {
                tag: "li",
                children: ["自身のデータの消去を求める権利"],
              },
              {
                tag: "li",
                children: ["以前に与えた同意を撤回する権利"],
              },
              {
                tag: "li",
                children: ["自身のデータを移転する権利"],
              },
              {
                tag: "li",
                children: [
                  " 権限を持つデータ保護当局に苦情を申し立てる権利。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. 法令が認め、または要求する権利の制限がある場合は説明します。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. 権利の請求は無料です。不当な遅滞なく、通常1か月以内に回答します。複雑さや件数により追加で最長2か月を要する場合は、最初の1か月以内に延長を説明します。明らかに根拠を欠く、または過度な要求について適法に拒否し、もしくは合理的な手数料を請求する場合、当社がその理由を示す必要があります。回答期間は、必要な消去を遅らせる根拠にはなりません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. 権限の範囲内で、コンテンツ・設定の管理と、対応する参加情報の撤回・変更ができます。進行中・終了後のルールに従います。アカウント削除とコンテンツ削除は別の操作です。保持されたチェックポイントからも本文を削除する場合は、アカウント削除前にコンテンツを管理してください。明示的なコンテンツ削除では、本文、各版、翻訳、投稿者表示を削除します。適用される消去請求に、すべての投稿の手動削除は必要ありません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "この機能に対応している場合、終了時の集計が確定した後にマッピングの各票や各比較への回答を個別に取り消せます。二次投票では投票用紙全体の取り消しのみが可能です。取り消した内容は最新データによる今後の集計から除外されますが、保持されたデータや過去の結果における個人向け表示は消去されません。受付中または再開後のアクティビティでは、そのアクティビティのアンケート回答を取り下げると、あなたの票は集計から除外されます。プロジェクト共通のアンケート回答を取り下げた場合は、プロジェクト内の受付中または再開後のすべてのアクティビティに適用されます。他のアンケートには影響しません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "終了時の集計が確定した後に投票や回答を撤回しても、公表済みの数値は変わりません。再開までは再投票できません。再開時には撤回した内容が集計から除外されます。恒久的な関連付け解除後は、アカウント操作機能で切り離された数値記録を取得、変更、撤回できず、新しいアカウントで取り戻すこともできません。",
            ],
          },
          {
            tag: "p",
            children: [
              "プロジェクトを削除する前に、公開済みのアクティビティを削除してください。プロジェクトを削除すると、その下書きや資料も削除されます。どちらの操作も取り消せません。組織を削除できるのは、所有するプロジェクトがなくなってからです。",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. セキュリティ記録："],
          },
          {
            tag: "p",
            children: [
              " 限定的な不正防止、ブロック済み資格情報、受信拒否、および消去・セキュリティ・法的証拠は、個別の目的のため残る場合があります。完全な認証証明、確認用の秘密情報、削除済みアカウントの包括的な複製ではありません。 ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. アカウントの削除方法："],
          },
          {
            tag: "p",
            children: [
              " アカウント操作機能から削除を要求してください。組織で現在有効な管理者がご自身だけの場合は、アカウントを削除する前に、別の方に管理権限を引き継ぐか、別途その組織を削除してください。当社が削除要求を拒否した場合、アカウントは引き続き有効です。非表示、消去、保持の対象は第4節で説明します。 ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["受理時："],
                  },
                  " アカウントの削除は取り消せません。セッションは失効し、組織への所属は終了します。以後、アカウントに関連するメールの送信や非公開の処理は停止します。すでに実行に回された処理は完了する場合があります。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["再登録する場合："],
                  },
                  " 通常の確認手続を経れば、利用要件を満たす同じ資格情報ですぐに再登録できます。作成されるのは新しいアカウントであり、以前の組織への所属や参加情報は引き継がれません。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["恒久的な消去処理時："],
                  },
                  " 非公開のアカウントデータと、不要になったアカウントとの関連付けを削除します。保存済みの結果には、表示が認められる意見文とその既存の翻訳が残る場合がありますが、ユーザー名やプロフィールへのリンクは表示されません。意見文自体を削除した場合は、保存済みの結果でも本文と翻訳は非表示のままです。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "組織、プロジェクト、アクティビティとそれらの公開クレジットやロゴ、および他の利用者の投稿は、アカウント削除後も残ります。プロジェクトが所有する初期意見文も残りますが、削除したアカウントの利用者は投稿者として表示されません。これらを削除するには、別途権限が必要です。",
            ],
          },
          {
            tag: "p",
            children: [
              " 法律上の消去要求を行うために、予定されている消去処理を待つ必要はありません。アカウント削除は、法律上のデータ保護の権利の放棄を意味しません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. 苦情は次の宛先へ： ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              "、またはフランスのCNILなど、管轄のデータ保護当局へ直接申し立てることができます (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. カリフォルニア州居住者向けの重要事項"],
          },
          {
            tag: "p",
            children: [
              " 7.1. カリフォルニア州消費者プライバシー法（CCPA）に基づき、過去12か月間に収集、使用、共有した情報の種類は、上記のとおりで、記載した目的のためのものです。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. 金銭その他の価値ある対価と引き換えに個人情報を販売したことはありません。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. 第6節を通じて、アクセス、削除、当社の取扱いに関する情報を要求できます。当社は要求を確認し、代理人には利用者を代理する権限の証明を求める場合があります。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. 権利の行使により料金やサービス品質が変わることはありません。ただし、法令が認める場合を除きます。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. 本プライバシーポリシーの変更"],
          },
          {
            tag: "p",
            children: [
              " 8.1. 当社は、自らの判断で、本プライバシーポリシーをいつでも変更できます。個人データの処理に影響する可能性のある重要な変更を行う場合、当社が通常用いる連絡方法（例えば、メールまたはプラットフォーム上のメッセージ）で、利用者にその変更をお知らせします。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. 当社のウェブサイト（https://agoracitizen.network/）で、本プライバシーポリシーの最新版をご確認ください。本プライバシーポリシーには、最後に変更した日付を記載しています。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. ご質問はありますか？"],
          },
          {
            tag: "p",
            children: [
              " プライバシー管理責任者の連絡先： ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  ky: {
    title: "Купуялык саясаты",
    automatedTranslationNotice: {
      title: "Автоматтык котормо",
      statement:
        "Бул купуялык саясаты автоматтык түрдө которулган. Англис тилиндеги нуска гана расмий күчкө ээ жана кандайдыр бир айырмачылык болсо, ошол нуска гана артыкчылыкка ээ болот.",
      viewEnglish: "Расмий англис тилиндеги нусканы көрүү",
      viewTranslation: "Котормону көрүү",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network тармагын иштеп чыккан — ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS («Agora» же «биз») бул билдирүүдө сүрөттөлгөн жеке маалыматтар үчүн жооптуу. ",
        ],
      },
      {
        tag: "p",
        children: [
          " Байланыш: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". Калифорниянын тургундары: 7-бөлүмдү караңыз. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["Мазмундун көрүнүшү жана катышуу жазуулары"],
          },
          {
            tag: "p",
            children: [
              " Жарыяланган мазмун жана жыйынтыктар, жеткиликтүүлүк чектөөлөрүн эске алуу менен, адатта жалпыга ачык. Тизмеге кирбеген талкуулар шилтеме аркылуу жеткиликтүү калышы мүмкүн; издөөдөн чыгаруу аларды купуя кылбайт. ",
            ],
          },
          {
            tag: "p",
            children: [" Аккаунтсуз карап чыга аласыз. Катышуу үчүн: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Коноктор:"],
                  },
                  " Уруксат берилген жерде түзмөккө негизделген аккаунт аркылуу катышыңыз. Анын сакталган ачкычтарын жоготуу кирүүгө тоскоол болушу мүмкүн. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Катталган аккаунттар:"],
                  },
                  " Жеткиликтүү текшерүү ыкмалары: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Электрондук почта дареги:"],
                          },
                          " Бир жолку код адамдын кимдигин же кайталангыс экенин эмес, дарекке ээликти далилдейт. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Телефон номери:"],
                          },
                          " SMS аркылуу жөнөтүлгөн бир жолку код менен текшерилет ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": паспортко негизделген нөлдүк билим далили (ZKP) аркылуу текшерүү ",
                        ],
                      },
                    ],
                  },
                  " Талкуулар белгилүү бир ыкманы талап кылышы мүмкүн. Паспорт аркылуу текшерүү паспортуңуздун сүрөтүн, номерин, аты-жөнүңүздү же фотосүрөтүңүздү эмес, катышуу талаптарына ылайыктуулук маалыматын ачат. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["Аккаунтту катталган түргө өткөрүү:"],
              },
              " Конок катары жасаган аракеттериңиздин талаптарга жооп бергендери катталган аккаунтуңузда толугу менен кайтарып алган тандоолоруңуздун ордун баса алат. Катталган аккаунттагы учурдагы тандоолоруңузга жана жоопторуңузга артыкчылык берилет. Жоопторуңуз аягына чыга элек болсо да, толугу менен сакталат. Сакталган таржымал өзүнчө калат. Бириктиргенде конок аккаунту биротоло жабылат. Төмөндө көрсөтүлгөн маалыматтарды сактоо боюнча өзгөчө учурларды эске алуу менен, конок аккаунтунда калган купуя маалыматтарды бириктирилген күндөн тартып 15 күндүн ичинде иштеп турган системалардан өчүрөбүз. Эки катталган аккаунтту бириктирүүгө болбойт. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Сиз тандаган же түзүлгөн колдонуучу аты жарыяланган мазмун менен көрсөтүлүшү мүмкүн; ал чыныгы аты-жөнүңүз болушу шарт эмес. ",
            ],
          },
          {
            tag: "h3",
            children: ["Маалыматыңызды ким көрө алат?"],
          },
          {
            tag: "p",
            children: [
              " Жеткиликтүүлүк аракетке жана уруксаттарга жараша болот: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Жарыяланган мазмун, жыйынтыктар, колдонуучу аттары жана долбоордун/уюмдун байланыш маалыматтары жалпыга ачык болуп, көчүрүлүшү же индекстелиши мүмкүн.",
                ],
              },
              {
                tag: "li",
                children: [
                  "Аутентификациялык маалыматтар, купуя ачкычтар жана аккаунттун жөндөөлөрү жарыяланбайт.",
                ],
              },
              {
                tag: "li",
                children: [
                  " Катышуу ажыратылганга чейин аккаунтка байланышкан бойдон калат. Катышуучулар өздөрүнүн QV бөлүштүрүүлөрүн ала алышат; QV киргизүүлөрүн сактоо жеке бюллетендерди жарыялабайт жана аларды өзүнчө экспорттоого жол бербейт. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Agora уюмунун ыйгарым укуктуу кызматкерлери даттанууларды, даттануучунун аккаунтун, тиешелүү мазмунду, котормолорду, сүрөттөрдү, шилтемелерди жана модерация чечимдерин текшерет. Жарыяланган билдирүүлөр жана жооптор, анын ичинде уюштуруучулардыкы боюнча гана алып баруучуларга себеп жана түшүндүрмө берилет, даттануучунун аккаунту же Agora текшерүүсүнүн абалы берилбейт. Өзүңүздү таанытпаңыз. Кире албасаңыз legal@zkorum.com дарегине жазыңыз. Жаңы даттануулардын далилдери жана түшүндүрмөлөрү адатта текшерүү бүткөндөн кийин 180 күн, чектелген аудит жазуулары 12 ай же чектөө бүткөнгө чейин, кайсынысы кеч болсо, сакталат. Документтелген укуктук же тергөө талаптары мөөнөттү узартышы мүмкүн. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: [
              "Менин катышуум тууралуу ким кандай маалыматты жүктөп ала алат?",
            ],
          },
          {
            tag: "p",
            children: [
              "Бир Excel иш китебин (XLSX) же талдоо үчүн Parquet форматындагы жадыбалдар камтылган ZIP архивин сурай аласыз. Эки форматка тең бирдей купуялык эрежелери колдонулат. Эмнени жүктөп ала аларыңыз сизге берилген укуктарга жараша болот.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Талкууга кирүүгө укугу бар ар бир адам. "],
                  },
                  "Экспорт иштетилгенде катталган колдонуучулар жана түзмөгү аркылуу кирген коноктор талкууга катышпаса да, көрүнүп турган билдирүүлөрдү жана алардын жарыяланган убактысын жүктөп ала алышат. Отчётто бар болсо, файлга добуштардын жалпы саны, пикир топторунун жана сурамжылоонун жыйынтыктары да кирет. Сурамжылоонун ачык жыйынтыктарында саны аз көрсөткүчтөр жашырылышы мүмкүн. Ачык файлда катышуучулардын колдонуучу аттары, жеке добуштары, сурамжылоого берген жеке жооптору же кайсы топко ким кирери көрсөтүлбөйт.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Ээсинин укуктары берилген уюштуруучулар. "],
                  },
                  "«Картага түшүрүү» отчётунда добушуңуз эсептелсе, уюштуруучулар колдонуучу атыңызды билдирүүлөрүңүз, сиз кирген пикир топтору жана сурамжылоого берген жоопторуңуз, анын ичинде каалооңуз боюнча кошкон текстиңиз менен байланыштыра алышат. Долбоор боюнча жоопторуңуз бардык иш-чараларда колдонулат жана сурамжылоону аяктаганыңыз катталгандан кийин жеке жооптор камтылган экспорт файлдарына кирет. Иш-чаранын сурамжылоосун аяктабасаңыз да, ага берген жоопторуңуз файлга кириши мүмкүн. Жалпыга ачык жыйынтыктарда текстиңиз эч качан көрсөтүлбөйт. ",
                  "Уюштуруучулар тандоолоруңузду, өткөрүп жиберген суроолоруңузду жана саны аз көрсөткүчтөрдү көрүшөт. Жоопторуңузду тазалагандан кийин да сурамжылоону аяктаганыңыз тууралуу жазуу аларга көрүнөт. Милдеттүү эмес суроону бош калтырып улантсаңыз, ал өткөрүп жиберилди деп белгиленет. Артка кайтсаңыз же сурамжылоону жапсаңыз, учурдагы суроого берген жообуңуз өзгөрбөйт. Уюштуруучулар эсепке алынган добуштарды тиешелүү билдирүү, тандооңуз (макулмун, макул эмесмин же так билбейм) жана катталган болсо, добуш берген убактыңыз менен кошо сурай алышат.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Бир экспорттун ичинде сиздин жазууларыңыз бир катышуучу номери аркылуу байланышат. Ачык экспортто да кимдир бирөө билдирүүнү жана ал жарыяланган убакытты Agora платформасындагы колдонуучу атыңызга дал келтире алат. Биз кирүү же өздүктү ырастоо маалыматтарын экспорттобойбуз, бирок жазганыңыз сизди таанытышы мүмкүн.",
            ],
          },
          {
            tag: "p",
            children: [
              "Экспорт үчүн маалыматтар жоопторуңузду кайтарып алгандан же аккаунтуңузду өчүргөндөн кийин окулса, ал жооптор файлга кирбейт. Милдеттүү эмес суроонун жообун тазаласаңыз, суроо өткөрүп жиберилди деген белги калышы мүмкүн. Экспорт учурунда жоопторуңуз ага чейин эле окулган болсо, файл кийин даяр болсо да, алар ага кириши мүмкүн. Мурунку жалпы көрсөткүчтөр жана түзүлгөн файлдар сакталып калышы мүмкүн (4.4-бөлүм). Жүктөп алуу шилтемеси жарактуу болсо, аны алган ар бир адам колдоно алат. Алуучулар көчүрмөлөрдү сактап же башкалар менен бөлүшө алышат; биз аларды кайтарып ала албайбыз (3.6-бөлүм). Маалыматты жаңы жол менен бөлүшүүдөн мурун кайсы маалыматты кимге берерибизди түшүндүрөбүз жана мыйзам талап кылса, макулдугуңузду алабыз.",
            ],
          },
          {
            tag: "h3",
            children: ["AT Protocol протоколуна пландалган көчүү"],
          },
          {
            tag: "p",
            children: [
              " AT Protocol протоколуна мүмкүн болгон көчүү жалпыга ачык мазмунду, жеке добуштарды жана идентификаторлорду Agora көзөмөлдөбөгөн көз карандысыз кызматтарга, анын ичинде EEA аймагынан тышкары жактарга өткөрүшү мүмкүн. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Жеткиликтүүлүгү чектелген талкуулардын тартиби азырынча чечиле элек. Жеткиликтүүлүктү көзөмөлдөө баштан-аяк шифрлөө эмес жана уруксат берилген окурмандардын маалыматты көчүрүшүнө тоскоол боло албайт. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Көчүүдөн мурун өзгөрүүлөрдү жана тандоолорду түшүндүрүп, бул билдирүүнү жаңыртабыз жана талап кылынган макулдукту алабыз. Бул учурдагы чектелген катышууну жарыялоого уруксат бербейт. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["Үчүнчү тараптын кызматтары"],
          },
          {
            tag: "p",
            children: [
              " Кызмат көрсөтүүчүлөр өз кызматтарына керектүү маалыматты, анын ичинде тармактык даректерди иштетет. Алардын билдирүүлөрү бул иштетүүнү түшүндүрөт: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (дүйнөлүк) кимдиктин нөлдүк билим далилдери үчүн. Коопсуздук жана кызматтын иштеши үчүн IP даректерин иштетиши мүмкүн. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " SMS аркылуу текшерүү жана кыянат пайдалануунун алдын алуу үчүн толук номериңизди алат. Agora корголгон хэшти жана номер/өлкө тууралуу жарым-жартылай маалыматты сактайт. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " кыянат пайдаланууну аныктоо жана кызматты жакшыртуу үчүн тармактын/браузердин сигналдарын иштетет. Иштетилген прокси/коопсуздук кызматтары трафикти жана мазмунду да иштетет. Төмөнкүнү караңыз: ",
                  {
                    tag: "a",
                    children: ["Turnstile купуялык боюнча кошумчасы"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " хостинг, маалымат сактоо, электрондук почта жана диагностика кызматтарын адатта Ирландияда көрсөтөт. Кат жөнөтүү үчүн алуучулардын даректери жана каттын тексти керек. АКШда Amazon Ergo модели Bedrock платформасында тандалган жооптордун негизинде пикирлердин долбоорлорун даярдап, текшерет. Бул жооптордун арасында алып баруучуларга гана көрүнгөн жооптор да болушу мүмкүн. Mistral Large модели да АКШда суроо-талап боюнча баштапкы пикирлерди сунуштайт. Уюштуруучулардын жөндөөлөрүндө пикир топторун жасалма интеллект аркылуу сүрөттөө функциясы иштетилген болсо, модель топтордун аталыштарын жана кыскача баяндарын да түзөт жана которот. Bedrock системасына кирген жана андан чыккан маалыматтарды толук журналга жазуу өчүрүлгөн. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " кошумча котормо жана тилди аныктоонун резервдик ыкмасы үчүн текстти АКШда иштетет. Топтордун сүрөттөмөлөрүн которуу үчүн адегенде Mistral Large, зарыл болсо Google колдонулат. Автоматтык аныктоону, анын ичинде котормо өчүрүлгөндө да, өчүрүүгө болбойт. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " ырастоочу маалыматтарды же чиймелерди эмес, барак жана техникалык маалыматты колдонуп, кукилерсиз талдоо жүргүзөт. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " биздин EU жөндөөлөрү аркылуу диагностиканы жана ката болгондо жөнөтүлгөн, маалыматы жашырылган өз ара аракеттенүү кайталоолорун алат; аларга браузер, барак, маршрут, аракеттер жана тармак тууралуу маалымат кирет. Жашыруу анонимдүүлүктү кепилдебейт. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Өз инфраструктурабыздагы Reacher толук дарегиңиз аркылуу электрондук почтанын жарактуулугун текшерип, почта серверлерине же текшерүү кызматтарына кайрылышы мүмкүн. AI/котормо өтүнүчтөрүнө коштоочу аккаунт жана байланыш идентификаторлору кошулбайт, бирок тексттин ичиндеги адамды аныктоочу маалымат алынбайт. ",
            ],
          },
          {
            tag: "h3",
            children: ["Кукилер жана талдоо"],
          },
          {
            tag: "p",
            children: [
              " Жарнамалык же сайттар аралык көз салуучу кукилерди колдонбойбуз жана маалыматты жарнама үчүн сатпайбыз. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Браузердин сактагычында ачкычтар, сеанс маалыматы, каалоолор жана чиймелер тазаланганга чейин сакталат. Жергиликтүү сактоо чиймелерди өзүнөн өзү жүктөбөйт; тапшыруу, импорт же суралган AI иштетүүсү тиешелүү киргизүүнү жөнөтөт. Серверден өчүрүү түзмөктөгү ар бир жергиликтүү көчүрмөнү өчүрө албайт. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. Бул купуялык саясаты качан колдонулат?"],
          },
          {
            tag: "p",
            children: [
              " Бул билдирүү вебсайтыбызды же тиркемелерибизди пайдаланганыңызда же бизге кайрылганыңызда колдонулат. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. Кайсы жеке маалыматтарды иштетебиз жана эмне үчүн?"],
          },
          {
            tag: "p",
            children: [
              " Маалыматты сизден, түзмөгүңүздөн жана уюштуруучулардан/импорттордон алабыз. Таблицада максаттар жана укуктук негиздер көрсөтүлөт; укуктарыңыз 6-бөлүмдө түшүндүрүлөт. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["Кайсы жеке маалыматтар?"],
                      },
                      {
                        tag: "th",
                        children: ["Эмне үчүн?"],
                      },
                      {
                        tag: "th",
                        children: ["Укуктук негиз?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Түзмөктүн идентификаторлору жана сеанстар",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Аутентификация жана кыянат пайдалануунун алдын алуу үчүн ачык ачкычтын идентификаторлору, браузер/түзмөк маалыматы жана сеанс абалы. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Мыйзамдуу кызыкчылык"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Колдонуудан чыгарылган иш-чара билеттеринин жазуулары",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Мурунку текшерүү идентификаторлору, даталар жана метамаалыматтар; кирүү же жарамдуулук үчүн эми колдонулбайт. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Мыйзамдуу кызыкчылык"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Аутентификациялык маалыматтар — телефон номери",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Аутентификация үчүн номерди текшерүү, корголгон хэш, номер/өлкө тууралуу жарым-жартылай маалымат жана кыянат пайдаланууга каршы жазуулар. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Мыйзамдуу кызыкчылык"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Аутентификациялык маалыматтар — паспорттун нөлдүк билим далили (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Жарамдуулукту жана ээликти текшерүү үчүн паспорттон алынган кайталангыс идентификатор, жарандык, жыныс жана жаш чегине жеткендик далили; туулган күндүн толук датасы алынбайт. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Мыйзамдуу кызыкчылык"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Аккаунт маалыматы"],
                          },
                          " (Колдонуучу аты, тилдер, каалоолор, абал жана уруксаттар) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Аккаунтуңузду, каалоолоруңузду, уруксаттарды жана эскертмелерди башкаруу үчүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Сиздин макулдугуңуз"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Сиздин аракеттериңиз"],
                          },
                          " (Талкуулар, билдирүүлөр, макул/каршы/өткөрүп жиберүү добуштары, сурамжылоонун тандоолору, мыкты/начар жана pairwise жуптук салыштыруулар, квадраттык добуш берүүдөгү кредит бөлүштүрүүлөрү) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Катышуу жана жыйынтыктар үчүн мазмун, тандоолор жана убакыт белгилери. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Сиздин макулдугуңуз"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP дареги"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Кызматты коргоо жана чабуулдардын алдын алуу үчүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Мыйзамдуу кызыкчылык"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Псевдонимдүү техникалык маалыматтар"],
                          },
                          " (Идентификаторлор, каталар, сандар, убакыт көрсөткүчтөрү жана техникалык контекст) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Ишенимдүүлүк жана коопсуздук үчүн. Инфраструктуранын/кызмат көрсөтүүчүнүн журналдары тармак, суроо-талап же маалымат базасынын контекстин да камтышы мүмкүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Мыйзамдуу кызыкчылык"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Байланыш"],
                          },
                          " (Байланыш маалыматы, билдирүүлөр, даттануулар жана даталар) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Сиз менен байланышуу жана өтүнүчтөрдү же даттанууларды кароо үчүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Сиз менен байланышууга болгон мыйзамдуу кызыкчылык. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Жогоруда аталган жеке маалыматтар."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Мыйзамдык милдеттерди жана бийлик органдарынын мыйзамдуу талаптарын аткаруу үчүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Биздин мыйзамдык милдетибиз."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Жогоруда аталган жеке маалыматтар."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Алдамчылыктын, керексиз билдирүүлөрдүн жана уруксатсыз аракеттердин алдын алуу үчүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Биздин мыйзамдык милдетибиз."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Жогоруда аталган жеке маалыматтар."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Сот өндүрүшүндө өзүбүздү коргоо үчүн."],
                      },
                      {
                        tag: "td",
                        children: [
                          " Укуктук доолордон коргонууга болгон мыйзамдуу кызыкчылык. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Жогоруда аталган жеке маалыматтар."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Биригүү, сатып алуу же бөлүнүү үчүн, анын ичинде EU аймагынан тышкаркы тараптар менен. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Ишкердик бүтүмдөргө болгон мыйзамдуу кызыкчылык. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Аккаунтту катталган түргө өткөрүү/бириктирүү маалыматы",
                            ],
                          },
                          " (Колдонуучунун мазмуну, түзмөктөрү жана каалоолору) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Коноктун аракеттерин катталган аккаунтка өткөрүү үчүн. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Сиздин макулдугуңуз жана биздин мыйзамдуу кызыкчылыгыбыз.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Электрондук почта аркылуу аутентификация",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Аутентификация үчүн дарек, аккаунттун түзмөк менен байланышы, текшерүү коддору, текшерүүнүн абалы жана кыянат пайдаланууга каршы жазуулар.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Аккаунттун аутентификациясына жана кыянат пайдалануунун алдын алууга болгон мыйзамдуу кызыкчылык.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Талдоодон жана иреттөөдөн алынган маалымат",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Жеке сандык киргизүүлөрдү: Polis добуш матрицаларын, BWS/pairwise тандоолорун жана QV кредит бөлүштүрүүлөрүн колдонгон пикир топтору, каалоолор жана жыйынтыктар.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Катышууга жана талдоого макулдук; талап кылынган жерде сезимтал маалыматтар үчүн кошумча шарт колдонулат. Макулдукту кайтарып алгандан кийин сактоону улантууга өз алдынча укуктук негиз керек.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Долбоорлор, уюмдар, документтер жана импорттор",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Башкаруу үчүн уруксаттар, байланыштар, файлдар жана мазмун. Импорттор колдонуучу эмес адамдардын билдирүүлөрүн, добуштарын, катышуучу идентификаторлорун жана убакыт белгилерин камтышы мүмкүн.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Суралган кызматтар жана уруксат берилген долбоорлорго/импортторго болгон мыйзамдуу кызыкчылыктар; тиешелүү адамдардын укуктары жана талап кылынган кошумча укуктук шарттар сакталат.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Тилди автоматтык аныктоо, кошумча AI жардамы жана динамикалык котормо",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Тилди аныктоо, суралган котормо жана AI сунуштары/сүрөттөмөлөрү үчүн текст, жарыяланбаган чиймелер, билдирүүлөр/кыскача баяндар жана иштетүү метамаалыматтары.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Баштапкы мазмундун укуктук негизи; кошумча иштетүү үчүн талап кылынган жерде өзүнчө макулдук.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Иштетилген жерде талкуу тууралуу электрондук почта жаңылыктары",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Тандалган жаңылыктар жана жеткирүүнү башкаруу үчүн даректер, каалоолор, тил, жеткирүү тарыхы, аракет шилтемелери жана баш тартуулар/даттануулар.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Талап кылынган жерде макулдук; суралган каалоо өзгөртүүлөрү; ишенимдүү жана кыянат пайдалануусуз жеткирүүгө болгон мыйзамдуу кызыкчылыктар.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Өчүрүү жана жеткиликтүүлүгү чектелген иштер боюнча жазуулар",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Өчүрүү жана өчүрүлгөн маалыматтын кайра калыбына келтирилишине жол бербөө үчүн өтүнүчтөр, ээликти текшерүүлөр, акыркы мөөнөттөр жана иштер менен тазалоо боюнча чектелген далилдер.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Сиздин өтүнүчүңүз, мыйзамдык милдеттер жана негизделген коопсуздук же укуктук доо кызыкчылыктары.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Мазмун жана добуш берүү үлгүлөрү саясий көз караштарды же башка сезимтал маалыматты ачышы мүмкүн; аларга колдонулуучу укуктук шарт, анын ичинде талап кылынган жерде ачык макулдук керек. Өзүңүз же башкалар тууралуу керексиз жеке маалыматты бербеңиз.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. Жеке маалыматтарыңызды ким менен бөлүшөбүз?"],
          },
          {
            tag: "p",
            children: [
              " 3.1. Мүмкүнчүлүккө жана уруксаттарга жараша алуучулар: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Аккаунтка кирүү жана укуктар боюнча өтүнүчтөр үчүн — өзүңүз;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Жогоруда сүрөттөлгөн жалпыга ачык маалымат жана уруксат берилген экспорттор үчүн — келүүчүлөр;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Башкаруу, чектелген жооптор, экспорттор жана модерация үчүн — уруксат берилген уюштуруучулар/кызматкерлер. Уюштуруучулар маалыматты кийинки пайдалануусу жана чогултуусу үчүн жооптуу;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Тиешелүү жеткиликтүүлүк чектөөлөрү жана маалыматты иштетүү келишимдери менен — биздин кызматкерлер жана кызмат көрсөтүүчүлөр; жана",
                ],
              },
              {
                tag: "li",
                children: [
                  " Мыйзам талап кылган ачылыштар үчүн — бийлик органдары. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. EEA аймагынан тышкары иштетүүгө АКШдагы AI/котормо жана дүйнөлүк текшерүү/коопсуздук кызматтары кирет. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. Талап кылынган жерде өткөрүп берүү колдонулуучу коргоонун жетиштүүлүгү жөнүндө чечимдерге, бекитилген алкактарга же тиешелүү коопсуздук чаралары коштолгон стандарттуу келишимдик жоболорго негизделет. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. Алуучулар/жайгашкан жерлер жана колдонулуучу өткөрүп берүү кепилдиктери, анын ичинде келишимдик кепилдиктер тууралуу маалымат үчүн legal@zkorum.com дарегине кайрылыңыз. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. Анонимдүү топтолгон жыйынтыктарды сакташыбыз же бөлүшүшүбүз мүмкүн. Аккаунт менен байланыштарды алып салуу өзүнөн өзү анонимдүүлүктү кепилдебейт: адамды аныктоочу текст, үлгүлөр жана чакан топтордун жыйынтыктары жеке маалымат бойдон калат. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. Талап кылынган өчүрүү/оңдоо/чектөө көрсөтмөлөрүн жана алуучуларга билдирүүлөрдү жөнөтөбүз, бирок көз карандысыз жүктөлгөн, жарыяланган же издөө системасындагы көчүрмөлөрдү алыстан өчүрө албайбыз. Кызмат көрсөтүүчүлөр жазууларды өздөрүнүн мыйзамдуу максаттары үчүн сакташы мүмкүн. Уюштуруучуга жооп берүү электрондук почта дарегиңизди жана билдирүүңүздү ага ачат.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. Жеке маалыматтарыңызды канча убакыт сактайбыз?"],
          },
          {
            tag: "p",
            children: [
              " 4.1. Аккаунт маалыматын 2-бөлүмдөгү максаттар үчүн керек болгончо сактайбыз. Өз алдынча укуктук негиз болбосо, макулдукту кайтарып алуу макулдукка негизделген иштетүүнү токтотот. Аккаунтту өчүрүү 6.7-бөлүмдө түшүндүрүлөт. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. Аккаунтуңузду өчүрүү өтүнүчүңүз кабыл алынары менен аккаунтуңузга кирүү мүмкүнчүлүгүңүз токтотулуп, катышууңуз учурдагы маалыматтар боюнча жаңы эсептөөлөрдө эске алынбай калат. Жеке билдирүүлөр учурдагы көрүнүштөрдөн жашырылат. Сакталган көзөмөлдүк кесиндилерде жана көз ирмемдик көчүрмөлөрдө билдирүүлөрдүн көрсөтүүгө уруксат берилген тексти жана котормолору калышы мүмкүн, бирок колдонуучу атыңыз да, профилиңизге шилтеме да көрсөтүлбөйт. Сандык киргизүүлөр жана сакталган жыйынтыктар өзгөрбөйт. Ачык жыйынтыктар асинхрондуу жаңыртылат. Өтүнүчүңүз кабыл алынгандан тартып 15 күндүн ичинде аккаунтуңузду жана андагы купуя маалыматтарды иштеп турган системалардан биротоло өчүрөбүз. Өчүрүү дароо башталышы мүмкүн жана аны артка кайтарууга болбойт. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Сакталган жыйынтыктардын сандык киргизүүлөрүн добуш берүүнү талдоо жана кайра эсептөө үчүн мөөнөтсүз сактайбыз; биротоло тазалоодо аккаунт менен байланыштар алынат.",
            ],
          },
          {
            tag: "p",
            children: [
              "Тазалоого жол берилгенден тартып маалыматтар негизсиз кечиктирилбестен тазаланат. Тазалоонун кечигиши мыйзамда белгиленген мөөнөттөрдү узартпайт.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. Сакталган киргизүүлөр — ар бир бюллетень же эсептөө эмес, сакталган жыйынтыктарда колдонулгандары. Кадимки өчүрүү сакталган сандарды кайра эсептебейт; өзүнчө оңдоолор же кайра талдоо аларды өзгөртүшү мүмкүн. Тарыхый AI сүрөттөмөлөрү автоматтык түрдө кайра жазылбайт; адамды аныктоочу үзүндүлөргө өчүрүү укуктары колдонулат. Тиешелүү өчүрүү алмаштыруучу натыйжа түзбөстөн жабыркаган натыйжаны/котормолорду алып салат же алардан маалыматты өчүрөт. Кайра ачууда өчүрүлгөн же биротоло ажыратылган катышуу эсепке алынбайт. Талкууну/долбоорду өчүрүү ага гана таандык жыйынтыктарды жана киргизүүлөрдү алып салат. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Жабык иш-чаранын жыйынтыгы дайыма жабылганда сакталган маалыматтардан эсептелет. Модерация жабылгандагы жыйынтыкты ошол эле көзөмөлдүк кесиндинин шилтемесинде өзгөртө алат; талкуу кайра ачылганда шилтемедеги жыйынтык бекитилет. Пикир топтору боюнча, эң жакшы жана эң начар варианттарды салыштырууда жана жуптап салыштырууда сурамжылоонун жыйынтыктарын кайра эсептөө үчүн текшерилген сурамжылоо тандоолорун ошол кесиндиге гана тиешелүү катышуучу номери менен сакташыбыз мүмкүн. Бул жазуулар эркин текстти камтыбайт жана жеке тандоолор жарыяланбайт. Бул долбоордун да, иш-чаранын да сурамжылоосунда тандалган жоопторго тиешелүү. Квадраттык добуш берүүдө белгиленген рейтингдерде колдонулган тандоолор гана сакталат жана алар ошол жабылуу эсебине гана тиешелүү бюллетень номери менен байланышат. Жооп кайтарылып алынса, ал кийинки учурдагы эсептөөлөрдө колдонулбайт, бирок ошол жабылуу эсеби үчүн сакталган тандоолор өчүрүлбөйт. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. Файлдар долбооруна же башка жарактуу биргелешкен колдонууга керек болгончо сакталат. Учурдагы экспорттор кийин өчүрүлгөн мазмунду камтышы мүмкүн; жүктөө мүмкүнчүлүгү түзүлгөндөн кийин узартылбастан эң көп 30 күндө аяктайт. Кадимки өчүрүү аларды кайра жазбайт; жаңы экспорттор өчүрүүнүн учурдагы абалын колдонот. Мөөнөтү бүткөн файлдар тез арада тазаланат. Өзүнчө өчүрүү өтүнүчтөрүнө 6-бөлүм колдонулат. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. Текшерүү коддорунун жана аракет токендеринин мөөнөтү бүтүп, алар тазаланат. Кыянат пайдаланууга каршы жана ырастоочу маалыматтарды колдонуудан чыгаруу боюнча зарыл жазуулар коргоо максаты үчүн сакталат.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. Электрондук почта каалоолору, баш тартуулар жана жеткирүү жазуулары тандоолорду аткаруу жана каталарды чечүү үчүн сакталат. Аккаунтту өчүрүү шилтемелериңизди жараксыз кылып, алуучу тууралуу керексиз маалыматты алып салат. Жеткирүү окуяларынын чийки маалыматтары иштетилгенден же ката чечилгенден кийин тазаланат.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. CloudWatch тиркеме/маалымат базасы журналдарыбыз жылма 180 күндүк мөөнөткө сакталат; кызмат көрсөтүүчүлөрдүн мөөнөттөрү ар башка. Аккаунтту өчүрүү ар бир журналды өчүрбөйт. Колдоо, модерация, коопсуздук же укуктук далилдер боюнча чектелген жазуулар толук аккаунт архиви катары эмес, өзүнүн белгилүү максаты үчүн узагыраак сакталышы мүмкүн.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. Өчүрүлгөн маалыматтар иштеп жаткан тутумдан алынгандан кийин эң көп 30 күн чектелген камдык көчүрмөлөрдө калышы мүмкүн жана кадимки колдонууга жеткиликсиз болот. Көчүрүү/калыбына келтирүү бул мөөнөттү кайра баштабайт; калыбына келтирилген маалымат ачылганга чейин өчүрүү көрсөтмөлөрү кайра колдонулат.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. Конок катары караганыңызда таржымал ушул өтмөктө гана калат. Аккаунтка киргенде ал кирүүлөр аккаунтуңузга кошулбайт. Аккаунтка киргенде таржымалыңызды ар башка түзмөктөн көрө алышыңыз үчүн ачкан долбоорлор менен иш-аракеттердин идентификаторлорун жана ар бирине акыркы жолу кирген убактыңызды сактайбыз. Ар бир жазуу тиешелүү долбоорго же иш-аракетке акыркы жолу киргенден 30 күндөн кийин өчөт. Кайда катышканыңызды көрсөтүү үчүн буга чейинки салымдарыңызды жана сурамжылоого берген жоопторуңузду колдонобуз. Мөөнөтү бүткөндө кирүү жазуусу гана өчөт, салымдарыңыз жана жоопторуңуз сакталат. Тизмеде жок иш-аракеттердин купуялыгын сактоо үчүн алардын шилтемелерин мурда кирбеген адамдарга бербөө максатында акыркы кирүүлөрүңүз жана катышууңуз тууралуу маалыматты колдонушубуз мүмкүн.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. Жеке маалыматтарыңызды кантип коргойбуз?"],
          },
          {
            tag: "p",
            children: [
              " Өлчөмдөш жеткиликтүүлүк көзөмөлүн, шифрлөөнү, чектелген камдык көчүрмөлөрдү, маалыматты минималдаштырууну жана коопсуздук мониторингин колдонобуз. Аутентификацияда сакталган аккаунт сырсөздөрү эмес, текшерүү коддору жана криптографиялык ачкычтар колдонулат. Эч бир кызмат абсолюттук коопсуздукту кепилдей албайт. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. Жеке маалыматтарыңызга байланыштуу укуктарыңыз"],
          },
          {
            tag: "p",
            children: [
              " 6.1. Аккаунттун башкаруу каражаттарын колдонуңуз же legal@zkorum.com дарегине, анын ичинде колдонуучу эмес адамдар тууралуу импорттолгон маалымат боюнча да кайрылыңыз. Кимдикти же ээликти өлчөмдөш текшеребиз; кимдик документтери сөзсүз талап кылынбайт. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. Иштетүүгө жана укуктук негизге жараша төмөнкү укуктарыңыз бар: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["маалыматтарыңызга жетүү укугу"],
              },
              {
                tag: "li",
                children: ["маалыматтарыңызды оңдоо укугу"],
              },
              {
                tag: "li",
                children: [
                  "жеке маалыматтарыңыздын иштетилишине каршы чыгуу укугу",
                ],
              },
              {
                tag: "li",
                children: ["маалыматтарды иштетүүнү чектөө укугу"],
              },
              {
                tag: "li",
                children: ["маалыматтарыңызды өчүртүүгө укук"],
              },
              {
                tag: "li",
                children: ["мурда берген макулдугуңузду кайтарып алуу укугу"],
              },
              {
                tag: "li",
                children: ["маалыматтарыңызды өткөрүп алуу укугу"],
              },
              {
                tag: "li",
                children: [
                  " маалыматтарды коргоо боюнча ыйгарым укуктуу органга даттануу укугу. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. Бул укуктарга мыйзам жол берген же талап кылган чектөөлөрдү түшүндүрөбүз. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. Укуктар боюнча өтүнүчтөр акысыз. Негизсиз кечиктирбестен, адатта бир айдын ичинде жооп беребиз. Татаалдык же көп өтүнүч дагы эки айга чейинки узартууну талап кылышы мүмкүн; узартууну биринчи айдын ичинде түшүндүрөбүз. Ачык эле негизсиз же ашыкча өтүнүчтөргө мыйзамдуу баш тартууну же акылга сыярлык төлөмдү негиздөөгө милдеттүүбүз. Жооп берүү мөөнөттөрү талап кылынган өчүрүүнү кечиктирүүгө негиз болбойт. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. Уруксаттарыңыздын чегинде башкаруу каражаттары мазмунду/каалоолорду башкарууга жана ачык/жабык эрежелерге ылайык колдоого алынган катышууну кайтарып алууга же өзгөртүүгө мүмкүндүк берет. Аккаунтту өчүрүү жана мазмунду өчүрүү — өзүнчө аракеттер. Текстти сакталган көзөмөлдүк кесиндилерден да алып салуу үчүн аккаунтту өчүрүүдөн мурун мазмунду башкарыңыз. Мазмунду атайын өчүргөндө анын тексти, версиялары, котормолору жана авторлук маалыматы алып салынат. Колдонулуучу өчүрүү өтүнүчтөрү ар бир салымды кол менен өчүрүүнү талап кылбайт. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Мындай мүмкүнчүлүк болсо, жабылуу жыйынтыгы бекитилгенден кийин «Картага түшүрүүдө» ар бир билдирүүгө берген добушуңузду же ар бир салыштырууга берген жообуңузду өзүнчө кайтарып ала аласыз. Квадраттык добуш берүүдө бюллетенди толугу менен гана кайтарып алууга болот. Учурдагы жыйынтыктар кайра эсептелгенде кайтарылып алынган маалыматтар эске алынбайт; сакталган маалыматтар жана мурдагы жыйынтыктардын жекелештирилген көрүнүшү өчүрүлбөйт. Ачык же кайра ачылган иш-чаранын сурамжылоосуна берген жоопторуңузду кайтарып алсаңыз, добуштарыңыз ошол иш-чарада эсептелбейт. Долбоордун сурамжылоосуна берген жоопторуңузду кайтарып алсаңыз, бул долбоордун бардык ачык же кайра ачылган иш-чараларына тиешелүү. Башка сурамжылоолорго таасир этпейт. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Жабылуу жыйынтыгы бекитилгенден кийин добушту же жоопту кайтарып алуу жарыяланган сандарды өзгөртпөйт. Кайра ачылганга чейин добуш бере албайсыз. Иш-чара кайра ачылганда кайтарылып алынган добуш же жооп эсептелбейт. Байланыш биротоло алынгандан кийин аккаунттун башкаруу каражаттары ажыратылган сандык жазууларды алууга, өзгөртүүгө же кайтарып алууга мүмкүндүк бербейт; жаңы аккаунт да аларды өзүнө кайтарып байланыштыра албайт.",
            ],
          },
          {
            tag: "p",
            children: [
              "Долбоорду өчүрүүдөн мурун андагы жарыяланган иш-чараларды өчүрүңүз. Долбоорду өчүргөндө анын караламалары менен документтери да өчүрүлөт. Бул эки аракеттин бирин да артка кайтаруу мүмкүн эмес. Уюмга таандык бир да долбоор калбаганда гана аны өчүрө аласыз.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. Коопсуздук жазуулары:"],
          },
          {
            tag: "p",
            children: [
              " Кыянат пайдаланууга каршы, бөгөттөлгөн ырастоочу маалымат, баш тартуу жана өчүрүү/коопсуздук/укуктук далилдердин чектелген жазуулары өз максаттары үчүн сакталышы мүмкүн; бул толук аутентификация далилдери, текшерүү сырлары же өчүрүлгөн аккаунттун жалпы көчүрмөсү эмес. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. Аккаунтуңузду кантип өчүрсө болот:"],
          },
          {
            tag: "p",
            children: [
              " Аккаунттун башкаруу каражаттары аркылуу аны өчүрүүгө өтүнүч бериңиз. Эгер уюмдун акыркы активдүү администратору болсоңуз, аккаунтуңузду өчүрөрдөн мурун башкаруу укугун башка адамга өткөрүңүз же уюмду өзүнчө өчүрүңүз. Өтүнүчүңүздү четке каксак, аккаунтуңуз активдүү бойдон калат. Эмне жашырылып, өчүрүлүп же сакталары 4-бөлүмдө түшүндүрүлөт. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Кабыл алынганда:"],
                  },
                  " Аккаунтту өчүрүүнү артка кайтаруу мүмкүн эмес. Сеанстар жокко чыгарылат, уюмдарга мүчөлүгүңүз токтотулат, аккаунтка байланыштуу электрондук каттарды жөнөтүү жана купуя иштерди аткаруу токтойт. Аткарууга буга чейин жөнөтүлгөн иштер аякташы мүмкүн. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Кайра катталсаңыз:"],
                  },
                  " Кадимки текшерүүдөн өтүп, каттоого жарактуу ошол эле ырастоочу маалымат менен дароо кайра каттала аласыз. Мурунку мүчөлүгүңүз жана катышууңуз жаңы аккаунтка өтпөйт. ",
                ],
              },
              {
                tag: "li",
                children: [
                  { tag: "strong", children: ["Биротоло тазалоодо:"] },
                  " Аккаунттун купуя маалыматтарын жана аккаунт менен керексиз байланыштарды өчүрөбүз. Сакталган жыйынтыктарда көрсөтүүгө уруксат берилген билдирүүлөрдүн тексти жана алардын мурдагы котормолору калышы мүмкүн. Колдонуучу атыңыз жана профилиңизге шилтеме көрсөтүлбөйт. Эгер билдирүүнүн өзүн өчүргөн болсоңуз, анын тексти менен котормолору сакталган жыйынтыктарда да көрүнбөйт. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Аккаунт өчүрүлгөндө уюмдар, долбоорлор, иш-чаралар, аларда жалпыга көрсөтүлгөн уюмдар менен логотиптер жана башка адамдардын салымдары сакталат. Долбоорго таандык баштапкы билдирүүлөр сакталат, бирок сиз алардын автору катары жалпыга көрсөтүлбөйсүз. Бул ресурстарды өчүрүү үчүн өзүнчө уруксат талап кылынат.",
            ],
          },
          {
            tag: "p",
            children: [
              " Мыйзамда каралган өчүрүү өтүнүчүн берүү үчүн пландалган тазалоону күтүүнүн кереги жок. Аккаунтту өчүрүү мыйзамдагы маалыматтарды коргоо укуктарыңыздан баш тартуу эмес. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. Даттануу үчүн ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " дарегине же маалыматтарды коргоо боюнча ыйгарым укуктуу органга, анын ичинде Франциянын CNIL органына түз кайрылыңыз (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. Калифорниянын тургундары үчүн маанилүү маалымат"],
          },
          {
            tag: "p",
            children: [
              " 7.1. California Consumer Privacy Act (CCPA) мыйзамына ылайык, акыркы 12 айда чогултулган, колдонулган жана бөлүшүлгөн маалымат категориялары жана алардын максаттары жогоруда сүрөттөлгөн. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. Жеке маалыматты акчага же башка баалуу акыга саткан эмеспиз. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. Жетүү, өчүрүү жана иштөө тартибибиз тууралуу маалыматты 6-бөлүм аркылуу сурай аласыз. Өтүнүчтөрдү текшеребиз жана өкүлдүн сиздин атыңыздан аракеттенүүгө укуктуу экенине далил талап кылышыбыз мүмкүн. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. Укуктарды пайдалануу мыйзам жол берген учурлардан тышкары баага же кызматтын сапатына таасир этпейт. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. Бул купуялык саясатына өзгөртүүлөр"],
          },
          {
            tag: "p",
            children: [
              " 8.1. Биз бул купуялык саясатын өз демилгебиз менен каалаган убакта өзгөртө алабыз. Бул купуялык саясатынын олуттуу өзгөртүүлөрү жеке маалыматтарыңыздын иштетилишине таасир этиши мүмкүн болсо, аларды сиз менен адатта байланышкан жол аркылуу билдиребиз (мисалы, электрондук почта же платформадагы билдирүү аркылуу). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. Бул купуялык саясатынын акыркы нускасын вебсайтыбыздан (https://agoracitizen.network/) окуп чыгууну сунуштайбыз. Купуялык саясатында анын акыркы өзгөртүлгөн күнү көрсөтүлөт. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. Суроолоруңуз барбы?"],
          },
          {
            tag: "p",
            children: [
              " Купуялык боюнча жооптуу жетекчибизге кайрылыңыз: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  ru: {
    title: "Политика конфиденциальности",
    automatedTranslationNotice: {
      title: "Автоматический перевод",
      statement:
        "Настоящая политика конфиденциальности переведена автоматически. Единственной юридически определяющей версией является английская версия; в случае любых расхождений преимущественную силу имеет исключительно она.",
      viewEnglish: "Открыть юридически определяющую английскую версию",
      viewTranslation: "Показать перевод",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Разработчиком Agora Citizen Network является ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          ". ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS («Agora», «мы» или «нас») отвечает за персональные данные, описанные в настоящем уведомлении. ",
        ],
      },
      {
        tag: "p",
        children: [
          " Контакт: ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          ". Жителям Калифорнии: см. раздел 7. ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["Видимость контента и сведения об участии"],
          },
          {
            tag: "p",
            children: [
              " Опубликованный контент и результаты, как правило, общедоступны с учётом ограничений доступа. Обсуждения, не включённые в списки, могут оставаться доступными по ссылке; исключение из поиска не делает их конфиденциальными. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Просматривать контент можно без учётной записи. Для участия: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Гости:"],
                  },
                  " Если разрешено, участвуйте через учётную запись, привязанную к устройству. Потеря сохранённых ключей может лишить вас доступа. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Зарегистрированные учётные записи:"],
                  },
                  " Доступные способы проверки: ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Адрес электронной почты:"],
                          },
                          " Одноразовый код подтверждает владение адресом, а не личность или уникальность человека. ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["Номер телефона:"],
                          },
                          " Подтверждается одноразовым кодом, отправленным в SMS ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          ": проверка на основе паспорта с использованием доказательства с нулевым разглашением (ZKP) ",
                        ],
                      },
                    ],
                  },
                  " Для обсуждения может требоваться определённый способ проверки. Проверка по паспорту раскрывает сведения о соответствии условиям участия, но не изображение или номер паспорта, ваше имя или фотографию. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["Расширение учётной записи:"],
              },
              " Если вы полностью отозвали голос или ответ в зарегистрированной учётной записи, его могут заменить данные о вашем участии в качестве гостя, отвечающие условиям переноса. Приоритет имеют текущий выбор в зарегистрированной учётной записи и каждый ответ из неё целиком, даже если он не завершён. Сохранённая история остаётся отдельно. При объединении гостевая учётная запись закрывается навсегда. В течение 15 дней с момента объединения мы удаляем из рабочих систем оставшиеся непубличные данные гостя с учётом исключений, предусмотренных ниже в правилах хранения данных. Объединить две зарегистрированные учётные записи нельзя. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Выбранное или сгенерированное имя пользователя может отображаться рядом с опубликованным контентом; оно не обязано быть вашим настоящим именем. ",
            ],
          },
          {
            tag: "h3",
            children: ["Кто может видеть вашу информацию?"],
          },
          {
            tag: "p",
            children: [" Доступ зависит от активности и полномочий: "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Опубликованный контент, результаты, имена пользователей и контакты проектов и организаций могут быть общедоступны, скопированы или проиндексированы.",
                ],
              },
              {
                tag: "li",
                children: [
                  "Данные аутентификации, закрытые ключи и настройки учётной записи не публикуются.",
                ],
              },
              {
                tag: "li",
                children: [
                  " Участие связано с учётной записью до удаления этой связи. Участники могут получать собственные распределения кредитов QV; сохранение входных данных QV не публикует индивидуальные бюллетени и не разрешает их экспорт. ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Уполномоченные сотрудники Agora проверяют жалобы, аккаунты заявителей, соответствующие материалы, переводы, изображения, ссылки и решения модераторов. Только при жалобах на опубликованные утверждения и ответы, включая материалы организаторов, ведущим передаются причина и пояснение, но не данные аккаунта заявителя или статус проверки Agora. Не указывайте личные данные. Если вход невозможен, пишите на legal@zkorum.com. Для новых жалоб мы обычно храним доказательства и пояснения 180 дней после завершения проверки, а ограниченные записи аудита — 12 месяцев после завершения или до окончания ограничений, если это позже. Документированные юридические требования или расследования могут продлить эти сроки. ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: ["Какие данные о моём участии можно скачать?"],
          },
          {
            tag: "p",
            children: [
              "Можно запросить одну книгу Excel (XLSX) или ZIP-архив с таблицами Parquet для анализа. Для обоих форматов действуют одинаковые правила конфиденциальности. Какие данные можно скачать, зависит от ваших прав доступа.",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Любой, у кого есть доступ к обсуждению. "],
                  },
                  "Если экспорт включён, зарегистрированные пользователи и гости с привязкой к устройству могут скачать видимые утверждения с указанием времени публикации, даже если не участвовали в обсуждении. В файл также входят число голосов, результаты по группам мнений и итоги опросов, если они есть в отчёте. В публичных итогах опросов малые значения могут быть скрыты. В общедоступном файле не указаны имена пользователей, отдельные голоса, индивидуальные ответы на вопросы анкет и состав каждой группы.",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["Организаторы с правами владельца. "],
                  },
                  "Если ваш голос учтён в отчёте по картированию, организаторы могут сопоставить ваше имя пользователя с вашими утверждениями, группами мнений и ответами на опросы, включая необязательный текст. Ответы на опрос проекта используются во всех его активностях и попадают в выгрузки с индивидуальными ответами после того, как зафиксировано завершение опроса. Ответы на опрос активности могут попасть в выгрузку, даже если опрос не завершён. В общедоступных сводках ваш текст никогда не показывается. ",
                  "Организаторы видят выбранные варианты, пропуски, малые значения и отметку о завершении опроса, которая остаётся видна даже после удаления ответов. Если вы продолжите, не ответив на необязательный вопрос, он будет отмечен как пропущенный. Если вы вернётесь назад или закроете опрос, ответ на текущий вопрос не изменится. Организаторы могут запросить учтённые голоса с указанием утверждения, вашего выбора («согласен», «не согласен» или «не уверен») и времени регистрации голоса, если оно доступно.",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "В пределах одной выгрузки ваши записи связаны общим номером участника. Даже по публичной выгрузке можно сопоставить ваше утверждение и время его публикации с вашим именем пользователя в Agora. Мы не экспортируем данные для входа или проверки личности, однако вас могут узнать по написанному.",
            ],
          },
          {
            tag: "p",
            children: [
              "Если при экспорте данные считываются после отзыва ответов или удаления учётной записи, эти ответы не попадут в выгрузку. После удаления ответа на необязательный вопрос может остаться отметка о пропуске. Если при экспорте ваши ответы уже были считаны, они могут попасть в файл, даже если он будет готов позже. Прежние итоги и уже созданные файлы могут сохраниться (раздел 4.4). Воспользоваться действующей ссылкой для скачивания может любой, у кого она есть. Получатели могут хранить копии и делиться ими; мы не можем их отозвать (раздел 3.6). Перед каждой новой передачей данных мы объясняем, какие сведения и кому передадим, и получаем ваше согласие, если того требует закон.",
            ],
          },
          {
            tag: "h3",
            children: ["Планируемый переход на AT Protocol"],
          },
          {
            tag: "p",
            children: [
              " Возможный переход на AT Protocol может привести к передаче публичного контента, индивидуальных голосов и идентификаторов независимым сервисам вне контроля Agora, в том числе за пределами ЕЭЗ. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Порядок работы обсуждений с ограниченным доступом пока не определён. Контроль доступа не является сквозным шифрованием и не может помешать уполномоченным читателям копировать данные. ",
            ],
          },
          {
            tag: "p",
            children: [
              " До перехода мы объясним изменения и варианты выбора, обновим уведомление и получим необходимое согласие. Это не разрешает публиковать существующие сведения об участии с ограниченным доступом. ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["Сторонние сервисы"],
          },
          {
            tag: "p",
            children: [
              " Поставщики обрабатывают информацию, необходимую для их услуг, включая сетевые адреса. Обработка описана в их уведомлениях: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " (работает по всему миру) для доказательств личности с нулевым разглашением. Может обрабатывать IP-адреса для обеспечения безопасности и работы сервиса. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " получает полный номер для проверки по SMS и предотвращения злоупотреблений. Agora хранит защищённый хеш и частичные сведения о номере и стране. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " обрабатывает сетевые и браузерные сигналы для выявления злоупотреблений и улучшения сервиса. Включённые сервисы проксирования и безопасности также обрабатывают трафик и контент. См. ",
                  {
                    tag: "a",
                    children: ["Дополнение Turnstile о конфиденциальности"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " предоставляет услуги хостинга, хранения данных, электронной почты и диагностики, как правило, в Ирландии. Для отправки писем нужны адреса получателей и тексты сообщений. В США модель Amazon Ergo на платформе Bedrock составляет и проверяет высказывания на основе выбранных ответов, в том числе тех, которые видны только ведущим. Модель Mistral Large также работает в США и по запросу предлагает начальные высказывания. Если в настройках организаторов включено описание групп мнений с помощью ИИ, модель даёт группам названия, обобщает их взгляды и переводит названия и сводки. Полное журналирование входных и выходных данных Bedrock отключено. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " обрабатывает текст в США для необязательного перевода и резервного определения языка. Для перевода описаний групп Agora сначала обращается к Mistral Large, а при необходимости — к Google. Автоматическое определение нельзя отключить, даже если перевод выключен. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " предоставляет аналитику без файлов cookie на основе сведений о страницах и технической информации, а не учётных данных или черновиков. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " получает диагностику и записи взаимодействий с маскированием, отправляемые при ошибках, через нашу конфигурацию в ЕС, включая сведения о браузере, странице, маршруте, взаимодействиях и сети. Маскирование не гарантирует анонимность. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " Размещённый у нас Reacher проверяет действительность электронной почты по полному адресу и может обращаться к почтовым серверам или поставщикам проверок. Запросы ИИ и перевода не включают сопутствующие идентификаторы учётной записи и контактные данные, но не удаляют идентифицирующие сведения внутри текста. ",
            ],
          },
          {
            tag: "h3",
            children: ["Файлы cookie и аналитика"],
          },
          {
            tag: "p",
            children: [
              " Мы не используем рекламные файлы cookie или файлы cookie для межсайтового отслеживания и не продаём данные для рекламы. ",
            ],
          },
          {
            tag: "p",
            children: [
              " Хранилище браузера сохраняет ключи, сведения о сеансах, настройки и черновики до очистки. Само локальное сохранение не загружает черновики на сервер; отправка, импорт или запрошенная обработка ИИ передают соответствующие входные данные. Удаление на сервере не может стереть все локальные копии на устройствах. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "1. Когда применяется настоящая политика конфиденциальности?",
            ],
          },
          {
            tag: "p",
            children: [
              " Это уведомление применяется, когда вы пользуетесь нашим веб-сайтом или приложениями либо связываетесь с нами. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. Какие персональные данные мы обрабатываем и зачем?"],
          },
          {
            tag: "p",
            children: [
              " Мы получаем данные от вас, вашего устройства, организаторов и из импорта. В таблице указаны цели и правовые основания; ваши права описаны в разделе 6. ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["Какие персональные данные?"],
                      },
                      {
                        tag: "th",
                        children: ["Для чего?"],
                      },
                      {
                        tag: "th",
                        children: ["Правовое основание?"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Идентификатор устройства (DID — децентрализованный идентификатор)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Идентификаторы открытых ключей, сведения о браузере и устройстве и состояние сеанса для аутентификации и предотвращения злоупотреблений. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Законный интерес"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Неактивные записи о билетах на мероприятия",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Исторические идентификаторы проверок, даты и метаданные; больше не используются для доступа или определения права на участие. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Законный интерес"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Данные аутентификации — номер телефона",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Проверка номера, защищённый хеш, частичные сведения о номере и стране и записи противодействия злоупотреблениям для аутентификации. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Законный интерес"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Данные аутентификации — доказательство с нулевым разглашением на основе паспорта (Rarimo)",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Полученный на основе паспорта идентификатор уникальности, гражданство, пол и доказательство достижения возрастного порога для проверки права на участие и владения учётной записью, без полной даты рождения. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Законный интерес"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Информация об учётной записи"],
                          },
                          " (Имя пользователя, языки, настройки, статус и полномочия) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для управления учётной записью, настройками, полномочиями и уведомлениями. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Ваше согласие"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Ваши действия"],
                          },
                          " (Обсуждения, утверждения, голоса «согласен»/«не согласен»/«пропускаю», варианты в опросах, выбор лучшего и худшего варианта и попарные сравнения, распределение кредитов при квадратичном голосовании) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Контент, выборы и временные метки для участия и результатов. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Ваше согласие"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP-адрес"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для защиты сервиса и предотвращения атак. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Законный интерес"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Псевдонимные технические данные"],
                          },
                          " (Идентификаторы, ошибки, количественные показатели, данные о времени и технический контекст) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для надёжности и безопасности. Журналы инфраструктуры и поставщиков также могут содержать сведения о сети, запросах или базе данных. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Законный интерес"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Общение"],
                          },
                          " (Контактные данные, сообщения, жалобы и даты) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для общения с вами и рассмотрения запросов или жалоб. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" Законный интерес в общении с вами. "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Указанные выше персональные данные."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для исполнения юридических обязанностей и законных запросов органов власти. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Наша юридическая обязанность."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Указанные выше персональные данные."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для предотвращения мошенничества, нежелательных сообщений и несанкционированной активности. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Наша юридическая обязанность."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Указанные выше персональные данные."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Для защиты наших интересов в судебных разбирательствах.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Законный интерес в защите по правовым требованиям. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Указанные выше персональные данные."],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для слияния, приобретения или разделения, в том числе со сторонами за пределами ЕС. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Законный интерес в коммерческих сделках. ",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Данные расширения или объединения учётных записей",
                            ],
                          },
                          " (Пользовательский контент, устройства и настройки) ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " Для переноса гостевой активности в зарегистрированную учётную запись. ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["Ваше согласие и наш законный интерес."],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["Аутентификация по электронной почте"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Адрес, связь с учётной записью и устройством, коды и статус проверки и записи противодействия злоупотреблениям для аутентификации.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Законный интерес в аутентификации учётных записей и предотвращении злоупотреблений.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Производные сведения анализа и ранжирования",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Группы мнений, предпочтения и результаты на основе индивидуальных числовых входных данных: матриц голосования Polis, выборов BWS/pairwise и распределения кредитов QV.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Согласие на участие и анализ, с дополнительным условием для чувствительных данных, когда оно необходимо. Продолжение хранения после отзыва согласия требует самостоятельного правового основания.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Проекты, организации, документы и импорт",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Полномочия, контакты, файлы и контент для администрирования. Импорт может включать утверждения, голоса, идентификаторы участников и временные метки о людях, не являющихся пользователями.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Предоставление запрошенных услуг; законные интересы в ведении разрешённых проектов и импорте с учётом прав затронутых лиц и любого дополнительного правового условия, которое требуется.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Автоматическое определение языка, необязательная помощь ИИ (AI) и динамический перевод",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Текст, неопубликованные черновики, утверждения и краткие изложения, метаданные обработки для определения языка, запрошенного перевода и предложений или описаний ИИ.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Правовое основание обработки исходного контента; отдельное согласие, когда оно необходимо для необязательной обработки.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Обновления обсуждений по электронной почте, если функция включена",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Адреса, настройки, язык, история доставки, ссылки действий и отказы от рассылки или жалобы для выбранных обновлений и управления доставкой.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Согласие, когда необходимо; запрошенные действия с настройками; законные интересы в надёжной доставке без злоупотреблений.",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "Записи об удалении и делах с ограниченным доступом",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Запросы, проверки владения, сроки и ограниченные подтверждения по делам и очистке для удаления данных и предотвращения их восстановления.",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "Ваш запрос, юридические обязанности и обоснованные интересы безопасности или защиты по правовым требованиям.",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "Контент и характер голосования могут раскрывать политические взгляды или другую чувствительную информацию, для чего необходимо применимое правовое условие, включая явное согласие, когда оно требуется. Не указывайте ненужную персональную информацию о себе или других людях.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. С кем мы делимся вашими персональными данными?"],
          },
          {
            tag: "p",
            children: [
              " 3.1. В зависимости от функции и полномочий получателями могут быть: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "Вы — для доступа к учётной записи и запросов о реализации прав;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Посетители — для публичной информации и разрешённого экспорта, описанных выше;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Уполномоченные организаторы и сотрудники — для администрирования, ответов с ограниченным доступом, экспорта и модерации. Организаторы отвечают за последующее использование и сбор данных;",
                ],
              },
              {
                tag: "li",
                children: [
                  "Наши сотрудники и поставщики с надлежащими ограничениями доступа и соглашениями об обработке; и",
                ],
              },
              {
                tag: "li",
                children: [
                  " Органы власти, когда раскрытие требуется законом. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. Обработка за пределами ЕЭЗ включает ИИ и перевод в США и глобальные сервисы проверки и безопасности. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. Когда необходимо, передача основывается на применимых решениях об адекватности защиты или утверждённых механизмах либо стандартных договорных положениях с соответствующими мерами безопасности. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. Обратитесь по адресу legal@zkorum.com за сведениями о получателях, местах обработки и применимых гарантиях передачи, включая договорные. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. Мы можем хранить или передавать анонимные агрегаты. Само удаление связей с учётной записью не гарантирует анонимность: идентифицирующий текст, закономерности и результаты малых групп остаются персональными данными. ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. Мы направляем необходимые указания об удалении, исправлении или ограничении обработки и уведомления получателям, но не можем дистанционно стереть независимые скачанные, опубликованные или поисковые копии. Поставщики могут хранить записи для собственных законных целей. Ответ организатору раскрывает ему ваш адрес электронной почты и сообщение.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. Как долго мы храним ваши персональные данные?"],
          },
          {
            tag: "p",
            children: [
              " 4.1. Мы храним данные учётной записи, пока они нужны для целей раздела 2. Отзыв согласия прекращает обработку на его основании, если нет самостоятельного правового основания. Удаление учётной записи описано в разделе 6.7. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. Как только запрос на удаление учётной записи принят, вы сразу теряете доступ к ней, а ваше участие больше не учитывается при новых расчётах в реальном времени. Личные утверждения скрываются из текущих представлений. Сохранённые контрольные точки и снимки могут содержать тексты утверждений, которые разрешено показывать, и их переводы без указания вашего имени пользователя и без ссылки на ваш профиль. Числовые входные данные и сохранённые результаты не меняются. Открытые результаты обновляются асинхронно. В течение 15 дней с момента принятия запроса мы безвозвратно удаляем из рабочих систем вашу учётную запись и её непубличные данные. Удаление может начаться сразу, и отменить его нельзя. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Мы бессрочно храним числовые входные данные сохранённых результатов для анализа голосования и пересчёта, удаляя связи с учётной записью при окончательной очистке.",
            ],
          },
          {
            tag: "p",
            children: [
              "Когда данные подлежат окончательной очистке, мы проводим её без неоправданной задержки. Задержки при очистке не продлевают установленные законом сроки.",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. Сохраняются входные данные, использованные в сохранённых результатах, а не каждый бюллетень или расчёт. Обычное удаление не пересчитывает сохранённые показатели; отдельные исправления или повторный анализ могут их изменить. Исторические описания ИИ автоматически не переписываются; идентифицирующие фрагменты по-прежнему подпадают под право на удаление. Применимое удаление убирает результат и переводы полностью или удаляет из них затронутые сведения без создания замены. При повторном открытии удалённое или окончательно отвязанное участие исключается. Удаление обсуждения или проекта удаляет принадлежащие исключительно ему результаты и входные данные. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Результаты закрытой активности всегда рассчитываются по данным, сохранённым при закрытии. Модерация может менять результат закрытия по той же ссылке на контрольную точку; при повторном открытии результат по ссылке фиксируется. Для пересчёта итогов опроса по группам мнений, при выборе лучшего и худшего вариантов и при попарных сравнениях мы можем сохранять проверенные варианты ответов на опрос с номером участника, действующим только в пределах этой точки. В этих записях нет произвольного текста, индивидуальный выбор не публикуется. Это относится к опросам проекта и отдельного обсуждения. При квадратичном голосовании мы сохраняем только варианты, используемые в настроенных рейтингах, и связываем их с номером бюллетеня в рамках данного расчёта при закрытии. Отзыв ответа прекращает его использование в будущих текущих расчётах, но не удаляет варианты, сохранённые для этого расчёта при закрытии. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. Файлы хранятся, пока они нужны проекту или для другого действующего совместного использования. Существующий экспорт может содержать позднее удалённый контент; скачивание прекращается не позднее чем через 30 дней после создания, без продления. Обычное удаление не переписывает такие файлы; новый экспорт учитывает текущее состояние удаления. Файлы с истёкшим сроком действия оперативно очищаются. Отдельные запросы на удаление регулируются разделом 6. ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. Коды подтверждения и токены действий имеют срок действия и очищаются. Необходимые записи противодействия злоупотреблениям и вывода учётных данных из обращения сохраняются для защитной цели.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. Настройки рассылки, отказы от неё и записи доставки сохраняются для соблюдения выбора и устранения сбоев. Удаление учётной записи аннулирует ваши ссылки и удаляет ненужные данные получателя. Исходные данные событий доставки очищаются после обработки или устранения сбоев.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. Наши журналы приложения и базы данных в CloudWatch имеют скользящий срок хранения 180 дней; сроки поставщиков различаются. Удаление учётной записи не стирает все журналы. Материалы поддержки, модерации, безопасности или правовые доказательства с ограниченным доступом могут храниться дольше для конкретной цели, но не как архив всей учётной записи.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. Удалённые данные могут оставаться в резервных копиях с ограниченным доступом не более 30 дней после удаления из действующих систем, без возможности обычного использования. Копирование и восстановление не запускают этот срок заново; указания об удалении повторно применяются до предоставления доступа к восстановленным данным.",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. Для гостей история остаётся в текущей вкладке. При входе в аккаунт эти посещения в него не переносятся. Когда вы вошли в аккаунт, мы сохраняем идентификаторы открытых вами проектов и активностей и время последнего посещения каждого из них, чтобы история была доступна на разных устройствах. Каждая запись удаляется через 30 дней после последнего посещения соответствующего проекта или активности. Чтобы показать, где вы участвовали, мы используем ваши существующие материалы, голоса и ответы на опросы. Удаляется только запись о посещении, а не ваши материалы, голоса или ответы. Чтобы защитить конфиденциальность активностей, не включённых в список, мы можем использовать сведения о ваших недавних посещениях и участии, чтобы не передавать ссылки тем, кто раньше не открывал эти активности.",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: [
              "5. Как мы обеспечиваем безопасность ваших персональных данных?",
            ],
          },
          {
            tag: "p",
            children: [
              " Мы применяем соразмерный контроль доступа, шифрование, резервные копии с ограниченным доступом, минимизацию данных и мониторинг безопасности. Аутентификация использует коды подтверждения и криптографические ключи, а не сохраняемые пароли учётных записей. Ни один сервис не может гарантировать абсолютную безопасность. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. Ваши права в отношении персональных данных"],
          },
          {
            tag: "p",
            children: [
              " 6.1. Используйте средства управления учётной записью или обратитесь по адресу legal@zkorum.com, в том числе по поводу импортированных данных о людях, не являющихся пользователями. Мы соразмерно проверяем личность или владение, не обязательно с помощью удостоверяющих личность документов. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.2. В зависимости от обработки и правового основания вы имеете: ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["право на доступ к своим данным"],
              },
              {
                tag: "li",
                children: ["право на исправление своих данных"],
              },
              {
                tag: "li",
                children: [
                  "право возражать против обработки своих персональных данных",
                ],
              },
              {
                tag: "li",
                children: ["право на ограничение обработки данных"],
              },
              {
                tag: "li",
                children: ["право на удаление своих данных"],
              },
              {
                tag: "li",
                children: ["право отозвать ранее данное согласие"],
              },
              {
                tag: "li",
                children: ["право на переносимость своих данных"],
              },
              {
                tag: "li",
                children: [
                  " право подать жалобу в компетентный орган по защите данных. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. Мы объясняем любые разрешённые или требуемые законом ограничения этих прав. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. Запросы о реализации прав бесплатны. Мы отвечаем без неоправданной задержки, обычно в течение месяца. Сложность или большое число запросов могут потребовать ещё до двух месяцев; о продлении мы сообщаем в первый месяц. При явно необоснованных или чрезмерных запросах мы обязаны обосновать законный отказ или разумную плату. Сроки ответа не оправдывают задержку необходимого удаления. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. В пределах ваших полномочий средства управления позволяют менять контент и настройки, отзывать или изменять поддерживаемые виды участия с учётом правил открытых и закрытых активностей. Удаление учётной записи и удаление контента — отдельные действия. Чтобы удалить текст также из сохранённых контрольных точек, управляйте контентом до удаления учётной записи. Явное удаление контента скрывает текст, версии, переводы и авторство. Применимые запросы на удаление данных не требуют вручную удалять каждый вклад. ",
            ],
          },
          {
            tag: "p",
            children: [
              "Если отзыв поддерживается, после завершения итогового расчёта, можно отдельно отозвать голос по каждому утверждению или ответ на каждое сравнение. При квадратичном голосовании можно отозвать только весь бюллетень целиком. Отозванные данные исключаются из новых расчётов по текущим данным; сохранённые исходные данные и персонализация прошлых результатов не удаляются. В открытых или повторно открытых активностях при отзыве ответов на опрос активности ваши голоса перестают учитываться в этой активности. При отзыве ответов на опрос проекта это правило действует во всех открытых или повторно открытых активностях проекта. Другие опросы это не затронет. ",
            ],
          },
          {
            tag: "p",
            children: [
              "После завершения итогового расчёта отзыв голоса или ответа не меняет опубликованные числа. До повторного открытия голосовать нельзя. При повторном открытии отозванные голоса и ответы не учитываются. После окончательного удаления связей средства управления учётной записью не позволяют получать, изменять или отзывать отвязанные числовые записи, и новая учётная запись не может вернуть их себе.",
            ],
          },
          {
            tag: "p",
            children: [
              "Перед удалением проекта удалите все опубликованные в нём активности. При удалении проекта его черновики и документы тоже удаляются. Оба действия необратимы. Организацию можно удалить, только когда ей больше не принадлежит ни один проект.",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. Записи безопасности:"],
          },
          {
            tag: "p",
            children: [
              " Ограниченные записи противодействия злоупотреблениям, блокировки учётных данных, отказов от рассылки и доказательства удаления, безопасности или по правовым вопросам могут сохраняться для конкретных целей, но не полные доказательства аутентификации, секреты проверки или общая копия удалённой учётной записи. ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. Как удалить учётную запись:"],
          },
          {
            tag: "p",
            children: [
              " Запросите удаление через средства управления учётной записью. Если вы последний действующий администратор организации, передайте полномочия администратора или отдельно удалите организацию, прежде чем удалять свою учётную запись. Если мы отклоним запрос, ваша учётная запись останется действующей. Что скрывается, удаляется или сохраняется, описано в разделе 4. ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["При принятии запроса:"],
                  },
                  " Удаление учётной записи нельзя отменить. Мы отзываем сеансы, прекращаем ваше членство в организациях, перестаём отправлять связанные с учётной записью письма и прекращаем непубличную обработку по этой записи. Уже запущенные операции могут завершиться. ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["При повторной регистрации:"],
                  },
                  " Вы можете сразу зарегистрироваться с теми же учётными данными, если они подходят для регистрации и пройдут обычную проверку. Вы получите новую учётную запись. Ваше прежнее членство в организациях не восстановится, а ваше прежнее участие не будет связано с новой учётной записью. ",
                ],
              },
              {
                tag: "li",
                children: [
                  { tag: "strong", children: ["При окончательной очистке:"] },
                  " Мы удаляем непубличные данные учётной записи и ненужные связи с ней. В сохранённых результатах по-прежнему могут отображаться тексты высказываний, которые разрешено показывать, и их существующие переводы, но без вашего имени пользователя и ссылки на профиль. Если вы удалили само высказывание, его текст и переводы остаются скрытыми и в сохранённых результатах. ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "При удалении учётной записи сохраняются организации, проекты, активности, указанные в них публичные сведения о причастных организациях и их логотипы, а также вклад других людей. Принадлежащие проекту исходные утверждения сохраняются без публичного указания вашего авторства. Для удаления этих ресурсов нужны отдельные полномочия.",
            ],
          },
          {
            tag: "p",
            children: [
              " Чтобы подать предусмотренный законом запрос на удаление данных, не нужно ждать плановой очистки. Удаление учётной записи не означает отказа от законных прав на защиту данных. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. Подайте жалобу по адресу ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              " или непосредственно в компетентный орган по защите данных, в том числе французскую CNIL (",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "). ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. Важная информация для жителей Калифорнии"],
          },
          {
            tag: "p",
            children: [
              " 7.1. Согласно Закону Калифорнии о защите конфиденциальности потребителей (CCPA), категории данных, собранных, использованных и переданных за последние 12 месяцев, описаны выше вместе с соответствующими целями. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. Мы не продавали вашу персональную информацию, то есть не раскрывали её за денежное или иное ценное встречное предоставление. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. Вы можете запросить доступ, удаление и сведения о наших практиках по разделу 6. Мы проверяем запросы и можем потребовать подтверждение полномочий представителя действовать от вашего имени. ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. Осуществление прав не влияет на цены или качество услуг, кроме разрешённых законом случаев. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. Изменения настоящей политики конфиденциальности"],
          },
          {
            tag: "p",
            children: [
              " 8.1. Мы можем по собственной инициативе изменять настоящую политику конфиденциальности в любое время. Если существенные изменения могут повлиять на обработку ваших персональных данных, мы сообщим вам о них обычным для нашего общения способом (например, по электронной почте или сообщением на платформе). ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. Рекомендуем ознакомиться с последней версией настоящей политики конфиденциальности на нашем веб-сайте (https://agoracitizen.network/). В политике указана дата её последнего изменения. ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. У вас есть вопросы?"],
          },
          {
            tag: "p",
            children: [
              " Свяжитесь с нашим ответственным за конфиденциальность: ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  "zh-hans": {
    title: "隐私政策",
    automatedTranslationNotice: {
      title: "自动翻译",
      statement:
        "本隐私政策由自动翻译生成。英文版本是唯一具有权威效力的版本；如有任何差异，仅以英文版本为准。",
      viewEnglish: "查看具有权威效力的英文版本",
      viewTranslation: "查看译文",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network 由以下公司开发： ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          "。 ",
        ],
      },
      {
        tag: "p",
        children: [" ZKorum SAS（“Agora”或“我们”）负责本声明所述的个人数据。 "],
      },
      {
        tag: "p",
        children: [
          " 联系方式： ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          "。加利福尼亚州居民请参阅第7节。 ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["内容可见性与参与记录"],
          },
          {
            tag: "p",
            children: [
              " 已发布的内容和结果通常公开，但受访问限制约束。未列出的对话仍可能通过链接访问；不出现在搜索结果中不代表保密。 ",
            ],
          },
          {
            tag: "p",
            children: [" 您无需账户即可浏览。如要参与： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["访客："],
                  },
                  " 在允许的情况下，通过基于设备的账户参与。丢失其存储的密钥可能导致无法访问账户。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["注册账户："],
                  },
                  " 可用的验证方式包括： ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["电子邮件地址："],
                          },
                          " 一次性验证码证明地址所有权，而非身份或个人唯一性。 ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["电话号码："],
                          },
                          " 通过短信（SMS）发送的一次性验证码进行验证 ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          "：基于护照的零知识证明（ZKP）验证 ",
                        ],
                      },
                    ],
                  },
                  " 对话可能要求采用特定方式。护照验证披露资格信息，而非您的护照图像、号码、姓名或照片。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["账户升级："],
              },
              " 如果您已在注册账户中完全撤回某项选择，符合条件的访客参与记录可以取代该选择。注册账户现有的选择和整份回答优先保留，即使回答尚未完成。已保存的历史记录仍单独保留。合并会永久关闭访客账户。除下文列明的数据保留例外情形外，我们将在合并后 15 天内从线上系统中删除剩余的访客私密数据。两个注册账户不能合并。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 您选择或自动生成的用户名可能随已发布内容显示，无须使用真实姓名。 ",
            ],
          },
          {
            tag: "h3",
            children: ["谁可以看到您的信息？"],
          },
          {
            tag: "p",
            children: [" 访问范围取决于活动和权限： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "已发布的内容、结果、用户名以及项目/组织联系方式可能公开、被复制或被索引。",
                ],
              },
              {
                tag: "li",
                children: ["身份验证详情、私钥和账户设置不会公开。"],
              },
              {
                tag: "li",
                children: [
                  " 参与记录在解除关联前与账户关联。参与者可以检索自己的 QV 分配；保留 QV 输入不会公开个人选票，也不会开放个人选票导出。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Agora 授权人员可审查举报、举报人账户、相关内容、翻译、图片、链接及审核决定。仅当举报涉及已发布的陈述或回复（包括组织者发布的内容）时，活动引导员才会收到原因和说明，不会收到举报人账户详情或 Agora 的审查状态。请勿透露身份。无法登录时请联系 legal@zkorum.com。对于新举报，证据和说明通常在审查结束后保存180天，有限的审计记录保存至审查结束后12个月或限制到期，以较晚者为准。有记录的法律或调查保全要求可延长这些期限。 ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: ["他人可以下载哪些与我参与活动有关的信息？"],
          },
          {
            tag: "p",
            children: [
              "您可以申请一份 Excel 工作簿（XLSX），或一个包含 Parquet 数据表的 ZIP 压缩包，用于分析。两种格式适用相同的隐私规则。您可以下载哪些内容取决于您的权限。",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["任何有权访问该对话的人："],
                  },
                  "启用导出功能时，注册用户和通过设备参与的访客均可下载可见的陈述及其发布时间，无需参与过该对话。如果报告中有相应数据，文件还会包含票数、意见群组结果及问卷统计。公开的问卷结果可能隐藏人数较少的统计项。公开文件不列出参与者的用户名、逐条投票记录、个人问卷回答或各群组的成员名单。",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["具有所有者权限的组织者："],
                  },
                  "如果观点映射报告计入了您的投票，组织者可以将您的用户名与您的陈述、所属意见群组和问卷回答（包括选填的文字）关联起来。项目问卷回答在项目内各活动中通用，系统记录问卷已完成后，导出的个人明细就会包含这些回答。即使活动问卷尚未完成，回答也可能出现在导出文件中。公开分类统计不会显示您填写的文字。",
                  "组织者可以看到您选择的选项、跳过的题目和人数较少的统计项。即使清空回答，组织者仍能看到已有的问卷完成记录。留空选答题并继续会记为跳过。返回或关闭问卷不会更改当前题目的回答。组织者可要求导出计入报告的逐条投票记录，包括陈述、您的选择（同意、不同意或不确定）及记录时间（如有）。",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "同一份导出文件中的参与者编号可以将您的不同记录关联起来。即使在公开导出文件中，他人也可能根据陈述及其时间戳找到您在 Agora 上的用户名。我们不导出登录或身份验证信息，但您写的内容可能暴露您的身份。",
            ],
          },
          {
            tag: "p",
            children: [
              "如果导出程序在您撤回回答或删除账户后才读取数据，文件就不会包含这些回答。如果此前已读取您的回答，即使文件稍后才生成，也可能包含这些回答。清除选答题的回答后，可能会留下跳过记录。先前的统计结果和已有文件可能会保留（第 4.4 节）。任何持有有效下载链接的人都能使用该链接。接收者可以保留或分享副本，我们无法收回（第 3.6 节）。在以新的方式披露信息前，我们会说明将向谁提供哪些信息，并在法律要求时征得您的同意。",
            ],
          },
          {
            tag: "h3",
            children: ["计划中的 AT Protocol 迁移"],
          },
          {
            tag: "p",
            children: [
              " 可能进行的 AT Protocol 迁移可能会将公开内容、个人投票和标识符共享给 Agora 无法控制的独立服务，包括欧洲经济区（EEA）以外的服务。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 受限对话的安排尚未确定。访问控制并非端到端加密，无法阻止经授权的读取者复制数据。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 迁移前，我们会说明变更和可选方案，更新本声明，并取得所需同意。这不授权公开现有的受限参与信息。 ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["第三方服务"],
          },
          {
            tag: "p",
            children: [
              " 提供商处理服务所需的信息，包括网络地址。其声明说明了各自的处理方式： ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " （全球）用于零知识身份证明。可能为安全和服务运营目的处理IP地址。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " 接收您的完整号码，用于短信验证和防止滥用。Agora 存储受保护的哈希值及部分号码/国家信息。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " 处理网络/浏览器信号，用于检测滥用和改进服务。已启用的代理/安全服务还会处理流量和内容。请参阅 ",
                  {
                    tag: "a",
                    children: ["Turnstile 隐私附录"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " 通常在爱尔兰提供托管、存储、电子邮件和诊断服务。发送电子邮件需要收件人地址和邮件内容。在美国，Bedrock 上的 Amazon Ergo 根据选定的回复起草和核对陈述，其中可能包括仅主持人可见的回复。Mistral Large 也在美国运行，应请求推荐初始陈述。如果组织者的设置启用了 AI 意见群组描述功能，该模型还会生成和翻译群组名称和摘要。Bedrock 的完整输入和输出日志记录功能已停用。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " 在美国处理文本，用于可选翻译和备用语言检测。翻译群组描述时，Agora 优先使用 Mistral Large，必要时改用 Google。自动检测无法禁用，即使关闭翻译也是如此。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " 使用页面和技术信息提供无Cookie分析，不使用凭据或草稿。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " 通过我们的欧盟配置接收诊断信息，以及经遮蔽处理、由错误触发的交互回放，包括浏览器、页面、路由、交互和网络信息。遮蔽不保证匿名性。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 我们自行托管的 Reacher 使用您的完整地址检查电子邮件有效性，可能联系邮件服务器或验证提供商。AI/翻译请求不附带账户和联系标识符，但不会移除文本内的身份识别信息。 ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookie与分析"],
          },
          {
            tag: "p",
            children: [
              " 我们不使用广告或跨网站跟踪Cookie，也不为广告目的出售数据。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 浏览器存储会保留密钥、会话信息、偏好和草稿，直至清除。本地保存本身不会上传草稿；提交、导入或请求AI处理会发送相关输入。服务器删除无法清除每一份设备本地副本。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. 本隐私政策何时适用？"],
          },
          {
            tag: "p",
            children: [
              " 当您使用我们的网站或应用，或联系我们时，本声明适用。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. 我们处理哪些个人数据，为什么处理？"],
          },
          {
            tag: "p",
            children: [
              " 我们从您、您的设备以及组织者/导入中接收数据。下表列出目的和法律依据；第6节说明您的权利。 ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["哪些个人数据？"],
                      },
                      {
                        tag: "th",
                        children: ["为什么？"],
                      },
                      {
                        tag: "th",
                        children: ["法律依据？"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["设备标识符和会话"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 公钥标识符、浏览器/设备信息和会话状态，用于身份验证和防止滥用。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["合法利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["已停用的活动门票记录"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 历史验证标识符、日期和元数据；不再用于访问或资格判断。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["合法利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["身份验证数据——电话号码"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 号码验证、受保护的哈希值、部分号码/国家信息及反滥用记录，用于身份验证。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["合法利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "身份验证数据——护照零知识证明（Rarimo）",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 源自护照的唯一性标识符、国籍、性别和年龄门槛证明，用于资格及所有权核验，不含完整出生日期。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["合法利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["账户信息"],
                          },
                          " （用户名、语言、偏好、状态和权限） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用于管理您的账户、偏好、权限和通知。 "],
                      },
                      {
                        tag: "td",
                        children: ["您的同意"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["您的操作"],
                          },
                          " （对话、陈述、同意/不同意/跳过投票、问卷选择、最佳/最差及两两比较（pairwise），以及二次方投票的点数分配） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 内容、选择和时间戳，用于参与和生成结果。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["您的同意"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP地址"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用于保护服务和防止攻击。 "],
                      },
                      {
                        tag: "td",
                        children: ["合法利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["假名化技术数据"],
                          },
                          " （标识符、错误、计数、耗时和技术上下文） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用于可靠性和安全性。基础设施/提供商日志也可能包含网络、请求或数据库上下文。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["合法利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["通信"],
                          },
                          " （联系方式、消息、举报和日期） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用于与您沟通及处理请求或举报。 "],
                      },
                      {
                        tag: "td",
                        children: [" 与您沟通方面的合法利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述个人数据。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用于履行法律义务及响应主管机关的合法请求。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["我们的法律义务。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述个人数据。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用于防止欺诈、不受欢迎的消息及未经授权的活动。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["我们的法律义务。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述个人数据。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["用于在法律诉讼中进行抗辩。"],
                      },
                      {
                        tag: "td",
                        children: [" 就法律主张进行抗辩方面的合法利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述个人数据。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用于合并、收购或分拆，包括涉及欧盟以外的各方。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 我们开展商业交易的合法利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["账户升级/合并数据"],
                          },
                          " （用户内容、设备和偏好） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用于将访客活动转移至注册账户。 "],
                      },
                      {
                        tag: "td",
                        children: ["您的同意及我们的合法利益。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["电子邮件身份验证"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "地址、账户/设备关联、验证码/状态及反滥用记录，用于身份验证。",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["账户身份验证和防止滥用方面的合法利益。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["衍生分析和排名信息"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "观点群组、偏好和结果，使用个人数值输入：Polis 投票矩阵、BWS/pairwise 选择和 QV 点数分配。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "对参与和分析的同意，涉及敏感数据时须满足所需的额外条件。撤回后继续保留需要独立的法律依据。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["项目、组织、文档和导入"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "权限、联系人、文件和内容，用于管理。导入可能包含非用户的陈述、投票、参与者标识符和时间戳。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "所请求的服务及经授权项目/导入方面的合法利益，同时尊重受影响人员的权利，并满足额外的必要法律条件。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["自动语言检测、可选AI辅助和动态翻译"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "文本、未发布草稿、陈述/摘要及处理元数据，用于语言检测、所请求的翻译和AI建议/描述。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "底层内容的法律依据；可选处理需要同意时，取得特定同意。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["对话电子邮件更新（如已启用）"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "地址、偏好、语言、投递历史、操作链接及退订/投诉信息，用于您选择接收的更新和投递管理。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "需要时取得的同意；所请求的偏好操作；可靠、无滥用投递方面的合法利益。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["删除和受限个案记录"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "请求、所有权核验、截止时间及有限的个案/清理证据，用于删除数据和防止已删除数据被还原。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "您的请求、法律义务，以及有正当理由的安全或法律主张相关利益。",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "内容和投票模式可能揭示政治观点或其他敏感信息，需要满足适用的法律条件，包括在需要时取得明示同意。请避免提供关于您自己或他人的不必要个人信息。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. 我们与谁共享您的个人数据？"],
          },
          {
            tag: "p",
            children: [" 3.1. 根据功能和权限，接收者包括： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["您本人，用于账户访问和权利请求；"],
              },
              {
                tag: "li",
                children: ["访问者，用于获取上述公开信息和获准的导出文件；"],
              },
              {
                tag: "li",
                children: [
                  "经授权的组织者/工作人员，用于管理、受限答复、导出和内容审核。组织者对其后续使用和收集负责；",
                ],
              },
              {
                tag: "li",
                children: [
                  "我们的人员和提供商，受适当访问限制及处理者安排约束；以及",
                ],
              },
              {
                tag: "li",
                children: [" 依法必须披露时的主管机关。 "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. 欧洲经济区（EEA）以外的处理包括美国的AI/翻译服务及全球验证/安全服务。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. 在需要时，数据传输依据适用的充分性决定、获批准的框架，或标准合同条款及相关安全措施。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. 请联系 legal@zkorum.com，了解接收者/地点详情及适用的传输保障措施，包括合同保障措施。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. 我们可能保留或共享匿名汇总结果。仅移除账户关联并不保证匿名性：可识别身份的文本、模式和小群体结果仍属于个人数据。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. 我们发出所需的删除/更正/限制指令并通知接收者，但无法远程清除独立下载、发布或搜索引擎中的副本。提供商可能为其自身合法目的保留记录。回复组织者会向其共享您的电子邮件地址和消息。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. 我们保留您的个人数据多久？"],
          },
          {
            tag: "p",
            children: [
              " 4.1. 我们在实现第2节所述目的所需的期间内保留账户数据。撤回同意会终止基于同意的处理，但存在独立法律依据的情形除外。账户删除详见第6.7节。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. 账户删除请求一经接受，你将立即失去访问权限，相关参与记录也不再纳入新的实时计算。个人陈述会从当前视图中隐藏。留存的检查点和快照中可能仍包含获准保留的陈述文本及译文，但不包含你的用户名或个人资料链接。数值输入和已保存的结果保持不变。开放活动的结果会异步更新。我们会在接受删除请求之日起15天内，从线上系统中永久删除你的账户及账户中的私密数据。删除操作可能立即开始，且无法撤销。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "我们无限期保留已保存结果的数值输入，用于投票分析和重新计算，并在永久清理时移除账户关联。",
            ],
          },
          {
            tag: "p",
            children: [
              "数据一旦符合清理条件，清理不得无故拖延。清理延迟不会延长法定期限。",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. 保留的输入是已保存结果所使用的输入，并非每一张选票或每一次计算。常规删除不会重新计算已保存的数值；另行更正或重新分析可能使其改变。历史AI描述不会自动改写；可识别身份的摘录仍受删除权约束。适用的删除会移除或遮蔽受影响的输出/译文，不生成替代内容。重新开放时，已删除或永久解除关联的参与记录不再纳入计算。删除对话/项目会移除其独占拥有的结果和输入。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "活动关闭期间，结果始终根据关闭时保留的数据计算。审核可更新同一检查点链接下的结束时结果；讨论重新开放后，该链接对应的结果即固定。为重新计算各意见群组、最佳与最差选项比较以及两两比较中的问卷汇总数据，我们可能保留经验证的问卷作答选择，并关联仅在该检查点内使用的参与者编号。这些记录不含自由文本，也不会公开个人选择。这适用于项目问卷和活动问卷。对于二次方投票，我们只保留已配置的排名所用的选项，并关联仅用于此次关闭计算的选票编号。撤回问卷回答后，今后的实时计算不再使用该回答，但不会删除为此次关闭计算保留的选项。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. 文件在其项目或其他有效共享用途需要时保留。现有导出文件可能包含后来删除的内容；下载最迟在生成后30天到期，不予延长。常规删除不会改写这些文件；新导出文件按当前删除状态生成。到期文件会及时清理。特定删除请求遵循第6节。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. 验证码和操作令牌到期后会被清理。必要的反滥用和凭据停用记录会为其保护目的保留。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. 电子邮件偏好、退订和投递记录会为尊重您的选择和解决投递失败而保留。删除账户会使您的链接失效，并移除不必要的收件人详情。原始投递事件数据会在处理或故障解决后清除。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. 我们的 CloudWatch 应用/数据库日志采用滚动180天保留政策；提供商的保留期限各不相同。删除账户不会清除每一条日志。受限的支持、审核、安全或法律证据可能为其特定目的保留更久，但不作为完整账户档案。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. 数据从线上系统实际移除后，已删除数据可能在受限备份中保留最多30天，不可用于常规使用。复制或恢复不会重新起算该期限；恢复的数据开放访问前会重新应用删除指令。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. 访客的历史记录仅保留在当前标签页中，登录时不会将这些访问记录添加到账号。登录后，我们会保存您打开的项目和活动的标识符及各自的最后访问时间，方便您在不同设备上查看历史记录。每条记录在您最后一次访问相应项目或活动的 30 天后过期。我们根据您已有的贡献和问卷回答显示您参与过哪些项目和活动。过期时仅删除访问记录，不会删除您的贡献或回答。 为了保护未列出活动的隐私，我们可能会使用您最近的访问和参与记录，以免向从未访问过这些活动的人分享活动链接。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. 我们如何保障您的个人数据安全？"],
          },
          {
            tag: "p",
            children: [
              " 我们采用与风险相称的访问控制、加密、受限备份、数据最小化和安全监测。身份验证使用验证码和密码学密钥，而非存储账户密码。任何服务都无法保证绝对安全。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. 您对个人数据享有的权利"],
          },
          {
            tag: "p",
            children: [
              " 6.1. 请使用账户功能或联系 legal@zkorum.com，包括就非用户的导入数据提出请求。我们以适度方式验证身份或所有权，不一定需要身份证件。 ",
            ],
          },
          {
            tag: "p",
            children: [" 6.2. 根据处理活动和法律依据，您享有以下权利： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["访问您的数据的权利"],
              },
              {
                tag: "li",
                children: ["更正您的数据的权利"],
              },
              {
                tag: "li",
                children: ["反对处理您的个人数据的权利"],
              },
              {
                tag: "li",
                children: ["限制数据处理的权利"],
              },
              {
                tag: "li",
                children: ["要求删除您的数据的权利"],
              },
              {
                tag: "li",
                children: ["撤回您先前给予的同意的权利"],
              },
              {
                tag: "li",
                children: ["转移您的数据的权利"],
              },
              {
                tag: "li",
                children: [" 向有管辖权的数据保护机关提出投诉的权利。 "],
              },
            ],
          },
          {
            tag: "p",
            children: [" 6.3. 我们会说明法律允许或要求的任何权利限制。 "],
          },
          {
            tag: "p",
            children: [
              " 6.4. 权利请求免费。我们会在不无故拖延的情况下回应，通常在1个月内。复杂或大量请求可能需要再延长最多2个月；我们会在第1个月内说明延期。对于明显缺乏依据或过度的请求，任何合法拒绝或合理收费均须说明理由。回应期限不能成为延迟执行必要删除的理由。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. 在您的权限范围内，相关功能可让您管理内容/偏好，以及撤回或更改受支持的参与记录，但须遵循开放/关闭规则。删除账户与删除内容是两种独立操作。若要同时从保留的检查点中移除文本，请在删除账户前管理内容。明确删除内容会遮蔽文本、各版本、译文和署名。适用的删除请求不要求您手动删除每项贡献。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "在支持此功能的讨论中，关闭结算完成后可单独撤回对某条陈述的投票或对某次比较的回答。二次方投票只能撤回整张选票。今后的实时计算将不再计入已撤回的内容，但保留的数据和历史个性化显示不会被清除。在开放或重新开放的活动中，撤回活动问卷回答后，您的投票将不再计入该活动的结果。撤回项目问卷回答后，这一规则适用于该项目中所有开放或重新开放的活动。其他问卷不受影响。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "关闭结算完成后，撤回投票或回答不会改变已公布的数字。重新开放前不能再次投票。活动重新开放时，已撤回的内容不再计入。永久解除关联后，账户功能无法检索、更改或撤回已解除关联的数值记录，新账户也无法重新认领这些记录。",
            ],
          },
          {
            tag: "p",
            children: [
              "删除项目前，请先删除已发布的活动。删除项目也会删除其中的草稿和文档。这两项操作都无法撤销。只有当组织不再拥有任何项目时，才能删除该组织。",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. 安全记录："],
          },
          {
            tag: "p",
            children: [
              " 有限的反滥用、已屏蔽凭据、退订以及删除/安全/法律证据可能为其特定目的保留，但不包括完整身份验证证明、验证秘密信息或已删除账户的通用副本。 ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. 如何删除您的账户："],
          },
          {
            tag: "p",
            children: [
              " 请通过账户功能请求删除。如果您是某个组织最后一位仍在任的管理员，请先移交管理权限或另行删除该组织，再删除您的账户。如果我们拒绝您的请求，您的账户仍可继续使用。第4节说明哪些信息会被隐藏、删除或保留。 ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["请求获接受时："],
                  },
                  " 账户删除无法撤销。您的会话将被撤销，组织成员身份随之终止。我们将停止发送与该账户相关的后续电子邮件，并停止相关的私密处理。已发出的操作仍可能完成。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["如果您重新注册："],
                  },
                  " 您可以立即使用原先符合条件的凭据重新注册，但仍须通过常规验证。您将获得一个新账户，原有的组织成员身份和参与记录不会转入新账户。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["永久清理时："],
                  },
                  " 我们会删除账户的私密数据及不再需要的账户关联。已保存的结果仍可能显示允许保留的陈述原文及已有译文，但不会显示您的用户名或个人资料链接。如果您删除了陈述本身，其原文和译文在已保存的结果中也会保持隐藏。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "组织、项目、活动及其公开署名和标志，以及他人的贡献，均不会因删除账户而被删除。项目拥有的初始陈述会保留，但不再公开显示您的署名。删除这些资源需要另行授权。",
            ],
          },
          {
            tag: "p",
            children: [
              " 提出法定删除请求无须等待计划中的清理。删除账户不代表放弃您的法定数据保护权利。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. 您可向以下地址投诉： ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              "，或直接向有管辖权的数据保护机关投诉，包括法国的 CNIL（",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "）。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. 加利福尼亚州居民的重要信息"],
          },
          {
            tag: "p",
            children: [
              " 7.1. 根据《加利福尼亚州消费者隐私法》（CCPA），过去12个月收集、使用和共享的数据类别及其用途如上所述。 ",
            ],
          },
          {
            tag: "p",
            children: [" 7.2. 我们未以金钱或其他有价值的对价出售个人信息。 "],
          },
          {
            tag: "p",
            children: [
              " 7.3. 您可按照第6节请求访问、删除及了解我们的处理方式。我们会验证请求，并可能要求证明代理人已获授权代表您行事。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.4. 行使权利不会影响价格或服务质量，但法律允许的情形除外。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. 本隐私政策的变更"],
          },
          {
            tag: "p",
            children: [
              " 8.1. 我们可以随时自行修改本隐私政策。如果本隐私政策的重大变更可能影响您的个人数据处理，我们会通过通常与您沟通的方式告知您这些变更（例如通过电子邮件或平台上的消息）。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. 请在我们的网站（https://agoracitizen.network/）阅读本隐私政策的最新版本。隐私政策会载明最近一次修改的日期。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. 您有任何疑问吗？"],
          },
          {
            tag: "p",
            children: [
              " 联系我们的隐私负责人： ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
  "zh-hant": {
    title: "隱私權政策",
    automatedTranslationNotice: {
      title: "自動翻譯",
      statement:
        "本隱私權政策係以自動翻譯產生。英文版本為唯一具有權威效力的版本；如有任何差異，一律以英文版本為準。",
      viewEnglish: "查看具權威效力的英文版本",
      viewTranslation: "查看譯文",
    },
    nodes: [
      {
        tag: "p",
        children: [
          " Agora Citizen Network 的開發者為 ",
          {
            tag: "a",
            children: ["ZKorum SAS"],
            href: "https://www.societe.com/societe/zkorum-984736173.html",
            external: true,
          },
          "。 ",
        ],
      },
      {
        tag: "p",
        children: [
          " ZKorum SAS（「Agora」或「我們」）負責本通知所述的個人資料。 ",
        ],
      },
      {
        tag: "p",
        children: [
          " 聯絡方式： ",
          {
            tag: "a",
            children: ["legal@zkorum.com"],
            href: "mailto:legal@zkorum.com",
          },
          "。加州居民請參閱第 7 節。 ",
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["內容可見性與參與紀錄"],
          },
          {
            tag: "p",
            children: [
              " 已發布的內容及結果通常公開，但受存取限制約束。不列出的對話仍可能透過連結存取；不出現在搜尋結果中並不代表保密。 ",
            ],
          },
          {
            tag: "p",
            children: [" 您無須帳戶即可瀏覽。若要參與： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["訪客："],
                  },
                  " 在允許時，透過以裝置為基礎的帳戶參與。遺失儲存的金鑰可能使您無法存取帳戶。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["已註冊帳戶："],
                  },
                  " 可用的驗證方式包括： ",
                  {
                    tag: "ul",
                    children: [
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["電子郵件地址："],
                          },
                          " 一次性驗證碼證明地址所有權，而非身分或唯一性。 ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "strong",
                            children: ["電話號碼："],
                          },
                          " 透過 SMS 傳送的一次性驗證碼進行驗證 ",
                        ],
                      },
                      {
                        tag: "li",
                        children: [
                          {
                            tag: "a",
                            children: ["Rarimo"],
                            href: "https://rarimo.com/privacy-notice.html",
                            external: true,
                          },
                          "：以護照為基礎的零知識證明（ZKP）驗證 ",
                        ],
                      },
                    ],
                  },
                  " 對話可能要求特定驗證方式。護照驗證會揭露資格資訊，而非您的護照影像、號碼、姓名或照片。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              {
                tag: "strong",
                children: ["帳戶升級："],
              },
              " 符合條件的訪客參與紀錄可以取代您在註冊帳戶中已完全撤回的選擇。如有衝突，以註冊帳戶目前的選擇和整份回答為準，即使回答尚未完成。已儲存的歷史紀錄仍會分開保留。合併後，訪客帳戶將永久關閉。除下文列明須保留資料的例外情形外，我們會在合併後 15 天內，從正式運作中的系統刪除剩餘的訪客私人資料。兩個已註冊帳戶無法合併。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 您自行選擇或產生的使用者名稱可能與已發布內容一併顯示；它不必是真實姓名。 ",
            ],
          },
          {
            tag: "h3",
            children: ["誰可以看到您的資料？"],
          },
          {
            tag: "p",
            children: [" 存取權取決於活動及權限： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  "已發布內容、結果、使用者名稱及專案／組織聯絡資料可能公開、被複製或建立索引。",
                ],
              },
              {
                tag: "li",
                children: ["身分驗證細節、私密金鑰及帳戶設定不會公開發布。"],
              },
              {
                tag: "li",
                children: [
                  " 參與資料在解除連結前會與帳戶連結。參與者可取回自己的 QV 分配；保留 QV 輸入不代表公開個別選票，也不提供個別選票匯出功能。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  " Agora 授權人員可審查檢舉、檢舉人帳戶、相關內容、翻譯、圖片、連結及管理決定。僅當檢舉涉及已發布的陳述或回覆（包括主辦者發布的內容）時，活動引導者才會收到原因及說明，不會收到檢舉人帳戶詳情或 Agora 的審查狀態。請勿透露身分。無法登入時請聯絡 legal@zkorum.com。新檢舉的證據和說明通常在審查結束後保留 180 天，有限的稽核紀錄保留至審查結束後 12 個月或限制到期，以較晚者為準。有紀錄的法律或調查保全要求可延長上述期限。 ",
                ],
              },
            ],
          },
          {
            tag: "h3",
            children: ["他人可以下載哪些與我參與活動有關的資訊？"],
          },
          {
            tag: "p",
            children: [
              "您可以申請一份 Excel 活頁簿（XLSX），或一個內含 Parquet 資料表的 ZIP 壓縮檔，以供分析。兩種格式適用相同的隱私規則。您可以下載哪些內容取決於您的權限。",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["任何有權存取該對話的人："],
                  },
                  "啟用匯出功能時，註冊使用者和透過裝置參與的訪客均可下載可見的陳述及其發布時間，不必曾經參與該對話。若報告中有相關資料，檔案也會包含票數、意見群組結果及問卷統計。公開的問卷結果可能隱藏人數較少的統計項目。公開檔案不會列出參與者的使用者名稱、逐筆投票紀錄、個別問卷回答或各群組的成員名單。",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["具有擁有者權限的主辦者："],
                  },
                  "若觀點映射報告計入您的投票，主辦者可將您的使用者名稱與您的陳述、所屬意見群組及問卷回答（包括選填文字）連結起來。專案問卷回答由各項活動共用，系統記錄問卷已完成後，匯出的個別參與者資料就會包含這些回答。活動問卷即使尚未完成，回答也可能出現在匯出檔案中。公開統計明細不會顯示您填寫的文字。",
                  "主辦者可查看您勾選的選項、略過的題目、清除回答後仍保留的完成紀錄，以及人數較少的統計數字。選答題留白後繼續作答，系統會記錄您略過該題。返回上一頁或關閉問卷不會變更目前這一題的回答。主辦者可要求取得計入報告的逐筆投票紀錄，包括陳述、您的選擇（同意、不同意或不確定）及記錄時間（如有）。",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "同一份匯出檔案中的參與者編號可將您的不同紀錄連在一起。即使是公開匯出的檔案，他人也可能根據陳述及其時間戳記找到您在 Agora 上的使用者名稱。我們不會匯出登入或身分驗證資料，但您寫的內容可能揭露您的身分。",
            ],
          },
          {
            tag: "p",
            children: [
              "若匯出作業在您撤回回答或刪除帳戶後才讀取資料，檔案就不會包含這些回答。清除選答題的回答後，可能會留下略過該題的紀錄。若匯出作業已讀取您的回答，即使檔案稍後才產生，仍可能包含這些回答。先前的統計數據和既有檔案可能會保留（第 4.4 節）。任何持有有效下載連結的人都能使用該連結。收件者可保留或分享副本，我們無法收回這些副本（第 3.6 節）。在任何新的資訊揭露前，我們會說明將向誰提供哪些資訊，並在法律要求時取得您的同意。",
            ],
          },
          {
            tag: "h3",
            children: ["規劃中的 AT Protocol 遷移"],
          },
          {
            tag: "p",
            children: [
              " 若遷移至 AT Protocol，公開內容、個別投票及識別碼可能分享予 Agora 控制範圍外的獨立服務，包括位於歐洲經濟區（EEA）以外的服務。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 受限制對話的安排尚未確定。存取控制並非端對端加密，無法防止經授權閱覽者複製資料。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 遷移前，我們會說明變更及可用選擇、更新本通知，並取得必要同意。這不授權公開既有的受限制參與資料。 ",
            ],
          },
          {
            tag: "h3",
            id: "providers",
            children: ["第三方服務"],
          },
          {
            tag: "p",
            children: [
              " 供應商會處理提供服務所需的資訊，包括網路位址。其通知說明各自的處理方式： ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Rarimo"],
                    href: "https://rarimo.com/privacy-notice.html",
                    external: true,
                  },
                  " （全球）用於零知識身分證明。可能為安全及服務營運目的處理 IP 位址。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Twilio"],
                    href: "https://www.twilio.com/en-us/legal/privacy",
                    external: true,
                  },
                  " 會收到完整電話號碼，用於 SMS 驗證及防止濫用。Agora 儲存受保護的雜湊值及部分號碼／國家資訊。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Cloudflare"],
                    href: "https://www.cloudflare.com/privacypolicy/",
                    external: true,
                  },
                  " 處理網路／瀏覽器訊號，用於偵測濫用及改善服務。已啟用的代理／安全服務也會處理流量及內容。請參閱 ",
                  {
                    tag: "a",
                    children: ["Turnstile 隱私附錄"],
                    href: "https://www.cloudflare.com/turnstile-privacy-policy/",
                    external: true,
                  },
                  ". ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Amazon Web Services"],
                    href: "https://aws.amazon.com/privacy/",
                    external: true,
                  },
                  " 通常在愛爾蘭提供託管、儲存、電子郵件及診斷服務。寄送電子郵件需要收件人地址及郵件內容。在美國，Bedrock 上的 Amazon Ergo 根據選定的回覆起草並核對陳述，其中可能包括僅主持人可見的回覆。Mistral Large 也在美國運作，依請求推薦初始陳述。如果主辦方的設定啟用了 AI 意見群組說明功能，該模型也會產生及翻譯群組名稱和摘要。Bedrock 的完整輸入及輸出記錄功能已停用。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Google Cloud Platform"],
                    href: "https://cloud.google.com/terms/cloud-privacy-notice",
                    external: true,
                  },
                  " 在美國處理文字，用於選用翻譯及備援語言偵測。翻譯群組說明時，Agora 優先使用 Mistral Large，必要時改用 Google。即使關閉翻譯，自動偵測仍無法停用。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Plausible Analytics"],
                    href: "https://plausible.io/data-policy",
                    external: true,
                  },
                  " 根據頁面及技術資訊提供不使用 Cookie 的分析，不使用憑證或草稿。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "a",
                    children: ["Sentry"],
                    href: "https://sentry.io/privacy/",
                    external: true,
                  },
                  " 透過我們的 EU 設定接收診斷及經遮蔽、由錯誤觸發的互動重播，包括瀏覽器、頁面、路由、互動及網路資訊。遮蔽不保證匿名。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 我們自行託管的 Reacher 使用您的完整地址檢查電子郵件有效性，並可能聯絡郵件伺服器或驗證供應商。AI／翻譯請求不附帶帳戶及聯絡識別碼，但不會移除文字內的可識別資訊。 ",
            ],
          },
          {
            tag: "h3",
            children: ["Cookie 與分析"],
          },
          {
            tag: "p",
            children: [
              " 我們不使用廣告或跨網站追蹤 Cookie，也不為廣告目的出售資料。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 瀏覽器儲存空間保留金鑰、工作階段資訊、偏好及草稿，直到清除為止。本機儲存本身不會上傳草稿；提交、匯入或請求 AI 處理會傳送相關輸入。伺服器刪除無法清除每一份裝置本機副本。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["1. 本隱私權政策何時適用？"],
          },
          {
            tag: "p",
            children: [
              " 本通知適用於您使用我們的網站或應用程式，或聯絡我們時。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["2. 我們處理哪些個人資料，以及為何處理？"],
          },
          {
            tag: "p",
            children: [
              " 我們從您、您的裝置及主辦者／匯入資料取得資料。下表列出目的及法律依據；第 6 節說明您的權利。 ",
            ],
          },
          {
            tag: "table",
            children: [
              {
                tag: "thead",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "th",
                        children: ["哪些個人資料？"],
                      },
                      {
                        tag: "th",
                        children: ["為何處理？"],
                      },
                      {
                        tag: "th",
                        children: ["法律依據？"],
                      },
                    ],
                  },
                ],
              },
              {
                tag: "tbody",
                children: [
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["裝置識別碼及工作階段"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 公開金鑰識別碼、瀏覽器／裝置資訊及工作階段狀態，用於身分驗證及防止濫用。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正當利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["已停用的活動票券紀錄"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 歷史驗證識別碼、日期及中繼資料；不再用於存取或資格判定。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正當利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["身分驗證資料 — 電話號碼"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 電話號碼驗證、受保護的雜湊值、部分號碼／國家資訊及防濫用紀錄，用於身分驗證。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正當利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: [
                              "身分驗證資料 — 護照零知識證明（Rarimo）",
                            ],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 護照衍生的唯一性識別碼、國籍、性別及年齡門檻證明，用於資格及所有權查核，不包含完整出生日期。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正當利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["帳戶資訊"],
                          },
                          " （使用者名稱、語言、偏好、狀態及權限） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用於管理您的帳戶、偏好、權限及通知。 "],
                      },
                      {
                        tag: "td",
                        children: ["您的同意"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["您所採取的行動"],
                          },
                          " （對話、陳述、同意／不同意／略過投票、問卷選項、最佳／最差及 pairwise 成對比較，以及二次方投票的點數分配） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 內容、選擇及時間戳記，用於參與及結果。 "],
                      },
                      {
                        tag: "td",
                        children: ["您的同意"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["IP 位址"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用於保護服務及防止攻擊。 "],
                      },
                      {
                        tag: "td",
                        children: ["正當利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["假名化技術資料"],
                          },
                          " （識別碼、錯誤、計數、耗時及技術脈絡） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用於可靠性及安全。基礎設施／供應商日誌也可能包含網路、請求或資料庫脈絡。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["正當利益"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["通訊"],
                          },
                          " （聯絡資料、訊息、檢舉及日期） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用於與您通訊及處理請求或檢舉。 "],
                      },
                      {
                        tag: "td",
                        children: [" 與您通訊的正當利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述個人資料。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用於履行法律義務及回應主管機關的合法請求。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["我們的法律義務。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述個人資料。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用於防止詐欺、不受歡迎的訊息及未經授權的活動。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["我們的法律義務。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述個人資料。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: ["在法律程序中為我們自身辯護。"],
                      },
                      {
                        tag: "td",
                        children: [" 就法律請求進行辯護的正當利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["上述個人資料。"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          " 用於合併、收購或分拆，包括與 EU 以外的當事方進行的交易。 ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 我們進行商業交易的正當利益。 "],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["帳戶升級／合併資料"],
                          },
                          " （使用者內容、裝置及偏好） ",
                        ],
                      },
                      {
                        tag: "td",
                        children: [" 用於將訪客活動移轉至已註冊帳戶。 "],
                      },
                      {
                        tag: "td",
                        children: ["您的同意及我們的正當利益。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["電子郵件身分驗證"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "地址、帳戶／裝置連結、驗證碼／狀態及防濫用紀錄，用於身分驗證。",
                        ],
                      },
                      {
                        tag: "td",
                        children: ["帳戶身分驗證及防止濫用的正當利益。"],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["衍生分析與排序資訊"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "意見群組、偏好及結果，使用個別數值輸入：Polis 投票矩陣、BWS／pairwise 選擇及 QV 點數分配。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "對參與及分析的同意；涉及敏感資料時，須在需要時另行符合附加條件。撤回同意後繼續保留，需要獨立的法律依據。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["專案、組織、文件與匯入資料"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "權限、聯絡資料、檔案及內容，用於管理。匯入資料可能包含非使用者的陳述、投票、參與者識別碼及時間戳記。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "履行所請求的服務；營運經授權專案／匯入作業的正當利益，但須尊重受影響者的權利，並符合任何額外要求的法律條件。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["自動語言偵測、選用 AI 輔助及動態翻譯"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "文字、未發布草稿、陳述／摘要及處理中繼資料，用於語言偵測、所請求的翻譯及 AI 建議／描述。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "原始內容的法律依據；選用處理在法律要求時取得特定同意。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["對話電子郵件更新通知（啟用時）"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "地址、偏好、語言、投遞歷史、操作連結及退訂／投訴，用於所選更新通知及投遞管理。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "在法律要求時取得同意；履行所請求的偏好操作；可靠且不受濫用的投遞之正當利益。",
                        ],
                      },
                    ],
                  },
                  {
                    tag: "tr",
                    children: [
                      {
                        tag: "td",
                        children: [
                          {
                            tag: "strong",
                            children: ["刪除及受限制的案件紀錄"],
                          },
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "請求、所有權查核、期限及有限的案件／清理證據，用於刪除及防止已刪除資料被還原。",
                        ],
                      },
                      {
                        tag: "td",
                        children: [
                          "您的請求、法律義務，以及具有正當理由的安全或法律請求利益。",
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "內容及投票模式可能揭露政治意見或其他敏感資訊，需要符合適用的法律條件，包括在要求時取得明示同意。請避免提供不必要的自身或他人個人資料。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["3. 我們與誰分享您的個人資料？"],
          },
          {
            tag: "p",
            children: [" 3.1. 視功能及權限而定，接收者包括： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["您本人，用於帳戶存取及權利請求；"],
              },
              {
                tag: "li",
                children: ["訪客，可取得上述公開資訊及允許的匯出資料；"],
              },
              {
                tag: "li",
                children: [
                  "經授權的主辦者／工作人員，用於管理、受限制回答、匯出及內容管理。主辦者須對其後續使用及蒐集負責；",
                ],
              },
              {
                tag: "li",
                children: [
                  "我們的人員及供應商，並受適當存取限制及資料處理者安排約束；以及",
                ],
              },
              {
                tag: "li",
                children: [" 依法必須揭露資料時的主管機關。 "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 3.2. EEA 以外的處理包括美國的 AI／翻譯，以及全球驗證／安全服務。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.3. 在法律要求時，傳輸以適用的適足性決定、經核准架構，或搭配相關安全措施的標準契約條款為依據。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.4. 請聯絡 legal@zkorum.com，取得接收者／所在地詳情，以及適用的傳輸保障措施資訊，包括契約保障措施。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 3.5. 我們可能保留或分享匿名彙總資料。僅移除帳戶連結不保證匿名：可識別文字、模式及小群體結果仍屬個人資料。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "3.6. 我們會發出必要的刪除／更正／限制指示及接收者通知，但無法遠端刪除獨立下載、發布或搜尋引擎副本。供應商可為自身合法目的保留紀錄。回覆主辦者會分享您的電子郵件地址及訊息。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "retention",
            children: ["4. 我們保留您的個人資料多久？"],
          },
          {
            tag: "p",
            children: [
              " 4.1. 我們會在第 2 節目的所需期間保留帳戶資料。撤回同意會終止以同意為依據的處理，除非有獨立的法律依據。第 6.7 節說明帳戶刪除。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.2. 帳戶刪除請求一經接受，您便立即失去帳戶存取權，您的參與資料也不再納入新的即時計算。個人陳述會從目前檢視中隱藏。留存的檢查點與快照可能包含獲准保留的陳述文字及其翻譯，但不會包含您的使用者名稱或個人檔案連結。數值輸入與已儲存結果保持不變。開放中的結果會非同步更新。我們會在刪除請求獲接受之日起 15 天內，從正式運作中的系統永久刪除您的帳戶及帳戶中的私人資料。刪除作業可能立即開始，且無法撤銷。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "我們會無限期保留已儲存結果的數值輸入，用於投票分析及重新計算，並在永久清理時移除帳戶連結。",
            ],
          },
          {
            tag: "p",
            children: [
              "資料符合清理條件後，清理作業不得無故延誤。清理延遲不會延長法定期限。",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.3. 保留的輸入是已儲存結果所使用的資料，而非每張選票或每次計算。一般刪除不會重新計算已儲存數值；另行更正或重新分析可能改變數值。歷史 AI 描述不會自動改寫；可識別摘錄仍受刪除權利約束。適用的刪除會移除或遮蔽受影響輸出／翻譯，不產生替代內容。重新開啟時，會排除已刪除或永久解除連結的參與資料。刪除對話／專案會移除其專屬結果及輸入。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "活動關閉期間，結果一律依關閉時保留的資料計算。審核可更新同一檢查點連結下的結束時結果；討論重新開放後，該連結對應的結果即固定。為重新計算各意見群組、最佳與最差選項比較以及成對比較中的問卷彙總資料，我們可能保留經驗證的問卷作答選擇，並關聯僅在該檢查點內使用的參與者編號。這些紀錄不含自由文字，也不會公開個人選擇。 這適用於專案問卷和活動問卷。對於平方投票，我們只保留已設定的排名所用的選項，並關聯僅用於這次關閉計算的選票編號。撤回問卷回答後，往後的即時計算不再使用該回答，但不會刪除為這次關閉計算保留的選項。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 4.4. 檔案會在其專案或其他有效共用用途仍需要時保留。既有匯出可能包含之後刪除的內容；下載期限最遲於產生後 30 天屆滿，不予延長。一般刪除不會改寫既有匯出；新匯出採用目前刪除狀態。過期檔案會迅速清理。特定刪除請求依第 6 節處理。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "4.5. 驗證碼及操作權杖會到期並清理。必要的防濫用及憑證停用紀錄會為其保護目的保留。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.6. 電子郵件偏好、退訂及投遞紀錄會保留，以遵守選擇及解決失敗。帳戶刪除會使您的連結失效，並移除不必要的收件人細節。原始投遞事件資料會在處理或解決失敗後清除。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.7. 我們的 CloudWatch 應用程式／資料庫日誌採滾動式 180 天保留；供應商保留期間各異。帳戶刪除不會清除每一筆日誌。受限制的支援、內容管理、安全或法律證據可為其特定目的保留更久，但不作為整個帳戶的封存。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.8. 已刪除資料可在受限制備份中，於從運作中系統移除後最多保留 30 天，不供一般使用。複製／還原不會重新起算該期間；還原資料開放存取前，會重新套用刪除指示。",
            ],
          },
          {
            tag: "p",
            children: [
              "4.9. 訪客的歷史紀錄僅保留在目前的分頁中，登入時不會將這些造訪紀錄加入帳戶。登入後，我們會儲存您開啟的專案和活動的識別碼及各自的最後造訪時間，方便您在不同裝置上查看歷史紀錄。每筆紀錄在您最後一次造訪該專案或活動的 30 天後到期。我們根據您已有的貢獻和問卷回答顯示您參與過哪些專案和活動。到期時僅刪除造訪紀錄，不會刪除您的貢獻或回答。 為了保護未列出活動的隱私，我們可能會使用您最近的造訪和參與紀錄，以免向從未造訪過這些活動的人分享活動連結。",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["5. 我們如何維護您的個人資料安全？"],
          },
          {
            tag: "p",
            children: [
              " 我們採用合乎比例的存取控制、加密、受限制備份、資料最小化及安全監控。身分驗證使用驗證碼及密碼學金鑰，而非儲存的帳戶密碼。任何服務都無法保證絕對安全。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            id: "rights",
            children: ["6. 您對個人資料享有的權利"],
          },
          {
            tag: "p",
            children: [
              " 6.1. 請使用帳戶控制項或聯絡 legal@zkorum.com，包括涉及匯入的非使用者資料。我們以合乎比例的方式驗證身分或所有權，不一定需要身分證件。 ",
            ],
          },
          {
            tag: "p",
            children: [" 6.2. 視處理活動及法律依據而定，您享有以下權利： "],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: ["存取您資料的權利"],
              },
              {
                tag: "li",
                children: ["更正您資料的權利"],
              },
              {
                tag: "li",
                children: ["反對處理您個人資料的權利"],
              },
              {
                tag: "li",
                children: ["限制資料處理的權利"],
              },
              {
                tag: "li",
                children: ["要求刪除您資料的權利"],
              },
              {
                tag: "li",
                children: ["撤回先前所給予同意的權利"],
              },
              {
                tag: "li",
                children: ["資料可攜權"],
              },
              {
                tag: "li",
                children: [" 向有權的資料保護主管機關提出申訴的權利。 "],
              },
            ],
          },
          {
            tag: "p",
            children: [
              " 6.3. 我們會說明法律允許或要求對這些權利施加的任何限制。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.4. 權利請求免費。我們會在無不當延遲的情況下回應，通常於一個月內。因複雜程度或請求數量，可能需要再延長最多兩個月；我們會在首月內說明延長原因。對顯然無理由或過度的請求，任何合法拒絕或合理收費均須提出理由。回應期間不構成延遲必要刪除的理由。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.5. 在您的權限範圍內，控制項可讓您管理內容／偏好，並依開放／關閉規則撤回或更改支援的參與資料。刪除帳戶與刪除內容是兩種獨立操作。若要同時從保留的檢查點移除文字，請在刪除帳戶前管理內容。明確刪除內容會遮蔽文字、各版本、翻譯及署名。適用的刪除請求不要求您手動刪除每項貢獻。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "在支援此功能的討論中，關閉結算完成後可單獨撤回觀點映射中的某一票或對某次比較的回答。二次方投票只能撤回整張選票。今後的即時計算將不再計入已撤回的內容，但保留的資料和歷史個人化顯示不會被清除。在開放或重新開放的活動中，撤回活動問卷回答後，您的投票將不再計入該活動的結果。撤回專案問卷回答後，這項規則適用於該專案中所有開放或重新開放的活動。其他問卷不受影響。 ",
            ],
          },
          {
            tag: "p",
            children: [
              "關閉結算完成後，撤回投票或回答不會改變已公布的數字。重新開放前不能再次投票。活動重新開放時，已撤回的內容不再計入。永久解除連結後，帳戶控制項無法取回、更改或撤回已解除連結的數值紀錄，新帳戶也無法取回這些紀錄。",
            ],
          },
          {
            tag: "p",
            children: [
              "刪除專案前，請先刪除已發布的活動。刪除專案也會刪除其中的草稿和文件。這兩項操作都無法復原。只有當組織不再擁有任何專案時，才能刪除該組織。",
            ],
          },
          {
            tag: "h3",
            children: ["6.6. 安全紀錄："],
          },
          {
            tag: "p",
            children: [
              " 有限的防濫用、封鎖憑證、退訂及刪除／安全／法律證據可為其特定目的保留，但不是完整身分驗證證明、驗證秘密資料或已刪除帳戶的一般副本。 ",
            ],
          },
          {
            tag: "h3",
            children: ["6.7. 如何刪除您的帳戶："],
          },
          {
            tag: "p",
            children: [
              " 請透過帳戶控制項請求刪除。若您是某個組織最後一位仍在任的管理員，請先移交管理權或另行刪除該組織，再刪除您的帳戶。若我們拒絕您的刪除請求，您的帳戶仍可使用。第 4 節說明隱藏、刪除或保留的資料。 ",
            ],
          },
          {
            tag: "ul",
            children: [
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["請求獲接受時："],
                  },
                  " 帳戶刪除無法撤銷。工作階段會遭撤銷，組織成員資格會終止，並停止後續與帳戶相關的電子郵件寄送及非公開處理作業。已送出的操作仍可能完成。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["若您重新註冊："],
                  },
                  " 您可在完成一般驗證程序後，立即使用原有且符合資格的憑證重新註冊。您取得的是新帳戶，不會恢復原有的成員資格或參與紀錄。 ",
                ],
              },
              {
                tag: "li",
                children: [
                  {
                    tag: "strong",
                    children: ["永久清理時："],
                  },
                  " 我們會刪除帳戶的私人資料，並移除不再需要的帳戶關聯。已儲存的結果仍可能顯示允許保留的陳述原文及既有譯文，但不會顯示您的使用者名稱或個人檔案連結。如果您刪除了陳述本身，其原文和譯文在已儲存的結果中也會保持隱藏。 ",
                ],
              },
            ],
          },
          {
            tag: "p",
            children: [
              "組織、專案、活動及其公開署名與標誌，以及他人的貢獻，均不會因帳戶刪除而移除。專案擁有的初始陳述會保留，但不再公開您的署名。刪除這些資源需要另行授權。",
            ],
          },
          {
            tag: "p",
            children: [
              " 提出法定刪除請求無須等待預定的清理作業。帳戶刪除不表示放棄您的法定資料保護權利。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 6.8. 您可向以下地址提出申訴： ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              "，或直接向有權的資料保護主管機關提出申訴，包括法國 CNIL（",
              {
                tag: "a",
                children: ["www.cnil.fr"],
                href: "http://www.cnil.fr/",
                external: true,
              },
              "）。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["7. 加州居民的重要資訊"],
          },
          {
            tag: "p",
            children: [
              " 7.1. 依《加州消費者隱私法》（CCPA），過去 12 個月蒐集、使用及分享的資料類別，即為上文所述，並用於所述目的。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.2. 我們未曾為取得金錢或其他有價對價而出售個人資料。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 7.3. 您可依第 6 節請求存取、刪除及了解我們的處理實務。我們會驗證請求，並可能要求證明代理人已獲授權代表您行事。 ",
            ],
          },
          {
            tag: "p",
            children: [" 7.4. 除法律允許外，行使權利不會影響價格或服務品質。 "],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["8. 本隱私權政策的變更"],
          },
          {
            tag: "p",
            children: [
              " 8.1. 我們可隨時主動變更本隱私權政策。如本隱私權政策的重大變更可能影響您的個人資料處理，我們會透過平常與您溝通的方式告知，例如電子郵件或平台訊息。 ",
            ],
          },
          {
            tag: "p",
            children: [
              " 8.2. 請您在我們的網站（https://agoracitizen.network/）閱讀本隱私權政策的最新版本。隱私權政策會註明最近一次變更日期。 ",
            ],
          },
        ],
      },
      {
        tag: "section",
        children: [
          {
            tag: "h2",
            children: ["9. 您有任何疑問嗎？"],
          },
          {
            tag: "p",
            children: [
              " 請聯絡我們的隱私事務負責人： ",
              {
                tag: "a",
                children: ["legal@zkorum.com"],
                href: "mailto:legal@zkorum.com",
              },
              ". ",
            ],
          },
        ],
      },
    ],
  },
} satisfies Record<Locale, PrivacyPolicyContent>;
