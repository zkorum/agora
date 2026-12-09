import type { GatheringParticipantResponse } from "#lib/api/gathering-analysis.js";
import type { LinkedConversationSource } from "$logic/agora/linked-conversation.js";

import type { ConversationSetup } from "../conversation-setup.js";

const idea = "5b07caad-6cdb-4516-bdeb-2d8e3bee96d8";
const description = "6de25aa6-1c03-457a-a37d-423ccec671aa";
const location = "bc66e00a-9f55-4dbe-a519-398ce927cff6";

export const sampleGatheringSetup = {
  conversationType: "gathering",
  title: "What would make our neighbourhood greener?",
  description:
    "Share practical ideas for greener streets and more welcoming public spaces.",
  allowNewResponses: true,
  responseVisibility: "everyone",
  responseFormat: [
    { fieldId: idea, label: "Idea", required: true, characterLimit: 240 },
    {
      fieldId: description,
      label: "Description",
      required: true,
      characterLimit: 2000,
    },
    {
      fieldId: location,
      label: "Location",
      required: false,
      characterLimit: 240,
    },
  ],
  seedGatheringResponses: [
    [
      { fieldId: idea, value: "Lend garden tools through the library." },
      {
        fieldId: description,
        value:
          "Let residents borrow tools just as they borrow books. Start with a few spades and watering cans.",
      },
    ],
  ],
} satisfies ConversationSetup;

export const sampleGatheringResponses = [
  {
    responseSlugId: "garden",
    authorUsername: "golden_sage",
    savedAt: "2026-10-22T14:00:00Z",
    isSeed: false,
    answers: [
      {
        fieldId: idea,
        value: "Create community garden spaces in local parks.",
      },
      {
        fieldId: description,
        value:
          "Turn the unused patch beside the park entrance into a shared vegetable garden. The gardening club could lend tools and run a first planting day for neighbours.\n\nStart with two raised beds beside the tap. Leave a firm path between them so someone using a wheelchair can reach either bed, and put the watering cans on a low shelf rather than on the ground.\n\nI can water on weekday mornings before work. A rota on the shed door would let people take a turn without signing up online. After the first harvest, invite everyone who helped to share a meal and decide what to plant next.",
      },
      { fieldId: location, value: "Riverside Park" },
    ],
  },
  {
    responseSlugId: "compost",
    authorUsername: "blue_basil",
    savedAt: "2026-10-22T12:00:00Z",
    isSeed: false,
    answers: [
      { fieldId: idea, value: "Launch a neighbourhood composting initiative." },
      {
        fieldId: description,
        value:
          "Put a shared compost bin near the Saturday market so people living in flats can drop off food scraps. A sign on the lid could explain what goes in.",
      },
      { fieldId: location, value: "Market Square" },
    ],
  },
  {
    responseSlugId: "shadetrees",
    authorUsername: "silver_maple",
    savedAt: "2026-10-21T09:30:00Z",
    isSeed: false,
    answers: [
      {
        fieldId: idea,
        value: "Plant shade trees along everyday walking routes.",
      },
      {
        fieldId: description,
        value:
          "The walk from the library to the bus stop has no shade in the afternoon. Let’s ask people who use it where trees would help most and leave room for wheelchairs and pushchairs.",
      },
      { fieldId: location, value: "Library Road" },
    ],
  },
] as const satisfies readonly GatheringParticipantResponse[];

// Paired with the exact demo answers: edited/custom responses use the local
// extractive fallback rather than inheriting a proposal they no longer support.
const statementExamples = [
  {
    answers: sampleGatheringResponses[0].answers,
    en: "The unused plot at the Riverside Park entrance should become a shared vegetable garden.",
    fr: "Le terrain inutilisé à l’entrée du parc Riverside devrait devenir un potager partagé.",
    es: "El terreno sin usar a la entrada del parque Riverside debería convertirse en un huerto comunitario.",
  },
  {
    answers: sampleGatheringResponses[1].answers,
    en: "Market Square should have a food-scrap drop-off for residents who cannot compost at home.",
    fr: "La place du marché devrait accueillir un point de collecte des déchets alimentaires pour les personnes qui ne peuvent pas composter chez elles.",
    es: "La plaza del mercado debería tener un punto de recogida de restos de comida para quienes no pueden compostar en casa.",
  },
  {
    answers: sampleGatheringResponses[2].answers,
    en: "Shade trees along the walk from the library to the bus stop should leave enough room for wheelchairs and pushchairs.",
    fr: "Des arbres devraient ombrager le trajet entre la bibliothèque et l’arrêt de bus tout en laissant passer les fauteuils roulants et les poussettes.",
    es: "Los árboles que den sombra entre la biblioteca y la parada de autobús deberían dejar espacio para sillas de ruedas y cochecitos.",
  },
  {
    answers: sampleGatheringSetup.seedGatheringResponses[0],
    en: "Residents should be able to borrow gardening tools from the library just as they borrow books.",
    fr: "Les habitants devraient pouvoir emprunter des outils de jardinage à la bibliothèque comme ils y empruntent des livres.",
    es: "Los vecinos deberían poder tomar prestadas herramientas de jardinería de la biblioteca igual que toman libros.",
  },
];

export const sampleMappingStatement: NonNullable<
  LinkedConversationSource["sampleMappingStatement"]
> = ({ response, language }) => {
  const answers = response.answers?.filter(({ value }) => value.trim() !== "");
  if (!answers) return undefined;
  const example = statementExamples.find(
    (example) =>
      answers.length === example.answers.length &&
      example.answers.every(
        ({ fieldId, value }, index) =>
          answers[index].fieldId === fieldId && answers[index].value === value,
      ),
  );
  return example?.[language === "fr" || language === "es" ? language : "en"];
};
