import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface SurveyWriteInTranslations {
  preview: string;
  allow: string;
  clearWarning: string;
  label: string;
  privacy: string;
  invalid: string;
}

export const surveyWriteInTranslations: Record<
  SupportedDisplayLanguageCodes,
  SurveyWriteInTranslations
> = {
  en: {
    preview: "Participant preview",
    allow: "Allow optional text",
    clearWarning:
      "Saving with this setting off permanently clears the text participants added to this option. Their selections stay saved.",
    label: "Optional text for “{option}”",
    privacy:
      "Activity owners can see this text with your username in private exports. For project questions, this applies across the project.",
    invalid: "This text contains an unsupported character. Try retyping it.",
  },
  de: {
    preview: "Vorschau für Teilnehmende",
    allow: "Optionale Texteingabe zulassen",
    clearWarning:
      "Wenn Sie mit deaktivierter Einstellung speichern, werden die Texte, die Teilnehmende zu dieser Option eingegeben haben, dauerhaft gelöscht. Die Auswahl bleibt gespeichert.",
    label: "Optionaler Text für „{option}“",
    privacy:
      "Die Eigentümer der Aktivität können diesen Text in privaten Exporten zusammen mit Ihrem Benutzernamen sehen. Bei Projektfragen gilt dies für das gesamte Projekt.",
    invalid:
      "Dieser Text enthält ein nicht unterstütztes Zeichen. Geben Sie den Text erneut ein.",
  },
  hi: {
    preview: "प्रतिभागी का पूर्वावलोकन",
    allow: "वैकल्पिक टेक्स्ट जोड़ने की अनुमति दें",
    clearWarning:
      "अगर आप इस सेटिंग को बंद रखकर बदलाव सहेजते हैं, तो प्रतिभागियों ने इस विकल्प में जो टेक्स्ट जोड़ा था, वह हमेशा के लिए मिट जाएगा। उनके चुने हुए विकल्प सहेजे रहेंगे।",
    label: "“{option}” के लिए वैकल्पिक टेक्स्ट",
    privacy:
      "गतिविधि के मालिक निजी निर्यात फ़ाइलों में यह टेक्स्ट आपके उपयोगकर्ता नाम के साथ देख सकते हैं। परियोजना के प्रश्नों के लिए यह बात पूरी परियोजना पर लागू होती है।",
    invalid:
      "इस पाठ में ऐसा वर्ण है जिसका उपयोग नहीं किया जा सकता। पाठ दोबारा टाइप करें।",
  },
  ar: {
    preview: "معاينة المشارك",
    allow: "السماح بإضافة نص اختياري",
    clearWarning:
      "عند الحفظ وهذا الإعداد معطّل، تُحذف نهائيًا النصوص التي أضافها المشاركون إلى هذا الخيار. وتبقى اختياراتهم محفوظة.",
    label: "نص اختياري للخيار «{option}»",
    privacy:
      "يمكن لمالكي النشاط رؤية هذا النص مع اسم المستخدم الخاص بك في ملفات التصدير الخاصة. وبالنسبة إلى أسئلة المشروع، ينطبق ذلك على جميع أنشطة المشروع.",
    invalid: "يحتوي النص على محرف غير مدعوم. حاول كتابة النص من جديد.",
  },
  es: {
    preview: "Vista previa del participante",
    allow: "Permitir texto opcional",
    clearWarning:
      "Si guardas con este ajuste desactivado, se eliminarán de forma permanente los textos que los participantes añadieron a esta opción. Sus selecciones se conservarán.",
    label: "Texto opcional para «{option}»",
    privacy:
      "Los propietarios de la actividad pueden ver este texto junto a tu nombre de usuario en las exportaciones privadas. En las preguntas del proyecto, esto se aplica a todo el proyecto.",
    invalid:
      "El texto contiene un carácter no admitido. Prueba a escribirlo de nuevo.",
  },
  fa: {
    preview: "پیش‌نمایش شرکت‌کننده",
    allow: "اجازهٔ افزودن متن اختیاری",
    clearWarning:
      "اگر در حالی که این تنظیم غیرفعال است تغییرات را ذخیره کنید، متن‌هایی که شرکت‌کنندگان به این گزینه افزوده‌اند برای همیشه پاک می‌شوند. انتخاب‌هایشان محفوظ می‌ماند.",
    label: "متن اختیاری برای «{option}»",
    privacy:
      "مالکان فعالیت می‌توانند این متن را همراه با نام کاربری شما در فایل‌های خروجی خصوصی ببینند. برای پرسش‌های پروژه، این موضوع شامل همهٔ فعالیت‌های پروژه می‌شود.",
    invalid:
      "این متن نویسه‌ای دارد که پشتیبانی نمی‌شود. متن را دوباره تایپ کنید.",
  },
  fr: {
    preview: "Aperçu participant",
    allow: "Autoriser un texte facultatif",
    clearWarning:
      "Si vous enregistrez en laissant ce réglage désactivé, les textes ajoutés par les participants à cette option seront définitivement supprimés. Leurs choix seront conservés.",
    label: "Texte facultatif pour « {option} »",
    privacy:
      "Les propriétaires de l’activité peuvent voir ce texte avec votre nom d’utilisateur dans les exports privés. Pour les questions du projet, cela vaut pour tout le projet.",
    invalid:
      "Ce texte contient un caractère non pris en charge. Essayez de le saisir à nouveau.",
  },
  he: {
    preview: "תצוגה מקדימה למשתתף",
    allow: "לאפשר הוספת טקסט לפי בחירה",
    clearWarning:
      "שמירה כשההגדרה הזו כבויה תמחק לצמיתות את הטקסטים שהמשתתפים הוסיפו לאפשרות הזו. הבחירות שלהם יישמרו.",
    label: "טקסט עבור ״{option}״ (לא חובה)",
    privacy:
      "בעלי הפעילות יכולים לראות את הטקסט הזה לצד שם המשתמש שלך בקובצי ייצוא פרטיים. בשאלות ברמת הפרויקט, הדבר חל על כל פעילויות הפרויקט.",
    invalid: "הטקסט מכיל תו שאינו נתמך. כדאי להקליד את הטקסט מחדש.",
  },
  ja: {
    preview: "参加者プレビュー",
    allow: "任意のテキスト入力を許可",
    clearWarning:
      "この設定をオフにしたまま保存すると、参加者がこの選択肢に入力したテキストは完全に削除されます。選択内容はそのまま残ります。",
    label: "「{option}」の補足（任意）",
    privacy:
      "アクティビティのオーナーは、非公開のエクスポートデータでこのテキストとユーザー名を一緒に確認できます。プロジェクトの質問の場合、プロジェクト内のすべてのアクティビティが対象です。",
    invalid:
      "使用できない文字が含まれています。テキストを入力し直してください。",
  },
  ky: {
    preview: "Катышуучунун көрүнүшү",
    allow: "Каалоосу боюнча текст кошууга уруксат берүү",
    clearWarning:
      "Бул жөндөө өчүк бойдон өзгөртүүлөрдү сактасаңыз, катышуучулар бул вариантка кошкон тексттер биротоло өчүрүлөт. Алардын тандоолору сакталып калат.",
    label: "«{option}» вариантына кошумча текст (милдеттүү эмес)",
    privacy:
      "Иш-чаранын ээлери бул текстти жеке экспорт файлдарынан колдонуучу атыңыз менен бирге көрө алышат. Долбоордун суроолору үчүн бул долбоордогу бардык иш-чараларга тиешелүү.",
    invalid:
      "Текстте колдоого алынбаган белги бар. Текстти кайра терип көрүңүз.",
  },
  ru: {
    preview: "Предпросмотр для участника",
    allow: "Разрешить добавлять текст по желанию",
    clearWarning:
      "Если сохранить изменения с выключенной настройкой, текст, который участники добавили к этому варианту, будет удалён безвозвратно. Выбор участников сохранится.",
    label: "Пояснение к варианту «{option}» (необязательно)",
    privacy:
      "Владельцы активности могут увидеть этот текст вместе с вашим именем пользователя в закрытых файлах экспорта. Для вопросов проекта это касается всех активностей проекта.",
    invalid:
      "В тексте есть неподдерживаемый символ. Попробуйте набрать текст заново.",
  },
  "zh-Hans": {
    preview: "参与者预览",
    allow: "允许补充说明（选填）",
    clearWarning:
      "如果在关闭此设置的情况下保存，参与者为此选项填写的补充说明将被永久删除。他们的选择会保留。",
    label: "“{option}”的补充说明（选填）",
    privacy:
      "活动所有者可以在私密导出文件中同时看到这段文字和你的用户名。对于项目问卷中的问题，这适用于项目中的所有活动。",
    invalid: "文本中含有不支持的字符。请尝试重新输入。",
  },
  "zh-Hant": {
    preview: "參與者預覽",
    allow: "允許補充說明（選填）",
    clearWarning:
      "如果在關閉此設定的情況下儲存，參與者為此選項填寫的補充說明將永久刪除。他們的選擇會保留。",
    label: "「{option}」的補充說明（選填）",
    privacy:
      "活動擁有者可以在不公開的匯出檔案中同時看到這段文字和你的使用者名稱。若是專案問卷中的問題，這適用於專案內的所有活動。",
    invalid: "文字中含有不支援的字元。請嘗試重新輸入。",
  },
};
