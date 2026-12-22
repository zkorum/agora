import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ConversationProjectEditTranslations {
  projectUnavailableError: string;
  projectPermissionError: string;
  projectChangedError: string;
  emailUpdatesUnavailableError: string;
  activeDeliveryError: string;
}

export const conversationProjectEditTranslations: Record<
  SupportedDisplayLanguageCodes,
  ConversationProjectEditTranslations
> = {
  en: {
    emailUpdatesUnavailableError:
      "Email Updates cannot be enabled here. Turn them off or choose another project.",
    activeDeliveryError:
      "An Email Update is being delivered. Try saving again after delivery finishes.",
    projectUnavailableError:
      "This project is no longer available. Choose another project.",
    projectPermissionError:
      "You need permission to create and edit conversations in the destination project.",
    projectChangedError:
      "Another facilitator moved this conversation. Reopen the editor to load its current project.",
  },
  de: {
    emailUpdatesUnavailableError:
      "E-Mail-Benachrichtigungen können hier nicht aktiviert werden. Deaktivieren Sie diese oder wählen Sie ein anderes Projekt.",
    activeDeliveryError:
      "Eine E-Mail-Benachrichtigung wird zugestellt. Versuchen Sie es bitte erneut, nachdem die Zustellung abgeschlossen ist.",
    projectUnavailableError:
      "Dieses Projekt ist nicht mehr verfügbar. Wählen Sie ein anderes Projekt.",
    projectPermissionError:
      "Sie benötigen die Berechtigung, Diskussionen im Zielprojekt zu erstellen und zu bearbeiten.",
    projectChangedError:
      "Ein anderer Moderator hat diese Diskussion verschoben. Öffnen Sie den Editor neu, um das aktuelle Projekt zu laden.",
  },
  hi: {
    emailUpdatesUnavailableError:
      "ईमेल अपडेट यहाँ सक्षम नहीं किए जा सकते। उन्हें बंद करें या कोई अन्य परियोजना चुनें।",
    activeDeliveryError:
      "एक ईमेल अपडेट डिलीवर किया जा रहा है। डिलीवरी पूरी होने के बाद फिर से सहेजने का प्रयास करें।",
    projectUnavailableError:
      "यह परियोजना अब उपलब्ध नहीं है। कोई अन्य परियोजना चुनें।",
    projectPermissionError:
      "आपके पास गंतव्य परियोजना में चर्चाएँ बनाने और संपादित करने की अनुमति नहीं है।",
    projectChangedError:
      "किसी अन्य संचालक ने इस चर्चा को स्थानांतरित किया है। वर्तमान परियोजना लोड करने के लिए संपादक खोलें।",
  },
  fr: {
    emailUpdatesUnavailableError:
      "Les mises à jour par e-mail ne peuvent pas être activées ici. Désactivez-les ou choisissez un autre projet.",
    activeDeliveryError:
      "Une mise à jour par e-mail est en cours d’envoi. Réessayez d’enregistrer une fois l’envoi terminé.",
    projectUnavailableError:
      "Ce projet n’est plus disponible. Choisissez un autre projet.",
    projectPermissionError:
      "Vous devez pouvoir créer et modifier des conversations dans le projet de destination.",
    projectChangedError:
      "Un autre facilitateur a déplacé cette conversation. Rouvrez l’éditeur pour charger son projet actuel.",
  },
  es: {
    emailUpdatesUnavailableError:
      "No se pueden activar actualizaciones por correo aquí. Desactívelas o elija otro proyecto.",
    activeDeliveryError:
      "Se está enviando una actualización por correo. Intente guardar de nuevo cuando termine el envío.",
    projectUnavailableError:
      "Este proyecto ya no está disponible. Elija otro proyecto.",
    projectPermissionError:
      "Necesita permiso para crear y editar conversaciones en el proyecto de destino.",
    projectChangedError:
      "Otro facilitador movió esta conversación. Vuelva a abrir el editor para cargar su proyecto actual.",
  },
  "zh-Hans": {
    emailUpdatesUnavailableError:
      "无法在此启用电子邮件更新。请关闭更新或选择其他项目。",
    activeDeliveryError: "正在发送电子邮件更新。请在发送完成后再次保存。",
    projectUnavailableError: "此项目已不可用。请选择其他项目。",
    projectPermissionError: "您需要在目标项目中创建和编辑对话的权限。",
    projectChangedError:
      "其他主持人已移动此对话。请重新打开编辑器以加载当前项目。",
  },
  "zh-Hant": {
    emailUpdatesUnavailableError:
      "無法在此啟用電子郵件更新。請關閉更新或選擇其他專案。",
    activeDeliveryError: "正在傳送電子郵件更新。請在傳送完成後再次儲存。",
    projectUnavailableError: "此專案已無法使用。請選擇其他專案。",
    projectPermissionError: "您需要在目標專案中建立和編輯對話的權限。",
    projectChangedError:
      "其他主持人已移動此對話。請重新開啟編輯器以載入目前專案。",
  },
  ja: {
    emailUpdatesUnavailableError:
      "ここではメール更新を有効にできません。無効にするか、別のプロジェクトを選択してください。",
    activeDeliveryError:
      "メール更新を送信中です。送信完了後にもう一度保存してください。",
    projectUnavailableError:
      "このプロジェクトは利用できません。別のプロジェクトを選択してください。",
    projectPermissionError:
      "移動先のプロジェクトで会話を作成・編集する権限が必要です。",
    projectChangedError:
      "別の進行役がこの会話を移動しました。編集画面を開き直して現在のプロジェクトを読み込んでください。",
  },
  ar: {
    emailUpdatesUnavailableError:
      "لا يمكن تفعيل تحديثات البريد الإلكتروني هنا. عطّلها أو اختر مشروعًا آخر.",
    activeDeliveryError:
      "يجري إرسال تحديث بالبريد الإلكتروني. حاول الحفظ مرة أخرى بعد اكتمال الإرسال.",
    projectUnavailableError: "لم يعد هذا المشروع متاحًا. اختر مشروعًا آخر.",
    projectPermissionError:
      "تحتاج إلى إذن لإنشاء المحادثات وتعديلها في المشروع الوجهة.",
    projectChangedError:
      "نقل ميسّر آخر هذه المحادثة. أعد فتح المحرر لتحميل مشروعها الحالي.",
  },
  fa: {
    emailUpdatesUnavailableError:
      "فعال‌کردن به‌روزرسانی ایمیلی در اینجا ممکن نیست. آن را خاموش کنید یا پروژه دیگری انتخاب کنید.",
    activeDeliveryError:
      "یک به‌روزرسانی ایمیلی در حال ارسال است. پس از پایان ارسال دوباره ذخیره کنید.",
    projectUnavailableError:
      "این پروژه دیگر در دسترس نیست. پروژه دیگری انتخاب کنید.",
    projectPermissionError:
      "برای ایجاد و ویرایش گفتگو در پروژه مقصد به مجوز نیاز دارید.",
    projectChangedError:
      "تسهیل‌گر دیگری این گفتگو را جابه‌جا کرده است. ویرایشگر را دوباره باز کنید تا پروژه فعلی بارگیری شود.",
  },
  he: {
    emailUpdatesUnavailableError:
      "לא ניתן להפעיל עדכונים בדוא״ל כאן. כבו אותם או בחרו פרויקט אחר.",
    activeDeliveryError:
      "עדכון בדוא״ל נשלח כעת. נסו לשמור שוב לאחר השלמת השליחה.",
    projectUnavailableError: "הפרויקט הזה אינו זמין עוד. בחרו פרויקט אחר.",
    projectPermissionError: "נדרשת הרשאה ליצור ולערוך שיחות בפרויקט היעד.",
    projectChangedError:
      "מנחה אחר העביר את השיחה. פתחו מחדש את העורך כדי לטעון את הפרויקט הנוכחי.",
  },
  ky: {
    emailUpdatesUnavailableError:
      "Бул жерде электрондук кат жаңыртууларын күйгүзүү мүмкүн эмес. Аларды өчүрүңүз же башка долбоорду тандаңыз.",
    activeDeliveryError:
      "Электрондук кат жаңыртуусу жөнөтүлүп жатат. Жөнөтүү бүткөндөн кийин кайра сактап көрүңүз.",
    projectUnavailableError:
      "Бул долбоор мындан ары жеткиликтүү эмес. Башка долбоорду тандаңыз.",
    projectPermissionError:
      "Көздөгөн долбоордо талкууларды түзүүгө жана түзөтүүгө уруксат керек.",
    projectChangedError:
      "Башка алып баруучу бул талкууну көчүрдү. Учурдагы долбоорду жүктөө үчүн түзөткүчтү кайра ачыңыз.",
  },
  ru: {
    emailUpdatesUnavailableError:
      "Здесь нельзя включить обновления по электронной почте. Отключите их или выберите другой проект.",
    activeDeliveryError:
      "Обновление по электронной почте отправляется. Попробуйте сохранить снова после завершения отправки.",
    projectUnavailableError:
      "Этот проект больше недоступен. Выберите другой проект.",
    projectPermissionError:
      "Вам нужны права на создание и редактирование обсуждений в целевом проекте.",
    projectChangedError:
      "Другой ведущий переместил это обсуждение. Откройте редактор заново, чтобы загрузить текущий проект.",
  },
};
