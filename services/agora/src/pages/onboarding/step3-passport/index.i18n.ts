import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface PassportOnboardingTranslations {
  pageTitle: string;
  description: string;
  download: string;
  claimAnonymousId: string;
  comeBackAndVerify: string;
  scanQrCode: string;
  failedToGenerateLink: string;
  loadingVerificationLink: string;
  openLinkOnMobile: string;
  copy: string;
  waitingForVerification: string;
  verify: string;
  preferPhoneVerification: string;
  preferEmailLogin: string;
  verificationSuccessful: string;
  accountMerged: string;
  verificationFailed: string;
  passportAlreadyLinked: string;
  unexpectedError: string;
  credentialAlreadyLinked: string;
  copiedToClipboard: string;
  couldNotCopy: string;
}

export const passportOnboardingTranslations: Record<
  SupportedDisplayLanguageCodes,
  PassportOnboardingTranslations
> = {
  en: {
    pageTitle: "Own Your Privacy",
    description:
      "The Rarimo verification service receives a device ID. Agora checks whether you meet the minimum age and stores a unique identifier, nationality and sex. Agora doesn’t receive your passport image, number or name.",
    download: "Download",
    claimAnonymousId: "Set up your ID in Rarimo",
    comeBackAndVerify: "Come back here and click Verify",
    scanQrCode: "Scan the QR code with Rarimo to verify your identity",
    failedToGenerateLink: "Failed to generate verification link",
    loadingVerificationLink: "Loading verification link",
    openLinkOnMobile: "Or open the below link on your mobile browser:",
    copy: "Copy",
    waitingForVerification: "Waiting for verification...",
    verify: "Verify",
    preferPhoneVerification: "I'd rather verify with my phone number",
    preferEmailLogin: "I prefer to use my email address",
    verificationSuccessful: "Verification successful 🎉",
    accountMerged: "Success! Your accounts have been merged 🎉",
    verificationFailed: "Verification attempt failed. Please retry.",
    passportAlreadyLinked:
      "This passport is already linked to another Rarimo account. Please try a different one.",
    unexpectedError: "Oops! Unexpected error—try refreshing the page",
    credentialAlreadyLinked:
      "This passport is already linked to another account",
    copiedToClipboard: "Copied link to clipboard",
    couldNotCopy: "Could not copy to clipboard",
  },
  de: {
    pageTitle: "Behalten Sie Ihre Privatsphäre",
    description:
      "Der Rarimo-Prüfdienst erhält eine Gerätekennung. Agora prüft das Mindestalter und speichert eine eindeutige Kennung, Ihre Staatsangehörigkeit und Ihr Geschlecht. Agora erhält weder ein Bild Ihres Passes noch Ihre Passnummer oder Ihren Namen.",
    download: "Herunterladen",
    claimAnonymousId: "Richten Sie Ihre digitale Identität in Rarimo ein",
    comeBackAndVerify:
      "Kommen Sie hier zurück und klicken Sie auf Verifizieren",
    scanQrCode:
      "Scannen Sie den QR-Code mit Rarimo, um Ihre Identität zu verifizieren",
    failedToGenerateLink: "Fehler beim Generieren des Verifizierungslinks",
    loadingVerificationLink: "Verifizierungslink wird geladen",
    openLinkOnMobile:
      "Oder öffnen Sie den untenstehenden Link in Ihrem mobilen Browser:",
    copy: "Kopieren",
    waitingForVerification: "Wartet auf Verifizierung...",
    verify: "Verifizieren",
    preferPhoneVerification:
      "Ich würde lieber mit meiner Telefonnummer verifizieren",
    preferEmailLogin: "Ich bevorzuge die Nutzung meiner E-Mail-Adresse",
    verificationSuccessful: "Verifizierung erfolgreich 🎉",
    accountMerged: "Erfolg! Ihre Konten wurden zusammengeführt 🎉",
    verificationFailed:
      "Verifizierungsversuch fehlgeschlagen. Bitte versuchen Sie es erneut.",
    passportAlreadyLinked:
      "Dieser Reisepass ist bereits mit einem anderen Rarimo-Konto verknüpft. Bitte versuchen Sie es mit einem anderen.",
    unexpectedError:
      "Ups! Unerwarteter Fehler – versuchen Sie, die Seite neu zu laden",
    credentialAlreadyLinked:
      "Dieser Reisepass ist bereits mit einem anderen Konto verknüpft",
    copiedToClipboard: "Link in die Zwischenablage kopiert",
    couldNotCopy: "Konnte nicht in die Zwischenablage kopieren",
  },
  hi: {
    pageTitle: "अपनी गोपनीयता का स्वामित्व रखें",
    description:
      "Rarimo की सत्यापन सेवा को डिवाइस की आईडी मिलती है। Agora न्यूनतम आयु की शर्त जाँचता है और एक विशिष्ट पहचानकर्ता, आपकी नागरिकता और लिंग सहेजता है। Agora को आपके पासपोर्ट की तस्वीर, नंबर या आपका नाम नहीं मिलता।",
    download: "डाउनलोड करें",
    claimAnonymousId: "Rarimo में अपनी डिजिटल आईडी बनाएँ",
    comeBackAndVerify: "यहां वापस आएं और सत्यापित करें",
    scanQrCode: "अपनी पहचान सत्यापित करने के लिए Rarimo से QR कोड स्कैन करें",
    failedToGenerateLink: "सत्यापन लिंक बनाने में विफल",
    loadingVerificationLink: "सत्यापन लिंक लोड हो रहा है",
    openLinkOnMobile: "या नीचे दिए गए लिंक को अपने मोबाइल ब्राउज़र पर खोलें:",
    copy: "कॉपी करें",
    waitingForVerification: "सत्यापन की प्रतीक्षा है...",
    verify: "सत्यापित करें",
    preferPhoneVerification: "मैं अपने फ़ोन नंबर से सत्यापित करना चाहूँगा",
    preferEmailLogin: "मैं अपना ईमेल पता इस्तेमाल करना पसंद करूँगा",
    verificationSuccessful: "सत्यापन सफल 🎉",
    accountMerged: "सफलता! आपके खातों को मिला दिया गया है 🎉",
    verificationFailed: "सत्यापन का प्रयास विफल रहा। कृपया पुनः प्रयास करें।",
    passportAlreadyLinked:
      "यह पासपोर्ट पहले से ही किसी अन्य Rarimo खाते से जुड़ा हुआ है। कृपया कोई अन्य प्रयास करें।",
    unexpectedError: "ओह! अप्रत्याशित त्रुटि—कृपया पेज को रीफ़्रेश करें",
    credentialAlreadyLinked:
      "यह पासपोर्ट पहले से ही किसी अन्य खाते से जुड़ा हुआ है",
    copiedToClipboard: "लिंक क्लिपबोर्ड पर कॉपी हो गया",
    couldNotCopy: "क्लिपबोर्ड पर कॉपी नहीं किया जा सका",
  },
  ar: {
    pageTitle: "احم خصوصيتك",
    description:
      "تتلقى خدمة التحقق من Rarimo معرّف الجهاز. تتحقق Agora من بلوغك الحد الأدنى للعمر وتحفظ معرّفًا فريدًا وجنسيتك وجنسك. لا تتلقى Agora صورة جواز سفرك أو رقمه أو اسمك.",
    download: "تحميل",
    claimAnonymousId: "أنشئ هويتك الرقمية في Rarimo",
    comeBackAndVerify: "ارجع هنا وانقر على التحقق",
    scanQrCode: "امسح رمز الاستجابة السريعة باستخدام رقمي للتحقق من هويتك",
    failedToGenerateLink: "فشل في إنشاء رابط التحقق",
    loadingVerificationLink: "تحميل رابط التحقق",
    openLinkOnMobile: "أو افتح الرابط أدناه في متصفح الهاتف المحمول:",
    copy: "نسخ",
    waitingForVerification: "في انتظار التحقق...",
    verify: "تحقق",
    preferPhoneVerification: "أفضل التحقق برقم الهاتف",
    preferEmailLogin: "أفضل استخدام بريدي الإلكتروني",
    verificationSuccessful: "تم التحقق بنجاح 🎉",
    accountMerged: "نجح! تم دمج حساباتك 🎉",
    verificationFailed: "فشلت محاولة التحقق. يرجى المحاولة مرة أخرى.",
    passportAlreadyLinked:
      "جواز السفر هذا مرتبط بالفعل بحساب رقمي آخر. يرجى تجربة جواز سفر آخر.",
    unexpectedError: "عفواً! خطأ غير متوقع - حاول تحديث الصفحة",
    credentialAlreadyLinked:
      "جواز السفر هذا مرتبط بالفعل بحساب آخر",
    copiedToClipboard: "تم نسخ الرابط إلى الحافظة",
    couldNotCopy: "تعذر النسخ إلى الحافظة",
  },
  es: {
    pageTitle: "Proteja su privacidad",
    description:
      "El servicio de verificación de Rarimo recibe un identificador del dispositivo. Agora comprueba si cumples la edad mínima y guarda un identificador único, tu nacionalidad y tu sexo. Agora no recibe la imagen ni el número de tu pasaporte ni tu nombre.",

    download: "Descargar",
    claimAnonymousId: "Configura tu identidad digital en Rarimo",
    comeBackAndVerify: "Regrese aquí y haga clic en Verificar",
    scanQrCode: "Escanee el código QR con Rarimo para verificar su identidad",
    failedToGenerateLink: "Error al generar el enlace de verificación",
    loadingVerificationLink: "Cargando enlace de verificación",
    openLinkOnMobile: "O abra el siguiente enlace en su navegador móvil:",
    copy: "Copiar",
    waitingForVerification: "Esperando verificación...",
    verify: "Verificar",
    preferPhoneVerification: "Prefiero verificar con mi número de teléfono",
    preferEmailLogin: "Prefiero usar mi correo electrónico",
    verificationSuccessful: "Verificación exitosa 🎉",
    accountMerged: "¡Éxito! Sus cuentas han sido fusionadas 🎉",
    verificationFailed:
      "El intento de verificación falló. Por favor, inténtelo de nuevo.",
    passportAlreadyLinked:
      "Este pasaporte ya está vinculado a otra cuenta de Rarimo. Por favor, intente con uno diferente.",
    unexpectedError: "¡Ups! Error inesperado—intente refrescar la página",
    credentialAlreadyLinked:
      "Este pasaporte ya está vinculado a otra cuenta",
    copiedToClipboard: "Enlace copiado al portapapeles",
    couldNotCopy: "No se pudo copiar al portapapeles",
  },
  fa: {
    pageTitle: "حریم خصوصی خود را در اختیار بگیرید",
    description:
      "سرویس تأیید هویت Rarimo شناسهٔ دستگاه را دریافت می‌کند. Agora رسیدن به حداقل سن را بررسی می‌کند و یک شناسهٔ یکتا، تابعیت و جنسیت شما را ذخیره می‌کند. تصویر و شمارهٔ گذرنامه و نام شما به Agora ارسال نمی‌شود.",
    download: "دانلود",
    claimAnonymousId: "شناسهٔ دیجیتال خود را در Rarimo بسازید",
    comeBackAndVerify: "به اینجا برگردید و روی تأیید هویت کلیک کنید",
    scanQrCode: "کد QR را با Rarimo اسکن کنید تا هویت خود را تأیید کنید",
    failedToGenerateLink: "تولید لینک تأیید هویت ناموفق بود",
    loadingVerificationLink: "در حال بارگذاری لینک تأیید هویت",
    openLinkOnMobile: "یا لینک زیر را در مرورگر موبایل خود باز کنید:",
    copy: "کپی",
    waitingForVerification: "در انتظار تأیید هویت...",
    verify: "تأیید هویت",
    preferPhoneVerification: "ترجیح می‌دهم با شماره تلفنم تأیید هویت کنم",
    preferEmailLogin: "ترجیح می‌دهم از آدرس ایمیل خود استفاده کنم",
    verificationSuccessful: "تأیید هویت موفقیت‌آمیز بود 🎉",
    accountMerged: "موفقیت! حساب‌های شما ادغام شدند 🎉",
    verificationFailed: "تلاش تأیید هویت ناموفق بود. لطفاً دوباره تلاش کنید.",
    passportAlreadyLinked:
      "این پاسپورت قبلاً به حساب Rarimo دیگری متصل شده است. لطفاً پاسپورت دیگری امتحان کنید.",
    unexpectedError: "متأسفیم! خطای غیرمنتظره—صفحه را بارگذاری مجدد کنید",
    credentialAlreadyLinked:
      "این پاسپورت قبلاً به حساب دیگری متصل شده است",
    copiedToClipboard: "لینک در کلیپ‌بورد کپی شد",
    couldNotCopy: "کپی در کلیپ‌بورد ممکن نبود",
  },
  he: {
    pageTitle: "שלטו בפרטיות שלכם",
    description:
      "שירות האימות של Rarimo מקבל מזהה מכשיר. Agora בודקת אם הגעת לגיל המינימלי ושומרת מזהה ייחודי, אזרחות ומין. Agora אינה מקבלת את תמונת הדרכון, את מספרו או את שמך.",
    download: "הורדה",
    claimAnonymousId: "יצירת זהות דיגיטלית ב־Rarimo",
    comeBackAndVerify: "חזרו לכאן ולחצו על אימות",
    scanQrCode: "סרקו את קוד ה-QR עם Rarimo לאימות זהותכם",
    failedToGenerateLink: "יצירת קישור האימות נכשלה",
    loadingVerificationLink: "טוען קישור אימות",
    openLinkOnMobile: "או פתחו את הקישור הבא בדפדפן הנייד שלכם:",
    copy: "העתקה",
    waitingForVerification: "...ממתין לאימות",
    verify: "אימות",
    preferPhoneVerification: "אני מעדיף/ה לאמת עם מספר הטלפון שלי",
    preferEmailLogin: "אני מעדיף/ה להשתמש בכתובת האימייל שלי",
    verificationSuccessful: "האימות הצליח 🎉",
    accountMerged: "הצלחה! החשבונות שלכם מוזגו 🎉",
    verificationFailed: "ניסיון האימות נכשל. אנא נסו שוב.",
    passportAlreadyLinked:
      "דרכון זה כבר מקושר לחשבון Rarimo אחר. אנא נסו דרכון אחר.",
    unexpectedError: "אופס! שגיאה לא צפויה—נסו לרענן את הדף",
    credentialAlreadyLinked:
      "דרכון זה כבר מקושר לחשבון אחר",
    copiedToClipboard: "הקישור הועתק ללוח",
    couldNotCopy: "לא ניתן היה להעתיק ללוח",
  },
  fr: {
    pageTitle: "Maîtrisez votre Confidentialité",
    description:
      "Le service de vérification Rarimo reçoit un identifiant de l’appareil. Agora vérifie si vous avez l’âge requis et conserve un identifiant unique, votre nationalité et votre sexe. Agora ne reçoit ni photo de votre passeport, ni son numéro, ni votre nom.",
    download: "Télécharger",
    claimAnonymousId: "Créez votre identité numérique dans Rarimo",
    comeBackAndVerify: "Revenez ici et cliquez sur Vérifier",
    scanQrCode: "Scannez le code QR avec Rarimo pour vérifier votre identité",
    failedToGenerateLink: "Échec de la génération du lien de vérification",
    loadingVerificationLink: "Chargement du lien de vérification",
    openLinkOnMobile:
      "Ou ouvrez le lien ci-dessous dans votre navigateur mobile :",
    copy: "Copier",
    waitingForVerification: "En attente de vérification...",
    verify: "Vérifier",
    preferPhoneVerification: "Je préfère vérifier avec mon numéro de téléphone",
    preferEmailLogin: "Je préfère utiliser mon adresse e-mail",
    verificationSuccessful: "Vérification réussie 🎉",
    accountMerged: "Succès ! Vos comptes ont été fusionnés 🎉",
    verificationFailed:
      "La tentative de vérification a échoué. Veuillez réessayer.",
    passportAlreadyLinked:
      "Ce passeport est déjà lié à un autre compte Rarimo. Veuillez en essayer un différent.",
    unexpectedError: "Oups ! Erreur inattendue—essayez de rafraîchir la page",
    credentialAlreadyLinked:
      "Ce passeport est déjà associé à un autre compte",
    copiedToClipboard: "Lien copié dans le presse-papiers",
    couldNotCopy: "Impossible de copier dans le presse-papiers",
  },
  "zh-Hans": {
    pageTitle: "拥有您的隐私",
    description:
      "Rarimo 验证服务会收到设备标识符。Agora 会核验你是否达到最低年龄，并保存唯一标识符、国籍和性别。Agora 不会收到你的护照图像、护照号码或姓名。",
    download: "下载",
    claimAnonymousId: "在 Rarimo 中设置数字身份",
    comeBackAndVerify: "返回这里并点击验证",
    scanQrCode: "使用 Rarimo 扫描二维码以验证您的身份",
    failedToGenerateLink: "生成验证链接失败",
    loadingVerificationLink: "加载验证链接",
    openLinkOnMobile: "或者在您的移动浏览器中打开以下链接：",
    copy: "复制",
    waitingForVerification: "等待验证...",
    verify: "验证",
    preferPhoneVerification: "我更喜欢使用手机号验证",
    preferEmailLogin: "我更想用邮箱",
    verificationSuccessful: "验证成功 🎉",
    accountMerged: "成功！您的账户已合并 🎉",
    verificationFailed: "验证尝试失败。请重试。",
    passportAlreadyLinked:
      "此护照已与另一个 Rarimo 账户关联。请尝试使用不同的护照。",
    unexpectedError: "哎呀！意外错误——请刷新页面",
    credentialAlreadyLinked: "此护照已关联到另一个账户",
    copiedToClipboard: "已复制链接到剪贴板",
    couldNotCopy: "无法复制到剪贴板",
  },
  "zh-Hant": {
    pageTitle: "擁有您的隱私",
    description:
      "Rarimo 驗證服務會收到裝置識別碼。Agora 會確認你是否達到最低年齡，並儲存唯一識別碼、國籍和性別。Agora 不會收到你的護照影像、護照號碼或姓名。",
    download: "下載",
    claimAnonymousId: "在 Rarimo 中設定數位身分",
    comeBackAndVerify: "返回這裡並點擊驗證",
    scanQrCode: "使用 Rarimo 掃描二維碼以驗證您的身份",
    failedToGenerateLink: "生成驗證鏈接失敗",
    loadingVerificationLink: "加載驗證鏈接",
    openLinkOnMobile: "或者在您的移動瀏覽器中打開以下鏈接：",
    copy: "複製",
    waitingForVerification: "等待驗證...",
    verify: "驗證",
    preferPhoneVerification: "我更喜歡使用手機號驗證",
    preferEmailLogin: "我更想用郵箱",
    verificationSuccessful: "驗證成功 🎉",
    accountMerged: "成功！您的帳戶已合併 🎉",
    verificationFailed: "驗證嘗試失敗。請重試。",
    passportAlreadyLinked:
      "此護照已與另一個 Rarimo 賬戶關聯。請嘗試使用不同的護照。",
    unexpectedError: "哎呀！意外錯誤——請刷新頁面",
    credentialAlreadyLinked: "此護照已關聯到另一個帳戶",
    copiedToClipboard: "已複製連結到剪貼簿",
    couldNotCopy: "無法複製到剪貼簿",
  },
  ja: {
    pageTitle: "プライバシーを守る",
    description:
      "Rarimoの認証サービスには端末の識別子が送られます。Agoraは年齢条件を満たすか確認し、固有の識別子、国籍、性別を保存します。パスポートの画像や番号、氏名はAgoraに送られません。",
    download: "ダウンロード",
    claimAnonymousId: "RarimoでデジタルIDを設定してください",
    comeBackAndVerify: "ここに戻って Verify をクリック",
    scanQrCode: "Rarimo で QR コードをスキャンして身元を確認",
    failedToGenerateLink: "検証リンクの生成に失敗",
    loadingVerificationLink: "検証リンクを読み込んでいます",
    openLinkOnMobile:
      "または、以下のリンクをモバイルブラウザで開いてください：",
    copy: "コピー",
    waitingForVerification: "検証待ち...",
    verify: "検証",
    preferPhoneVerification: "携帯電話で検証したい",
    preferEmailLogin: "メールアドレスを使いたい",
    verificationSuccessful: "検証成功 🎉",
    accountMerged: "成功！アカウントが統合されました 🎉",
    verificationFailed: "検証試行に失敗しました。再試行してください。",
    passportAlreadyLinked:
      "このパスポートはすでに別の Rarimo アカウントにリンクされています。別のパスポートを試してください。",
    unexpectedError:
      "おっと！予期しないエラーが発生しました—ページを更新してください",
    credentialAlreadyLinked:
      "このパスポートはすでに別のアカウントにリンクされています",
    copiedToClipboard: "リンクをクリップボードにコピーしました",
    couldNotCopy: "クリップボードにコピーできませんでした",
  },
  ky: {
    pageTitle: "Купуялыгыңызды коргоңуз",
    description:
      "Rarimo текшерүү кызматы түзмөктүн идентификаторун алат. Agora жашыңыз талапка туура келерин текшерип, уникалдуу идентификаторду, жарандыгыңызды жана жынысыңызды сактайт. Agora паспортуңуздун сүрөтүн, номерин же аты-жөнүңүздү албайт.",
    download: "Жүктөп алуу",
    claimAnonymousId: "Rarimo колдонмосунда санарип ID түзүңүз",
    comeBackAndVerify: "Бул жакка кайтып келип, Текшерүүнү басыңыз",
    scanQrCode: "Инсандыгыңызды текшерүү үчүн Rarimo менен QR кодду скандаңыз",
    failedToGenerateLink: "Текшерүү шилтемесин түзүү ишке ашкан жок",
    loadingVerificationLink: "Текшерүү шилтемеси жүктөлүүдө",
    openLinkOnMobile: "Же төмөнкү шилтемени мобилдик браузериңизде ачыңыз:",
    copy: "Көчүрүү",
    waitingForVerification: "Текшерүү күтүлүүдө...",
    verify: "Текшерүү",
    preferPhoneVerification: "Телефон номерим менен текшерүүнү каалайм",
    preferEmailLogin: "Электрондук почтамды колдонгум келет",
    verificationSuccessful: "Текшерүү ийгиликтүү 🎉",
    accountMerged: "Ийгилик! Каттоо эсептериңиз бириктирилди 🎉",
    verificationFailed: "Текшерүү аракети ишке ашкан жок. Кайра аракет кылыңыз.",
    passportAlreadyLinked:
      "Бул паспорт башка Rarimo каттоо эсебине байланышкан. Башкасын колдонуп көрүңүз.",
    unexpectedError: "Ой! Күтүлбөгөн ката—баракты жаңылаңыз",
    credentialAlreadyLinked:
      "Бул паспорт башка каттоо эсебине байланышкан",
    copiedToClipboard: "Шилтеме алмашуу буферине көчүрүлдү",
    couldNotCopy: "Алмашуу буферине көчүрүү мүмкүн болгон жок",
  },
  ru: {
    pageTitle: "Защитите свою приватность",
    description:
      "Сервис проверки Rarimo получает идентификатор устройства. Agora проверяет, достигли ли вы минимального возраста, и хранит уникальный идентификатор, гражданство и пол. Agora не получает изображение и номер паспорта или ваше имя.",
    download: "Скачать",
    claimAnonymousId: "Создайте цифровое удостоверение в Rarimo",
    comeBackAndVerify: "Вернитесь сюда и нажмите Подтвердить",
    scanQrCode: "Отсканируйте QR-код с помощью Rarimo для подтверждения личности",
    failedToGenerateLink: "Не удалось сгенерировать ссылку для верификации",
    loadingVerificationLink: "Загрузка ссылки для верификации",
    openLinkOnMobile: "Или откройте ссылку ниже в мобильном браузере:",
    copy: "Копировать",
    waitingForVerification: "Ожидание верификации...",
    verify: "Подтвердить",
    preferPhoneVerification: "Предпочитаю верификацию по номеру телефона",
    preferEmailLogin: "Предпочитаю использовать электронную почту",
    verificationSuccessful: "Верификация прошла успешно 🎉",
    accountMerged: "Аккаунты успешно объединены 🎉",
    verificationFailed: "Попытка верификации не удалась. Попробуйте ещё раз.",
    passportAlreadyLinked:
      "Этот паспорт уже привязан к другому аккаунту Rarimo. Попробуйте другой.",
    unexpectedError: "Ой! Непредвиденная ошибка — попробуйте обновить страницу",
    credentialAlreadyLinked:
      "Этот паспорт уже привязан к другому аккаунту",
    copiedToClipboard: "Ссылка скопирована в буфер обмена",
    couldNotCopy: "Не удалось скопировать в буфер обмена",
  },
};
