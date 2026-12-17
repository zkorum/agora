import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface VisibilityOptionsDialogTranslations {
  publicTitle: string;
  publicDescription: string;
  privateTitle: string;
  privateDescription: string;
}

export const visibilityOptionsDialogTranslations: Record<
  SupportedDisplayLanguageCodes,
  VisibilityOptionsDialogTranslations
> = {
  en: {
    publicTitle: "Public",
    publicDescription:
      "This conversation can appear in the Agora feed only if its project is listed. This also applies to “No project”.",
    privateTitle: "Private",
    privateDescription:
      "Anyone with the link can open this conversation. It stays out of the feed, but a listed project can show its title and description.",
  },
  de: {
    publicTitle: "Öffentlich",
    publicDescription:
      "Diese Diskussion kann nur im Agora-Feed erscheinen, wenn ihr Projekt öffentlich gelistet ist. Das gilt auch für „Kein Projekt“.",
    privateTitle: "Privat",
    privateDescription:
      "Alle mit dem Link können die Diskussion öffnen. Sie erscheint nicht im Feed, aber ein öffentlich gelistetes Projekt kann Titel und Beschreibung anzeigen.",
  },
  hi: {
    publicTitle: "सार्वजनिक",
    publicDescription:
      "यह चर्चा Agora फ़ीड में तभी दिख सकती है जब इसकी परियोजना सार्वजनिक सूची में हो। यह नियम “कोई परियोजना नहीं” पर भी लागू होता है।",
    privateTitle: "निजी",
    privateDescription:
      "लिंक वाला कोई भी व्यक्ति चर्चा खोल सकता है। यह फ़ीड में नहीं दिखेगी, लेकिन सार्वजनिक सूची में शामिल परियोजना में इसका शीर्षक और विवरण दिख सकते हैं।",
  },
  ar: {
    publicTitle: "عام",
    publicDescription:
      "لا يمكن أن تظهر المحادثة في موجز أغورا إلا إذا كان مشروعها مدرجًا في الدليل العام. ينطبق ذلك أيضًا عند اختيار «بدون مشروع».",
    privateTitle: "خاص",
    privateDescription:
      "يمكن لأي شخص لديه الرابط فتح المحادثة. لن تظهر في الموجز، لكن قد يظهر عنوانها ووصفها في مشروع مدرج في الدليل العام.",
  },
  es: {
    publicTitle: "Público",
    publicDescription:
      "Esta conversación solo puede aparecer en el feed de Ágora si su proyecto figura en el directorio público. Esto también se aplica a «Sin proyecto».",
    privateTitle: "Privado",
    privateDescription:
      "Cualquiera que tenga el enlace puede abrir la conversación. No aparecerá en el feed, pero los proyectos del directorio público pueden mostrar su título y descripción.",
  },
  fa: {
    publicTitle: "عمومی",
    publicDescription:
      "این گفتگو فقط در صورتی می‌تواند در فید Agora نمایش داده شود که پروژه‌اش در فهرست عمومی باشد. این شرط برای «بدون پروژه» هم برقرار است.",
    privateTitle: "خصوصی",
    privateDescription:
      "هر کسی که پیوند را داشته باشد می‌تواند گفتگو را باز کند. گفتگو در فید نمایش داده نمی‌شود، اما عنوان و توضیحات آن ممکن است در پروژه‌ای در فهرست عمومی دیده شود.",
  },
  fr: {
    publicTitle: "Public",
    publicDescription:
      "Cette conversation ne peut apparaître dans le fil d’Agora que si son projet est référencé dans Explorer. Cela vaut aussi pour « Aucun projet ».",
    privateTitle: "Privé",
    privateDescription:
      "Toute personne ayant le lien peut ouvrir la conversation. Elle reste hors du fil, mais son titre et sa description peuvent apparaître dans un projet référencé.",
  },
  "zh-Hans": {
    publicTitle: "公开",
    publicDescription:
      "只有所属项目已公开列出，此对话才可能出现在 Agora 动态中。选择“无项目”时也一样。",
    privateTitle: "私密",
    privateDescription:
      "任何有链接的人都可以打开此对话。对话不会出现在动态中，但已公开列出的项目可以显示其标题和简介。",
  },
  "zh-Hant": {
    publicTitle: "公開",
    publicDescription:
      "只有所屬專案已公開列出，此對話才可能出現在 Agora 動態中。選擇「無專案」時也一樣。",
    privateTitle: "私密",
    privateDescription:
      "任何有連結的人都可以開啟此對話。對話不會出現在動態中，但已公開列出的專案可以顯示其標題和簡介。",
  },
  he: {
    publicTitle: "ציבורי",
    publicDescription:
      "השיחה יכולה להופיע בפיד של Agora רק אם הפרויקט שלה מופיע ברשימה הציבורית. הכלל חל גם בבחירה ב״ללא פרויקט״.",
    privateTitle: "פרטי",
    privateDescription:
      "כל מי שיש לו קישור יכול לפתוח את השיחה. היא לא תופיע בפיד, אבל הכותרת והתיאור שלה עשויים להופיע בפרויקט שברשימה הציבורית.",
  },
  ja: {
    publicTitle: "公開",
    publicDescription:
      "この会話が Agora のフィードに表示されるのは、所属プロジェクトが公開一覧に掲載されている場合だけです。「プロジェクトなし」でも同じです。",
    privateTitle: "プライベート",
    privateDescription:
      "リンクを知っている人は誰でも会話を開けます。フィードには表示されませんが、公開一覧に掲載されたプロジェクトではタイトルと説明が表示されることがあります。",
  },
  ky: {
    publicTitle: "Ачык",
    publicDescription:
      "Бул талкуу долбоору жалпыга ачык тизмеде болсо гана Agora лентасында көрүнүшү мүмкүн. Бул «Долбоор жок» тандалганда да колдонулат.",
    privateTitle: "Жеке",
    privateDescription:
      "Шилтемеси бар ар бир адам талкууну ача алат. Ал лентада көрүнбөйт, бирок жалпыга ачык тизмедеги долбоордо анын аталышы жана сүрөттөмөсү көрүнүшү мүмкүн.",
  },
  ru: {
    publicTitle: "Публичное",
    publicDescription:
      "Обсуждение может появиться в ленте Agora, только если его проект включён в общедоступный каталог. Это касается и варианта «Без проекта».",
    privateTitle: "Приватное",
    privateDescription:
      "Открыть обсуждение может любой, у кого есть ссылка. В ленте его не будет, но в проекте из общедоступного каталога могут быть видны название и описание.",
  },
};
