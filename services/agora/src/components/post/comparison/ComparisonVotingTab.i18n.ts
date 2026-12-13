import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ComparisonVotingTabTranslations {
  title: string;
  stepSelectBest: string;
  stepSelectWorst: string;
  mostImportant: string;
  leastImportant: string;
  votesCountMessage: string;
  complete: string;
  completeMessage: string;
  viewMyRanking: string;
  redoRanking: string;
  redoConfirmTitle: string;
  redoConfirmMessage: string;
  noStatements: string;
  needMoreStatements: string;
  savingError: string;
  ballotChanged: string;
  savedSessionRefreshFailed: string;
  loadingError: string;
  cancelSelection: string;
  submitVote: string;
  itemsChanged: string;
  retryButton: string;
  learnMoreTitle: string;
  learnMoreHow: string;
  learnMoreWhy: string;
  learnMoreScoringLink: string;
  scoringDetailTitle: string;
  scoringDetailPipeline: string;
  scoringDetailReference: string;
}

export const comparisonVotingTabTranslations: Record<
  SupportedDisplayLanguageCodes,
  ComparisonVotingTabTranslations
> = {
  en: {
    ballotChanged:
      "Your ballot changed. Review the latest answers before voting again.",
    title: "Prioritize Statements",
    stepSelectBest: "Select the MOST important",
    stepSelectWorst: "Now select the LEAST important",
    mostImportant: "Most important",
    leastImportant: "Least important",
    votesCountMessage: "Every vote contributes to the analysis",
    complete: "Ranking complete!",
    completeMessage:
      "Your ranking has been saved. View it in the analysis tab.",
    viewMyRanking: "View My Ranking",
    redoRanking: "Redo ranking",
    redoConfirmTitle: "Redo ranking?",
    redoConfirmMessage:
      "This will reset all your comparisons. You'll start from the beginning.",
    noStatements: "No statements to rank yet.",
    needMoreStatements: "At least 2 statements are needed for ranking.",
    savingError: "Failed to save your ranking. Please try again.",
    savedSessionRefreshFailed:
      "Your choice was saved, but your session could not be refreshed. Please reload before continuing.",
    loadingError: "Failed to load your ranking data.",
    cancelSelection: "Cancel selection",
    submitVote: "Submit vote",
    itemsChanged: "Statements changed. Please make your selection again.",
    retryButton: "Try again",
    learnMoreTitle: "How this works",
    learnMoreHow:
      "You compare statements in groups of 4, choosing the most and least important. The system picks groups based on what needs more data and skips redundant comparisons automatically.",
    learnMoreWhy:
      "This method (Best-Worst Scaling) produces more reliable rankings than rating scales because it forces trade-offs between options. Your votes count immediately.",
    learnMoreScoringLink: "How your votes become a ranking \u2192",
    scoringDetailTitle: "From votes to ranking",
    scoringDetailPipeline:
      "Your best-worst choices are converted into preference scores using a mathematical model. These scores are combined with other participants' votes by Solidago, an open-source aggregation algorithm that weighs contributions by user trust level.",
    scoringDetailReference: "Learn more:",
  },
  de: {
    ballotChanged:
      "Deine Abstimmung hat sich geändert. Prüfe die aktuellen Antworten, bevor du erneut abstimmst.",
    savedSessionRefreshFailed:
      "Ihre Auswahl wurde gespeichert, aber Ihre Sitzung konnte nicht aktualisiert werden. Laden Sie die Seite neu, bevor Sie fortfahren.",
    title: "Aussagen priorisieren",
    stepSelectBest: "Wählen Sie die WICHTIGSTE",
    stepSelectWorst: "Nun wählen Sie die UNWICHTIGSTE",
    mostImportant: "Am wichtigsten",
    leastImportant: "Am unwichtigsten",
    votesCountMessage: "Jede Stimme trägt zur Analyse bei",
    complete: "Rangfolge abgeschlossen!",
    completeMessage:
      "Ihre Rangfolge wurde gespeichert. Sehen Sie sie im Reiter Analyse.",
    viewMyRanking: "Meine Rangfolge ansehen",
    redoRanking: "Rangfolge neu festlegen",
    redoConfirmTitle: "Rangfolge neu festlegen?",
    redoConfirmMessage:
      "Dies setzt alle Ihre Vergleiche zurück. Sie beginnen von Neuem.",
    noStatements: "Noch keine Aussagen zum Rangordnen.",
    needMoreStatements:
      "Für die Rangfolge sind mindestens 2 Aussagen erforderlich.",
    savingError:
      "Ihre Rangfolge konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
    loadingError: "Ihre Rangfolge konnte nicht geladen werden.",
    cancelSelection: "Auswahl abbrechen",
    submitVote: "Stimme abgeben",
    itemsChanged: "Aussagen geändert. Bitte treffen Sie Ihre Auswahl erneut.",
    retryButton: "Erneut versuchen",
    learnMoreTitle: "Wie dies funktioniert",
    learnMoreHow:
      "Sie vergleichen Aussagen in Gruppen von 4 und wählen die wichtigsten und unwichtigsten aus. Das System wählt Gruppen basierend auf dem aus, was mehr Daten benötigt, und überspringt redundante Vergleiche automatisch.",
    learnMoreWhy:
      "Diese Methode (Best-Worst Scaling) liefert zuverlässigere Ranglisten als Bewertungsskalen, da sie Zwänge zwischen den Optionen erzeugt. Ihre Stimmen werden sofort berücksichtigt.",
    learnMoreScoringLink: "Wie Ihre Stimmen zu einer Rangliste werden →",
    scoringDetailTitle: "Von Stimmen zur Rangliste",
    scoringDetailPipeline:
      "Ihre beste-schlechteste Auswahl wird mithilfe eines mathematischen Modells in Präferenzwerte umgewandelt. Diese Werte werden von Solidago, einem Open-Source-Aggregationsalgorithmus, mit den Stimmen anderer Teilnehmender kombiniert, welcher Beiträge basierend auf dem Vertrauensniveau des Nutzers gewichtet.",
    scoringDetailReference: "Erfahren Sie mehr:",
  },
  hi: {
    ballotChanged:
      "आपके वोट बदल गए हैं। दोबारा वोट देने से पहले नए जवाब देखें।",
    savedSessionRefreshFailed:
      "आपका चयन सहेज लिया गया है, लेकिन सत्र रीफ़्रेश नहीं हो सका। जारी रखने से पहले पेज फिर से लोड करें।",
    title: "कथनों को प्राथमिकता दें",
    stepSelectBest: "सबसे महत्वपूर्ण चुनें",
    stepSelectWorst: "अब सबसे कम महत्वपूर्ण चुनें",
    mostImportant: "सबसे महत्वपूर्ण",
    leastImportant: "सबसे कम महत्वपूर्ण",
    votesCountMessage: "हर मत विश्लेषण में योगदान देता है",
    complete: "रैंकिंग पूरी हुई!",
    completeMessage: "आपकी रैंकिंग सहेज ली गई है। इसे विश्लेषण टैब में देखें।",
    viewMyRanking: "मेरी रैंकिंग देखें",
    redoRanking: "रैंकिंग फिर से तय करें",
    redoConfirmTitle: "रैंकिंग फिर से तय करें?",
    redoConfirmMessage:
      "इससे आपकी सभी तुलनाएँ रीसेट हो जाएंगी। आप शुरुआत से शुरू करेंगे।",
    noStatements: "अभी कोई कथन नहीं है जिसे रैंक किया जाए।",
    needMoreStatements: "रैंकिंग के लिए कम से कम 2 कथनों की आवश्यकता है।",
    savingError: "आपकी रैंकिंग सहेजी नहीं जा सकी। कृपया फिर कोशिश करें।",
    loadingError: "आपकी रैंकिंग लोड नहीं हो सकी।",
    cancelSelection: "चयन रद्द करें",
    submitVote: "मत दें",
    itemsChanged: "कथनों में बदलाव हुआ है। कृपया अपना चयन फिर से करें।",
    retryButton: "फिर से प्रयास करें",
    learnMoreTitle: "यह कैसे काम करता है",
    learnMoreHow:
      "आप 4 के समूहों में कथनों की तुलना करते हैं, सबसे और सबसे कम महत्वपूर्ण चुनते हैं। सिस्टम उन समूहों का चयन करता है जिन्हें अधिक डेटा की आवश्यकता है और स्वचालित रूप से अनावश्यक तुलनाओं को छोड़ देता है।",
    learnMoreWhy:
      "यह तरीका (Best-Worst Scaling) रेटिंग स्केल की तुलना में अधिक विश्वसनीय रैंकिंग देता है क्योंकि यह विकल्पों के बीच समझौता करने पर ज़ोर देता है। आपके मत तुरंत गिने जाते हैं।",
    learnMoreScoringLink: "आपके मत रैंकिंग कैसे बनते हैं →",
    scoringDetailTitle: "मतों से रैंकिंग तक",
    scoringDetailPipeline:
      "आपके सर्वश्रेष्ठ-सबसे खराब विकल्प एक गणितीय मॉडल का उपयोग करके प्राथमिकता स्कोर में परिवर्तित किए जाते हैं। इन स्कोर को Solidago द्वारा अन्य प्रतिभागियों के मतों के साथ जोड़ा जाता है, जो एक ओपन-सोर्स एग्रीगेशन एल्गोरिथम है जो उपयोगकर्ता विश्वास स्तर के अनुसार योगदान को तौलता है।",
    scoringDetailReference: "और जानें:",
  },
  ar: {
    ballotChanged: "تغيّرت أصواتك. راجع أحدث الإجابات قبل التصويت مجددًا.",
    title: "رتّب العبارات حسب الأولوية",
    stepSelectBest: "اختر الأكثر أهمية",
    stepSelectWorst: "الآن اختر الأقل أهمية",
    mostImportant: "الأكثر أهمية",
    leastImportant: "الأقل أهمية",
    votesCountMessage: "كل تصويت يساهم في التحليل",
    complete: "اكتمل الترتيب!",
    completeMessage: "تم حفظ ترتيبك. اعرضه في تبويب التحليل.",
    viewMyRanking: "عرض ترتيبي",
    redoRanking: "إعادة الترتيب",
    redoConfirmTitle: "إعادة الترتيب؟",
    redoConfirmMessage:
      "سيؤدي هذا إلى إعادة تعيين جميع مقارناتك. ستبدأ من البداية.",
    noStatements: "لا توجد عبارات للترتيب بعد.",
    needMoreStatements: "يلزم 2 عبارات على الأقل للترتيب.",
    savingError: "فشل حفظ ترتيبك. يرجى المحاولة مرة أخرى.",
    savedSessionRefreshFailed:
      "تم حفظ اختيارك، لكن تعذّر تحديث جلستك. يرجى إعادة تحميل الصفحة قبل المتابعة.",
    loadingError: "فشل تحميل بيانات ترتيبك.",
    cancelSelection: "إلغاء الاختيار",
    submitVote: "إرسال التصويت",
    itemsChanged: "تغيّرت المقترحات. يرجى الاختيار مرة أخرى.",
    retryButton: "حاول مرة أخرى",
    learnMoreTitle: "كيف يعمل هذا",
    learnMoreHow:
      "تقارن العبارات في مجموعات من 4، وتختار الأكثر والأقل أهمية. يختار النظام المجموعات بناءً على ما يحتاج مزيداً من البيانات ويتخطى المقارنات المكررة تلقائياً.",
    learnMoreWhy:
      "هذه الطريقة (Best-Worst Scaling) تنتج ترتيبات أكثر موثوقية من مقاييس التقييم لأنها تفرض المفاضلة بين الخيارات. أصواتك تُحتسب فوراً.",
    learnMoreScoringLink: "كيف تتحول أصواتك إلى ترتيب \u2190",
    scoringDetailTitle: "من الأصوات إلى الترتيب",
    scoringDetailPipeline:
      "تُحوَّل اختياراتك للأفضل والأسوأ إلى درجات تفضيل باستخدام نموذج رياضي. تُدمج هذه الدرجات مع أصوات المشاركين الآخرين بواسطة Solidago، خوارزمية تجميع مفتوحة المصدر تُرجّح المساهمات حسب مستوى ثقة المستخدم.",
    scoringDetailReference: "اعرف المزيد:",
  },
  es: {
    ballotChanged:
      "Tus votos han cambiado. Revisa las últimas respuestas antes de volver a votar.",
    title: "Priorizar declaraciones",
    stepSelectBest: "Seleccione la MÁS importante",
    stepSelectWorst: "Ahora seleccione la MENOS importante",
    mostImportant: "Más importante",
    leastImportant: "Menos importante",
    votesCountMessage: "Cada voto contribuye al análisis",
    complete: "¡Clasificación completada!",
    completeMessage:
      "Su clasificación ha sido guardada. Consúltela en la pestaña de análisis.",
    viewMyRanking: "Ver mi clasificación",
    redoRanking: "Rehacer clasificación",
    redoConfirmTitle: "¿Rehacer clasificación?",
    redoConfirmMessage:
      "Esto restablecerá todas sus comparaciones. Empezará desde el principio.",
    noStatements: "Aún no hay declaraciones para clasificar.",
    needMoreStatements:
      "Se necesitan al menos 2 declaraciones para la clasificación.",
    savingError: "Error al guardar su clasificación. Inténtelo de nuevo.",
    savedSessionRefreshFailed:
      "Tu elección se guardó, pero no se pudo actualizar tu sesión. Recarga la página antes de continuar.",
    loadingError: "Error al cargar sus datos de clasificación.",
    cancelSelection: "Cancelar selección",
    submitVote: "Enviar voto",
    itemsChanged: "Las propuestas han cambiado. Selecciona de nuevo.",
    retryButton: "Intentar de nuevo",
    learnMoreTitle: "Cómo funciona",
    learnMoreHow:
      "Compara declaraciones en grupos de 4, eligiendo la más y menos importante. El sistema elige los grupos según lo que necesita más datos y omite comparaciones redundantes automáticamente.",
    learnMoreWhy:
      "Este método (Best-Worst Scaling) produce clasificaciones más fiables que las escalas de valoración porque fuerza elecciones entre opciones. Sus votos cuentan inmediatamente.",
    learnMoreScoringLink:
      "Cómo sus votos se convierten en una clasificación \u2192",
    scoringDetailTitle: "De votos a clasificación",
    scoringDetailPipeline:
      "Sus elecciones de mejor y peor se convierten en puntuaciones de preferencia mediante un modelo matemático. Estas puntuaciones se combinan con los votos de otros participantes mediante Solidago, un algoritmo de agregación de código abierto que pondera las contribuciones según el nivel de confianza del usuario.",
    scoringDetailReference: "Más información:",
  },
  fa: {
    ballotChanged:
      "رأی‌های شما تغییر کرده‌اند. پیش از رأی دادن دوباره، آخرین پاسخ‌ها را بررسی کنید.",
    title: "اولویت‌بندی گزاره‌ها",
    stepSelectBest: "مهم‌ترین را انتخاب کنید",
    stepSelectWorst: "حالا کم‌اهمیت‌ترین را انتخاب کنید",
    mostImportant: "مهم‌ترین",
    leastImportant: "کم‌اهمیت‌ترین",
    votesCountMessage: "هر رأی به تحلیل کمک می‌کند",
    complete: "رتبه‌بندی کامل شد!",
    completeMessage: "رتبه‌بندی شما ذخیره شد. آن را در تب تحلیل مشاهده کنید.",
    viewMyRanking: "مشاهده رتبه‌بندی من",
    redoRanking: "انجام مجدد رتبه‌بندی",
    redoConfirmTitle: "رتبه‌بندی مجدد؟",
    redoConfirmMessage:
      "این کار همه مقایسه‌های شما را بازنشانی می‌کند. از ابتدا شروع خواهید کرد.",
    noStatements: "هنوز گزاره‌ای برای رتبه‌بندی وجود ندارد.",
    needMoreStatements: "حداقل ۲ گزاره برای رتبه‌بندی لازم است.",
    savingError: "ذخیره رتبه‌بندی ناموفق بود. لطفاً دوباره تلاش کنید.",
    savedSessionRefreshFailed:
      "انتخاب شما ذخیره شد، اما نشست به‌روز نشد. پیش از ادامه صفحه را بازخوانی کنید.",
    loadingError: "بارگذاری داده‌های رتبه‌بندی ناموفق بود.",
    cancelSelection: "لغو انتخاب",
    submitVote: "ثبت رأی",
    itemsChanged: "گزاره‌ها تغییر کردند. لطفاً دوباره انتخاب کنید.",
    retryButton: "دوباره تلاش کنید",
    learnMoreTitle: "نحوه عملکرد",
    learnMoreHow:
      "شما گزاره‌ها را در گروه‌های ۴ تایی مقایسه می‌کنید و مهم‌ترین و کم‌اهمیت‌ترین را انتخاب می‌کنید. سیستم بر اساس نیاز به داده بیشتر گروه‌ها را انتخاب می‌کند و مقایسه‌های تکراری را خودکار حذف می‌کند.",
    learnMoreWhy:
      "این روش (Best-Worst Scaling) رتبه‌بندی‌های قابل اطمینان‌تری نسبت به مقیاس‌های امتیازدهی ایجاد می‌کند زیرا انتخاب بین گزینه‌ها را اجباری می‌کند. آرای شما فوراً محاسبه می‌شوند.",
    learnMoreScoringLink: "چگونه آرای شما به رتبه‌بندی تبدیل می‌شوند \u2190",
    scoringDetailTitle: "از آرا تا رتبه‌بندی",
    scoringDetailPipeline:
      "انتخاب‌های بهترین و بدترین شما با استفاده از یک مدل ریاضی به امتیازات ترجیحی تبدیل می‌شوند. این امتیازات با آرای سایر شرکت‌کنندگان توسط Solidago، یک الگوریتم تجمیع متن‌باز که مشارکت‌ها را بر اساس سطح اعتماد کاربر وزن‌دهی می‌کند، ترکیب می‌شوند.",
    scoringDetailReference: "اطلاعات بیشتر:",
  },
  he: {
    ballotChanged:
      "ההצבעה שלך השתנתה. כדאי לבדוק את התשובות העדכניות לפני הצבעה נוספת.",
    title: "תעדוף הצהרות",
    stepSelectBest: "בחרו את החשובה ביותר",
    stepSelectWorst: "כעת בחרו את הפחות חשובה",
    mostImportant: "חשובה ביותר",
    leastImportant: "פחות חשובה",
    votesCountMessage: "כל הצבעה תורמת לניתוח",
    complete: "הדירוג הושלם!",
    completeMessage: "הדירוג שלכם נשמר. צפו בו בלשונית הניתוח.",
    viewMyRanking: "הצגת הדירוג שלי",
    redoRanking: "דירוג מחדש",
    redoConfirmTitle: "לדרג מחדש?",
    redoConfirmMessage: "פעולה זו תאפס את כל ההשוואות. תתחילו מההתחלה.",
    noStatements: "אין עדיין הצהרות לדירוג.",
    needMoreStatements: "נדרשות לפחות 2 הצהרות לדירוג.",
    savingError: "שמירת הדירוג נכשלה. אנא נסו שוב.",
    savedSessionRefreshFailed:
      "הבחירה נשמרה, אך לא ניתן היה לרענן את ההפעלה. יש לטעון מחדש את הדף לפני שממשיכים.",
    loadingError: "טעינת נתוני הדירוג נכשלה.",
    cancelSelection: "ביטול בחירה",
    submitVote: "שליחת הצבעה",
    itemsChanged: "ההצעות השתנו. אנא בחרו שוב.",
    retryButton: "נסו שוב",
    learnMoreTitle: "איך זה עובד",
    learnMoreHow:
      "אתם משווים הצהרות בקבוצות של 4, ובוחרים את החשובה ביותר ואת הפחות חשובה. המערכת בוחרת קבוצות לפי מה שצריך יותר נתונים ומדלגת על השוואות מיותרות באופן אוטומטי.",
    learnMoreWhy:
      "שיטה זו (Best-Worst Scaling) מייצרת דירוגים אמינים יותר מסולמות הערכה כי היא מכריחה בחירה בין אפשרויות. ההצבעות שלכם נספרות מיידית.",
    learnMoreScoringLink: "איך ההצבעות שלכם הופכות לדירוג \u2190",
    scoringDetailTitle: "מהצבעות לדירוג",
    scoringDetailPipeline:
      "הבחירות שלכם של הטוב והרע ביותר מומרות לציוני העדפה באמצעות מודל מתמטי. ציונים אלה משולבים עם הצבעות משתתפים אחרים על ידי Solidago, אלגוריתם צבירה בקוד פתוח שמשקלל תרומות לפי רמת האמון של המשתמש.",
    scoringDetailReference: "מידע נוסף:",
  },
  fr: {
    ballotChanged:
      "Vos votes ont changé. Vérifiez vos dernières réponses avant de voter à nouveau.",
    title: "Hiérarchiser les propositions",
    stepSelectBest: "Sélectionnez la PLUS importante",
    stepSelectWorst: "Maintenant, sélectionnez la MOINS importante",
    mostImportant: "La plus importante",
    leastImportant: "La moins importante",
    votesCountMessage: "Chaque vote contribue à l’analyse",
    complete: "Classement terminé !",
    completeMessage:
      "Votre classement a été enregistré. Consultez-le dans l'onglet analyse.",
    viewMyRanking: "Voir mon classement",
    redoRanking: "Refaire le classement",
    redoConfirmTitle: "Refaire le classement ?",
    redoConfirmMessage:
      "Cela réinitialisera toutes vos comparaisons. Vous recommencerez depuis le début.",
    noStatements: "Pas encore de propositions à classer.",
    needMoreStatements:
      "Au moins 2 propositions sont nécessaires pour le classement.",
    savingError:
      "Échec de la sauvegarde de votre classement. Veuillez réessayer.",
    savedSessionRefreshFailed:
      "Votre choix a été enregistré, mais votre session n’a pas pu être actualisée. Rechargez la page avant de continuer.",
    loadingError: "Échec du chargement de vos données de classement.",
    cancelSelection: "Annuler la sélection",
    submitVote: "Envoyer mon vote",
    itemsChanged: "Les propositions ont changé. Veuillez refaire votre choix.",
    retryButton: "Réessayer",
    learnMoreTitle: "Comment ça marche",
    learnMoreHow:
      "Vous comparez des propositions par groupes de 4, en choisissant la plus et la moins importante. Le système choisit les groupes selon les besoins en données et évite automatiquement les comparaisons redondantes.",
    learnMoreWhy:
      "Cette méthode (Best-Worst Scaling) produit des classements plus fiables que les échelles de notation car elle force le choix entre les options. Vos votes comptent immédiatement.",
    learnMoreScoringLink: "Comment vos votes deviennent un classement \u2192",
    scoringDetailTitle: "Des votes au classement",
    scoringDetailPipeline:
      "Vos choix du meilleur et du pire sont convertis en scores de préférence via un modèle mathématique. Ces scores sont combinés avec les votes des autres participants par Solidago, un algorithme d'agrégation open source qui pondère les contributions selon le niveau de confiance de l'utilisateur.",
    scoringDetailReference: "En savoir plus :",
  },
  "zh-Hans": {
    ballotChanged: "你的投票已更改。请先查看最新答案，再次投票。",
    title: "优先排列意见",
    stepSelectBest: "选择最重要的",
    stepSelectWorst: "现在选择最不重要的",
    mostImportant: "最重要",
    leastImportant: "最不重要",
    votesCountMessage: "每次投票都会为分析提供信息",
    complete: "排名完成！",
    completeMessage: "您的排名已保存。在分析标签中查看。",
    viewMyRanking: "查看我的排名",
    redoRanking: "重新排名",
    redoConfirmTitle: "重新排名？",
    redoConfirmMessage: "这将重置所有比较。您将从头开始。",
    noStatements: "暂无可排名的意见。",
    needMoreStatements: "至少需要2条意见才能排名。",
    savingError: "保存排名失败，请重试。",
    savedSessionRefreshFailed:
      "您的选择已保存，但无法刷新会话。请重新加载页面后再继续。",
    loadingError: "加载排名数据失败。",
    cancelSelection: "取消选择",
    submitVote: "提交投票",
    itemsChanged: "观点已更改，请重新选择。",
    retryButton: "重试",
    learnMoreTitle: "工作原理",
    learnMoreHow:
      "您在4个一组的意见中比较，选出最重要和最不重要的。系统根据数据需求选择分组，并自动跳过重复比较。",
    learnMoreWhy:
      "这种方法（Best-Worst Scaling）比评分量表产生更可靠的排名，因为它迫使您在选项之间做出取舍。您的投票立即生效。",
    learnMoreScoringLink: "您的投票如何变成排名 \u2192",
    scoringDetailTitle: "从投票到排名",
    scoringDetailPipeline:
      "您的最佳和最差选择通过数学模型转换为偏好分数。这些分数通过 Solidago（一种按用户信任级别加权贡献的开源聚合算法）与其他参与者的投票合并。",
    scoringDetailReference: "了解更多：",
  },
  "zh-Hant": {
    ballotChanged: "你的投票已變更。請先查看最新答案，再次投票。",
    title: "優先排列意見",
    stepSelectBest: "選擇最重要的",
    stepSelectWorst: "現在選擇最不重要的",
    mostImportant: "最重要",
    leastImportant: "最不重要",
    votesCountMessage: "每次投票都會為分析提供資訊",
    complete: "排名完成！",
    completeMessage: "您的排名已儲存。在分析標籤中查看。",
    viewMyRanking: "查看我的排名",
    redoRanking: "重新排名",
    redoConfirmTitle: "重新排名？",
    redoConfirmMessage: "這將重置所有比較。您將從頭開始。",
    noStatements: "暫無可排名的意見。",
    needMoreStatements: "至少需要2條意見才能排名。",
    savingError: "儲存排名失敗，請重試。",
    savedSessionRefreshFailed:
      "您的選擇已儲存，但無法重新整理工作階段。請重新載入頁面後再繼續。",
    loadingError: "載入排名資料失敗。",
    cancelSelection: "取消選擇",
    submitVote: "提交投票",
    itemsChanged: "觀點已更改，請重新選擇。",
    retryButton: "重試",
    learnMoreTitle: "運作方式",
    learnMoreHow:
      "您在4個一組的意見中比較，選出最重要和最不重要的。系統根據資料需求選擇分組，並自動跳過重複比較。",
    learnMoreWhy:
      "這種方法（Best-Worst Scaling）比評分量表產生更可靠的排名，因為它迫使您在選項之間做出取捨。您的投票立即生效。",
    learnMoreScoringLink: "您的投票如何變成排名 \u2192",
    scoringDetailTitle: "從投票到排名",
    scoringDetailPipeline:
      "您的最佳和最差選擇透過數學模型轉換為偏好分數。這些分數透過 Solidago（一種按使用者信任級別加權貢獻的開源聚合演算法）與其他參與者的投票合併。",
    scoringDetailReference: "了解更多：",
  },
  ja: {
    ballotChanged:
      "投票内容が変更されました。再度投票する前に最新の回答を確認してください。",
    title: "意見の優先順位付け",
    stepSelectBest: "最も重要なものを選択",
    stepSelectWorst: "次に最も重要でないものを選択",
    mostImportant: "最も重要",
    leastImportant: "最も重要でない",
    votesCountMessage: "すべての投票が分析に反映されます",
    complete: "ランキング完了！",
    completeMessage: "ランキングが保存されました。分析タブで確認できます。",
    viewMyRanking: "マイランキングを見る",
    redoRanking: "ランキングをやり直す",
    redoConfirmTitle: "ランキングをやり直しますか？",
    redoConfirmMessage:
      "すべての比較がリセットされます。最初からやり直します。",
    noStatements: "まだランク付けする意見がありません。",
    needMoreStatements: "ランク付けには少なくとも2つの意見が必要です。",
    savingError: "ランキングの保存に失敗しました。もう一度お試しください。",
    savedSessionRefreshFailed:
      "選択は保存されましたが、セッションを更新できませんでした。続行する前にページを再読み込みしてください。",
    loadingError: "ランキングデータの読み込みに失敗しました。",
    cancelSelection: "選択を取り消す",
    submitVote: "投票する",
    itemsChanged: "提案が変更されました。もう一度選択してください。",
    retryButton: "再試行",
    learnMoreTitle: "仕組み",
    learnMoreHow:
      "4つのグループで意見を比較し、最も重要なものと最も重要でないものを選びます。システムはデータが必要なものに基づいてグループを選び、冗長な比較を自動的にスキップします。",
    learnMoreWhy:
      "この方法（Best-Worst Scaling）は選択肢間のトレードオフを強制するため、評価スケールより信頼性の高いランキングを生成します。あなたの投票は即座に反映されます。",
    learnMoreScoringLink: "あなたの投票がランキングになるまで \u2192",
    scoringDetailTitle: "投票からランキングへ",
    scoringDetailPipeline:
      "あなたのベスト・ワーストの選択は数学モデルにより選好スコアに変換されます。これらのスコアはSolidago（ユーザーの信頼レベルに基づいて貢献を重み付けするオープンソースの集約アルゴリズム）によって他の参加者の投票と統合されます。",
    scoringDetailReference: "詳しくはこちら：",
  },
  ky: {
    ballotChanged:
      "Добуштарыңыз өзгөрдү. Кайра добуш берүүдөн мурун акыркы жоопторуңузду текшериңиз.",
    title: "Билдирүүлөрдү артыкчылыктуу кылуу",
    stepSelectBest: "ЭҢ маанилүүнү тандаңыз",
    stepSelectWorst: "Эми ЭҢ аз маанилүүнү тандаңыз",
    mostImportant: "Эң маанилүү",
    leastImportant: "Эң аз маанилүү",
    votesCountMessage: "Ар бир добуш талдоого салым кошот",
    complete: "Рейтинг аякталды!",
    completeMessage: "Рейтингиңиз сакталды. Аны анализ өтмөгүнөн көрүңүз.",
    viewMyRanking: "Менин рейтингимди көрүү",
    redoRanking: "Рейтингди кайра жасоо",
    redoConfirmTitle: "Рейтингди кайра жасоо?",
    redoConfirmMessage:
      "Бул бардык салыштырууларыңызды кайра баштайт. Башынан баштайсыз.",
    noStatements: "Рейтинг үчүн билдирүүлөр жок.",
    needMoreStatements: "Рейтинг үчүн кеминде 2 билдирүү керек.",
    savingError: "Рейтингди сактоо ишке ашкан жок. Кайра аракет кылыңыз.",
    savedSessionRefreshFailed:
      "Тандооңуз сакталды, бирок сессия жаңырган жок. Улантуудан мурун баракты кайра жүктөңүз.",
    loadingError: "Рейтинг маалыматын жүктөө ишке ашкан жок.",
    cancelSelection: "Тандоону жокко чыгаруу",
    submitVote: "Добуш берүү",
    itemsChanged: "Сунуштар өзгөрдү. Кайра тандаңыз.",
    retryButton: "Кайра аракет кылуу",
    learnMoreTitle: "Бул кантип иштейт",
    learnMoreHow:
      "Сиз билдирүүлөрдү 4түк топтордо салыштырасыз, эң маанилүүсүн жана эң аз маанилүүсүн тандайсыз. Система көбүрөөк маалымат керек болгондорго жараша топторду тандайт жана кайталанган салыштырууларды автоматтык түрдө өткөрүп жиберет.",
    learnMoreWhy:
      "Бул ыкма (Best-Worst Scaling) баалоо шкалаларына караганда ишенимдүү рейтингдерди берет, анткени ал варианттардын ортосунда тандоого мажбурлайт. Сиздин добуштарыңыз дароо эсепке алынат.",
    learnMoreScoringLink: "Добуштарыңыз кантип рейтингге айланат \u2192",
    scoringDetailTitle: "Добуштардан рейтингге",
    scoringDetailPipeline:
      "Сиздин эң жакшы жана эң жаман тандоолоруңуз математикалык модель аркылуу артыкчылык упайларына айландырылат. Бул упайлар башка катышуучулардын добуштары менен Solidago (колдонуучунун ишеним деңгээлине жараша салымдарды салмактаган ачык булак топтоо алгоритми) аркылуу бириктирилет.",
    scoringDetailReference: "Көбүрөөк билүү:",
  },
  ru: {
    ballotChanged:
      "Ваши голоса изменились. Проверьте последние ответы перед повторным голосованием.",
    title: "Расставьте приоритеты",
    stepSelectBest: "Выберите НАИБОЛЕЕ важное",
    stepSelectWorst: "Теперь выберите НАИМЕНЕЕ важное",
    mostImportant: "Наиболее важное",
    leastImportant: "Наименее важное",
    votesCountMessage: "Каждый голос учитывается в анализе",
    complete: "Ранжирование завершено!",
    completeMessage:
      "Ваш рейтинг сохранён. Просмотрите его во вкладке анализа.",
    viewMyRanking: "Посмотреть мой рейтинг",
    redoRanking: "Повторить ранжирование",
    redoConfirmTitle: "Повторить ранжирование?",
    redoConfirmMessage: "Это сбросит все ваши сравнения. Вы начнёте сначала.",
    noStatements: "Пока нет утверждений для ранжирования.",
    needMoreStatements: "Для ранжирования необходимо минимум 2 утверждения.",
    savingError: "Не удалось сохранить ваш рейтинг. Попробуйте ещё раз.",
    savedSessionRefreshFailed:
      "Ваш выбор сохранён, но обновить сеанс не удалось. Перезагрузите страницу, прежде чем продолжить.",
    loadingError: "Не удалось загрузить данные рейтинга.",
    cancelSelection: "Отменить выбор",
    submitVote: "Проголосовать",
    itemsChanged: "Предложения изменились. Сделайте выбор ещё раз.",
    retryButton: "Попробовать ещё раз",
    learnMoreTitle: "Как это работает",
    learnMoreHow:
      "Вы сравниваете утверждения в группах по 4, выбирая самое и наименее важное. Система выбирает группы на основе потребности в данных и автоматически пропускает избыточные сравнения.",
    learnMoreWhy:
      "Этот метод (Best-Worst Scaling) даёт более надёжные рейтинги, чем шкалы оценки, потому что заставляет делать выбор между вариантами. Ваши голоса учитываются сразу.",
    learnMoreScoringLink: "Как ваши голоса становятся рейтингом \u2192",
    scoringDetailTitle: "От голосов к рейтингу",
    scoringDetailPipeline:
      "Ваши выборы лучшего и худшего преобразуются в баллы предпочтений с помощью математической модели. Эти баллы объединяются с голосами других участников алгоритмом Solidago — открытым алгоритмом агрегации, взвешивающим вклад по уровню доверия пользователя.",
    scoringDetailReference: "Подробнее:",
  },
};
