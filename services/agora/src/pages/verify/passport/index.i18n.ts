import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface VerifyPassportTranslations {
  title: string;
  description: string;
  preferPhoneVerification: string;
  alreadyHasPassport: string;
}

export const verifyPassportTranslations: Record<
  SupportedDisplayLanguageCodes,
  VerifyPassportTranslations
> = {
  en: {
    title: "Verify Identity",
    description:
      "The Rarimo verification service receives a device ID. Agora checks whether you meet the minimum age and stores a unique identifier, nationality and sex. Agora doesn’t receive your passport image, number or name.",
    preferPhoneVerification: "I'd rather verify with my phone number",
    alreadyHasPassport:
      "You already have a verified passport linked to your account",
  },
  de: {
    title: "Identität verifizieren",
    description:
      "Der Rarimo-Prüfdienst erhält eine Gerätekennung. Agora prüft das Mindestalter und speichert eine eindeutige Kennung, Ihre Staatsangehörigkeit und Ihr Geschlecht. Agora erhält weder ein Bild Ihres Passes noch Ihre Passnummer oder Ihren Namen.",
    preferPhoneVerification:
      "Ich würde lieber mit meiner Telefonnummer verifizieren",
    alreadyHasPassport:
      "Sie haben bereits einen verifizierten Reisepass mit Ihrem Konto verknüpft",
  },
  hi: {
    title: "पहचान सत्यापित करें",
    description:
      "Rarimo की सत्यापन सेवा को डिवाइस की आईडी मिलती है। Agora न्यूनतम आयु की शर्त जाँचता है और एक विशिष्ट पहचानकर्ता, आपकी नागरिकता और लिंग सहेजता है। Agora को आपके पासपोर्ट की तस्वीर, नंबर या आपका नाम नहीं मिलता।",
    preferPhoneVerification: "मैं अपने फ़ोन नंबर से सत्यापित करना चाहूँगा",
    alreadyHasPassport:
      "आपके खाते से पहले से ही सत्यापित पासपोर्ट जुड़ा हुआ है",
  },
  ar: {
    title: "تحقق من الهوية",
    description:
      "تتلقى خدمة التحقق من Rarimo معرّف الجهاز. تتحقق Agora من بلوغك الحد الأدنى للعمر وتحفظ معرّفًا فريدًا وجنسيتك وجنسك. لا تتلقى Agora صورة جواز سفرك أو رقمه أو اسمك.",
    preferPhoneVerification: "أفضل التحقق برقم الهاتف",
    alreadyHasPassport: "لديك بالفعل جواز سفر موثق مرتبط بحسابك",
  },
  es: {
    title: "Verificar identidad",
    description:
      "El servicio de verificación de Rarimo recibe un identificador del dispositivo. Agora comprueba si cumples la edad mínima y guarda un identificador único, tu nacionalidad y tu sexo. Agora no recibe la imagen ni el número de tu pasaporte ni tu nombre.",
    preferPhoneVerification: "Prefiero verificar con mi número de teléfono",
    alreadyHasPassport:
      "Ya tiene un pasaporte verificado vinculado a su cuenta",
  },
  fa: {
    title: "تأیید هویت",
    description:
      "سرویس تأیید هویت Rarimo شناسهٔ دستگاه را دریافت می‌کند. Agora رسیدن به حداقل سن را بررسی می‌کند و یک شناسهٔ یکتا، تابعیت و جنسیت شما را ذخیره می‌کند. تصویر و شمارهٔ گذرنامه و نام شما به Agora ارسال نمی‌شود.",
    preferPhoneVerification: "ترجیح می‌دهم با شماره تلفنم تأیید هویت کنم",
    alreadyHasPassport:
      "قبلاً یک پاسپورت تأییدشده به حساب شما متصل شده است",
  },
  he: {
    title: "אימות זהות",
    description:
      "שירות האימות של Rarimo מקבל מזהה מכשיר. Agora בודקת אם הגעת לגיל המינימלי ושומרת מזהה ייחודי, אזרחות ומין. Agora אינה מקבלת את תמונת הדרכון, את מספרו או את שמך.",
    preferPhoneVerification: "אני מעדיף/ה לאמת עם מספר הטלפון שלי",
    alreadyHasPassport:
      "דרכון מאומת כבר מקושר לחשבון שלכם",
  },
  fr: {
    title: "Vérifier l'identité",
    description:
      "Le service de vérification Rarimo reçoit un identifiant de l’appareil. Agora vérifie si vous avez l’âge requis et conserve un identifiant unique, votre nationalité et votre sexe. Agora ne reçoit ni photo de votre passeport, ni son numéro, ni votre nom.",
    preferPhoneVerification:
      "Je préfère vérifier avec mon numéro de téléphone",
    alreadyHasPassport:
      "Un passeport vérifié est déjà associé à votre compte",
  },
  "zh-Hans": {
    title: "验证身份",
    description:
      "Rarimo 验证服务会收到设备标识符。Agora 会核验你是否达到最低年龄，并保存唯一标识符、国籍和性别。Agora 不会收到你的护照图像、护照号码或姓名。",
    preferPhoneVerification: "我更喜欢使用手机号验证",
    alreadyHasPassport: "您的账户已关联已验证的护照",
  },
  "zh-Hant": {
    title: "驗證身份",
    description:
      "Rarimo 驗證服務會收到裝置識別碼。Agora 會確認你是否達到最低年齡，並儲存唯一識別碼、國籍和性別。Agora 不會收到你的護照影像、護照號碼或姓名。",
    preferPhoneVerification: "我更喜歡使用手機號驗證",
    alreadyHasPassport: "您的帳戶已關聯已驗證的護照",
  },
  ja: {
    title: "本人確認",
    description:
      "Rarimoの認証サービスには端末の識別子が送られます。Agoraは年齢条件を満たすか確認し、固有の識別子、国籍、性別を保存します。パスポートの画像や番号、氏名はAgoraに送られません。",
    preferPhoneVerification: "携帯電話で検証したい",
    alreadyHasPassport:
      "アカウントにはすでに認証済みのパスポートがリンクされています",
  },
  ky: {
    title: "Инсандыкты текшерүү",
    description:
      "Rarimo текшерүү кызматы түзмөктүн идентификаторун алат. Agora жашыңыз талапка туура келерин текшерип, уникалдуу идентификаторду, жарандыгыңызды жана жынысыңызды сактайт. Agora паспортуңуздун сүрөтүн, номерин же аты-жөнүңүздү албайт.",
    preferPhoneVerification: "Телефон номерим менен текшерүүнү каалайм",
    alreadyHasPassport:
      "Каттоо эсебиңизге текшерилген паспорт мурунтан эле байланышкан",
  },
  ru: {
    title: "Верификация личности",
    description:
      "Сервис проверки Rarimo получает идентификатор устройства. Agora проверяет, достигли ли вы минимального возраста, и хранит уникальный идентификатор, гражданство и пол. Agora не получает изображение и номер паспорта или ваше имя.",
    preferPhoneVerification: "Предпочитаю верификацию по номеру телефона",
    alreadyHasPassport:
      "К вашему аккаунту уже привязан верифицированный паспорт",
  },
};
