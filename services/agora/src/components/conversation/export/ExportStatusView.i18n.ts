import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface ExportStatusViewTranslations {
  loadingStatus: string;
  errorLoadingStatus: string;
  processingMessage: string;
  failedMessage: string;
  cancelledMessage: string;
  expiredMessage: string;
  unavailableSince: string;
  originalError: string;
  originalCancellation: string;
  requestNewExport: string;
  download: string;
  downloadExpired: string;
  exportId: string;
  status: string;
  status_processing: string;
  status_completed: string;
  status_failed: string;
  status_cancelled: string;
  status_expired: string;
  createdAt: string;
  fileSize: string;
  deleteExport: string;
  deleteConfirmTitle: string;
  deleteConfirmMessage: string;
  deleteSuccess: string;
  deleteError: string;
  // Failure reason translations
  failureReasonProcessingError: string;
  failureReasonTimeout: string;
  failureReasonSnapshotDeleted: string;
  failureReasonSnapshotIncomplete: string;
}

export const exportStatusViewTranslations: Record<
  SupportedDisplayLanguageCodes,
  ExportStatusViewTranslations
> = {
  en: {
    loadingStatus: "Loading export status...",
    errorLoadingStatus: "Failed to load export status",
    processingMessage:
      "Your export is being processed. This page will update automatically.",
    failedMessage:
      "Export failed. You can request a new export from the history page.",
    cancelledMessage:
      "This export was cancelled. You can request a new export from the history page.",
    expiredMessage: "This export is no longer available.",
    unavailableSince: "Unavailable since",
    originalError: "Original error",
    originalCancellation: "Cancellation reason",
    requestNewExport: "Request new export",
    download: "Download",
    downloadExpired: "Download link expired",
    exportId: "Export ID",
    status: "Status",
    status_processing: "Processing",
    status_completed: "Completed",
    status_failed: "Failed",
    status_cancelled: "Cancelled",
    status_expired: "Expired",
    createdAt: "Created at",
    fileSize: "Size",
    deleteExport: "Delete export",
    deleteConfirmTitle: "Delete export",
    deleteConfirmMessage:
      "Are you sure you want to delete this export? This action cannot be undone.",
    deleteSuccess: "Export deleted successfully",
    deleteError: "Failed to delete export",
    failureReasonProcessingError: "A processing error occurred",
    failureReasonTimeout: "The operation timed out",
    failureReasonSnapshotDeleted:
      "The report for this export is no longer available.",
    failureReasonSnapshotIncomplete:
      "This report did not retain all the data needed for this export.",
  },
  de: {
    loadingStatus: "Exportstatus wird geladen...",
    errorLoadingStatus: "Fehler beim Laden des Exportstatus",
    processingMessage:
      "Ihr Export wird verarbeitet. Diese Seite wird automatisch aktualisiert.",
    failedMessage:
      "Export fehlgeschlagen. Sie können im Exportverlauf einen neuen Export anfordern.",
    cancelledMessage:
      "Dieser Export wurde abgebrochen. Sie können im Exportverlauf einen neuen Export anfordern.",
    expiredMessage: "Dieser Export ist nicht mehr verfügbar.",
    unavailableSince: "Nicht mehr verfügbar seit",
    originalError: "Ursprünglicher Fehler",
    originalCancellation: "Grund für den Abbruch",
    requestNewExport: "Neuen Export anfordern",
    download: "Herunterladen",
    downloadExpired: "Downloadlink abgelaufen",
    exportId: "Export-ID",
    status: "Status",
    status_processing: "Wird verarbeitet",
    status_completed: "Abgeschlossen",
    status_failed: "Fehlgeschlagen",
    status_cancelled: "Abgebrochen",
    status_expired: "Abgelaufen",
    createdAt: "Erstellt am",
    fileSize: "Größe",
    deleteExport: "Export löschen",
    deleteConfirmTitle: "Export löschen",
    deleteConfirmMessage:
      "Möchten Sie diesen Export wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.",
    deleteSuccess: "Export erfolgreich gelöscht",
    deleteError: "Export konnte nicht gelöscht werden",
    failureReasonProcessingError: "Ein Verarbeitungsfehler ist aufgetreten",
    failureReasonTimeout: "Der Vorgang ist abgelaufen",
    failureReasonSnapshotDeleted:
      "Der Bericht für diesen Export ist nicht mehr verfügbar.",
    failureReasonSnapshotIncomplete:
      "Für diesen Bericht wurden nicht alle für den Export benötigten Daten gespeichert.",
  },
  hi: {
    loadingStatus: "निर्यात स्थिति लोड हो रही है...",
    errorLoadingStatus: "निर्यात स्थिति लोड करने में विफल",
    processingMessage:
      "आपका निर्यात संसाधित किया जा रहा है। यह पृष्ठ स्वचालित रूप से अपडेट होगा।",
    failedMessage:
      "निर्यात विफल हो गया। आप इतिहास पृष्ठ से नया निर्यात मांग सकते हैं।",
    cancelledMessage:
      "इस निर्यात को रद्द कर दिया गया था। आप इतिहास पृष्ठ से नया निर्यात मांग सकते हैं।",
    expiredMessage: "यह निर्यात अब उपलब्ध नहीं है।",
    unavailableSince: "अनुपलब्ध होने की तारीख",
    originalError: "मूल त्रुटि",
    originalCancellation: "रद्द करने का कारण",
    requestNewExport: "नए निर्यात का अनुरोध करें",
    download: "डाउनलोड करें",
    downloadExpired: "डाउनलोड लिंक की अवधि समाप्त हो गई",
    exportId: "निर्यात आईडी",
    status: "स्थिति",
    status_processing: "प्रक्रिया हो रही है",
    status_completed: "पूरा हुआ",
    status_failed: "विफल",
    status_cancelled: "रद्द किया गया",
    status_expired: "समाप्त",
    createdAt: "बनाने का समय",
    fileSize: "आकार",
    deleteExport: "निर्यात हटाएं",
    deleteConfirmTitle: "निर्यात हटाएं",
    deleteConfirmMessage:
      "क्या आप इस निर्यात को हटाना चाहते हैं? इस कार्रवाई को पूर्ववत नहीं किया जा सकता।",
    deleteSuccess: "निर्यात सफलतापूर्वक हटा दिया गया",
    deleteError: "निर्यात हटाने में विफल",
    failureReasonProcessingError: "प्रसंस्करण में त्रुटि हुई",
    failureReasonTimeout: "इस काम के लिए तय समय समाप्त हो गया",
    failureReasonSnapshotDeleted: "इस निर्यात की रिपोर्ट अब उपलब्ध नहीं है।",
    failureReasonSnapshotIncomplete:
      "इस रिपोर्ट में निर्यात के लिए ज़रूरी सभी डेटा सहेजे नहीं गए थे।",
  },
  ar: {
    loadingStatus: "جارٍ تحميل حالة التصدير...",
    errorLoadingStatus: "فشل تحميل حالة التصدير",
    processingMessage:
      "جارٍ معالجة التصدير الخاص بك. سيتم تحديث هذه الصفحة تلقائيًا.",
    failedMessage:
      "فشل التصدير. يرجى العودة إلى صفحة سجل التصدير وطلب تصدير جديد.",
    cancelledMessage:
      "تم إلغاء هذا التصدير. يرجى العودة إلى صفحة سجل التصدير لطلب تصدير جديد.",
    expiredMessage: "لم يعد هذا التصدير متاحًا.",
    unavailableSince: "غير متاح منذ",
    originalError: "الخطأ الأصلي",
    originalCancellation: "سبب الإلغاء",
    requestNewExport: "طلب تصدير جديد",
    download: "تنزيل",
    downloadExpired: "انتهت صلاحية رابط التنزيل",
    exportId: "معرف التصدير",
    status: "الحالة",
    status_processing: "قيد المعالجة",
    status_completed: "مكتمل",
    status_failed: "فشل",
    status_cancelled: "ملغى",
    status_expired: "منتهي الصلاحية",
    createdAt: "تم الإنشاء في",
    fileSize: "الحجم",
    deleteExport: "حذف التصدير",
    deleteConfirmTitle: "حذف التصدير",
    deleteConfirmMessage:
      "هل أنت متأكد من رغبتك في حذف هذا التصدير؟ لا يمكن التراجع عن هذا الإجراء.",
    deleteSuccess: "تم حذف التصدير بنجاح",
    deleteError: "فشل حذف التصدير",
    failureReasonProcessingError: "حدث خطأ في المعالجة",
    failureReasonTimeout: "انتهت مهلة العملية",
    failureReasonSnapshotDeleted: "لم يعد التقرير الخاص بهذا التصدير متاحًا.",
    failureReasonSnapshotIncomplete:
      "لم تُحفظ في هذا التقرير كل البيانات اللازمة للتصدير.",
  },
  es: {
    loadingStatus: "Cargando estado de exportación...",
    errorLoadingStatus: "Error al cargar el estado de exportación",
    processingMessage:
      "Se está procesando su exportación. Esta página se actualizará automáticamente.",
    failedMessage:
      "La exportación falló. Por favor, vuelva a la página de historial de exportaciones y solicite una nueva exportación.",
    cancelledMessage:
      "Esta exportación fue cancelada. Por favor, vuelva a la página de historial de exportaciones para solicitar una nueva exportación.",
    expiredMessage: "Esta exportación ya no está disponible.",
    unavailableSince: "No disponible desde",
    originalError: "Error original",
    originalCancellation: "Motivo de cancelación",
    requestNewExport: "Solicitar otra exportación",
    download: "Descargar",
    downloadExpired: "Enlace de descarga caducado",
    exportId: "Identificador de la exportación",
    status: "Estado",
    status_processing: "Procesando",
    status_completed: "Completada",
    status_failed: "Fallida",
    status_cancelled: "Cancelada",
    status_expired: "Caducada",
    createdAt: "Fecha de creación",
    fileSize: "Tamaño",
    deleteExport: "Eliminar exportación",
    deleteConfirmTitle: "Eliminar exportación",
    deleteConfirmMessage:
      "¿Está seguro de que desea eliminar esta exportación? Esta acción no se puede deshacer.",
    deleteSuccess: "Exportación eliminada con éxito",
    deleteError: "Error al eliminar la exportación",
    failureReasonProcessingError: "Ocurrió un error de procesamiento",
    failureReasonTimeout: "La operación expiró",
    failureReasonSnapshotDeleted:
      "El informe de esta exportación ya no está disponible.",
    failureReasonSnapshotIncomplete:
      "Este informe no conservó todos los datos necesarios para la exportación.",
  },
  fa: {
    loadingStatus: "در حال بارگذاری وضعیت خروجی...",
    errorLoadingStatus: "بارگذاری وضعیت خروجی ناموفق بود",
    processingMessage:
      "خروجی شما در حال پردازش است. این صفحه به‌طور خودکار به‌روزرسانی خواهد شد.",
    failedMessage:
      "خروجی ناموفق بود. می‌توانید از صفحهٔ تاریخچه خروجی تازه‌ای درخواست دهید.",
    cancelledMessage:
      "این خروجی لغو شد. می‌توانید از صفحهٔ تاریخچه خروجی تازه‌ای درخواست دهید.",
    expiredMessage: "این خروجی دیگر در دسترس نیست.",
    unavailableSince: "تاریخ پایان دسترسی",
    originalError: "خطای اصلی",
    originalCancellation: "دلیل لغو",
    requestNewExport: "درخواست خروجی جدید",
    download: "دانلود",
    downloadExpired: "مهلت استفاده از پیوند دانلود تمام شده است",
    exportId: "شناسه خروجی",
    status: "وضعیت",
    status_processing: "در حال پردازش",
    status_completed: "تکمیل شده",
    status_failed: "ناموفق",
    status_cancelled: "لغو شده",
    status_expired: "منقضی شده",
    createdAt: "ایجاد شده در",
    fileSize: "حجم",
    deleteExport: "حذف خروجی",
    deleteConfirmTitle: "حذف خروجی",
    deleteConfirmMessage:
      "آیا مطمئن هستید که می‌خواهید این خروجی را حذف کنید؟ این عمل قابل بازگشت نیست.",
    deleteSuccess: "خروجی با موفقیت حذف شد",
    deleteError: "حذف خروجی ناموفق بود",
    failureReasonProcessingError: "خطایی در پردازش رخ داد",
    failureReasonTimeout: "مهلت انجام عملیات به پایان رسید",
    failureReasonSnapshotDeleted: "گزارش این خروجی دیگر در دسترس نیست.",
    failureReasonSnapshotIncomplete:
      "همهٔ داده‌های لازم برای این خروجی در گزارش ذخیره نشده است.",
  },
  fr: {
    loadingStatus: "Chargement de l’état de l’export...",
    errorLoadingStatus: "Échec du chargement de l’état de l’export",
    processingMessage:
      "Votre export est en cours de traitement. Cette page se mettra à jour automatiquement.",
    failedMessage:
      "L’export a échoué. Veuillez demander un nouvel export depuis l’historique.",
    cancelledMessage:
      "Cet export a été annulé. Veuillez demander un nouvel export depuis l’historique.",
    expiredMessage: "Cet export n’est plus disponible.",
    unavailableSince: "Indisponible depuis",
    originalError: "Erreur d'origine",
    originalCancellation: "Motif de l’annulation",
    requestNewExport: "Demander un nouvel export",
    download: "Télécharger",
    downloadExpired: "Lien de téléchargement expiré",
    exportId: "Identifiant de l’export",
    status: "Statut",
    status_processing: "En cours",
    status_completed: "Terminé",
    status_failed: "Échoué",
    status_cancelled: "Annulé",
    status_expired: "Expiré",
    createdAt: "Créé le",
    fileSize: "Taille",
    deleteExport: "Supprimer l’export",
    deleteConfirmTitle: "Supprimer l’export",
    deleteConfirmMessage:
      "Êtes-vous sûr de vouloir supprimer cet export ? Cette action ne peut pas être annulée.",
    deleteSuccess: "Export supprimé avec succès",
    deleteError: "Échec de la suppression de l’export",
    failureReasonProcessingError: "Une erreur de traitement s'est produite",
    failureReasonTimeout: "L'opération a expiré",
    failureReasonSnapshotDeleted:
      "Le rapport demandé pour cet export n’est plus disponible.",
    failureReasonSnapshotIncomplete:
      "Ce rapport n’a pas conservé toutes les données nécessaires à cet export.",
  },
  "zh-Hans": {
    loadingStatus: "正在加载导出状态...",
    errorLoadingStatus: "加载导出状态失败",
    processingMessage: "您的导出正在处理中。此页面将自动更新。",
    failedMessage: "导出失败。请返回导出记录页面重新导出。",
    cancelledMessage: "此导出已被取消。请返回导出记录页面重新导出。",
    expiredMessage: "此导出文件已不可用。",
    unavailableSince: "停止提供时间",
    originalError: "原始错误",
    originalCancellation: "取消原因",
    requestNewExport: "再次导出",
    download: "下载",
    downloadExpired: "下载链接已过期",
    exportId: "导出ID",
    status: "状态",
    status_processing: "处理中",
    status_completed: "已完成",
    status_failed: "失败",
    status_cancelled: "已取消",
    status_expired: "已过期",
    createdAt: "创建于",
    fileSize: "大小",
    deleteExport: "删除导出",
    deleteConfirmTitle: "删除导出",
    deleteConfirmMessage: "您确定要删除此导出吗？此操作无法撤销。",
    deleteSuccess: "导出删除成功",
    deleteError: "删除导出失败",
    failureReasonProcessingError: "处理时发生错误",
    failureReasonTimeout: "操作超时",
    failureReasonSnapshotDeleted: "此次导出所用的报告已不可用。",
    failureReasonSnapshotIncomplete: "此报告未保留此次导出所需的全部数据。",
  },
  "zh-Hant": {
    loadingStatus: "正在載入匯出狀態...",
    errorLoadingStatus: "載入匯出狀態失敗",
    processingMessage: "您的匯出正在處理中。此頁面將自動更新。",
    failedMessage: "匯出失敗。請返回匯出紀錄頁面重新匯出。",
    cancelledMessage: "此匯出已被取消。請返回匯出紀錄頁面重新匯出。",
    expiredMessage: "此匯出檔案已無法使用。",
    unavailableSince: "停止提供時間",
    originalError: "原始錯誤",
    originalCancellation: "取消原因",
    requestNewExport: "再次匯出",
    download: "下載",
    downloadExpired: "下載連結已失效",
    exportId: "匯出ID",
    status: "狀態",
    status_processing: "處理中",
    status_completed: "已完成",
    status_failed: "失敗",
    status_cancelled: "已取消",
    status_expired: "已過期",
    createdAt: "建立於",
    fileSize: "大小",
    deleteExport: "刪除匯出",
    deleteConfirmTitle: "刪除匯出",
    deleteConfirmMessage: "您確定要刪除此匯出嗎？此操作無法撤銷。",
    deleteSuccess: "匯出刪除成功",
    deleteError: "刪除匯出失敗",
    failureReasonProcessingError: "處理時發生錯誤",
    failureReasonTimeout: "操作逾時",
    failureReasonSnapshotDeleted: "此次匯出所用的報告已無法使用。",
    failureReasonSnapshotIncomplete: "此報告未保留此次匯出所需的全部資料。",
  },
  he: {
    loadingStatus: "מצב הייצוא נטען…",
    errorLoadingStatus: "טעינת סטטוס הייצוא נכשלה",
    processingMessage: "קובץ הייצוא שלכם בהכנה. דף זה יתעדכן אוטומטית.",
    failedMessage: "הייצוא נכשל. ניתן לבקש ייצוא חדש מדף ההיסטוריה.",
    cancelledMessage: "ייצוא זה בוטל. ניתן לבקש ייצוא חדש מדף ההיסטוריה.",
    expiredMessage: "קובץ הייצוא הזה אינו זמין עוד.",
    unavailableSince: "לא זמין מתאריך",
    originalError: "שגיאה מקורית",
    originalCancellation: "סיבת הביטול",
    requestNewExport: "בקשת ייצוא חדש",
    download: "הורדה",
    downloadExpired: "פג תוקף הקישור להורדה",
    exportId: "מזהה ייצוא",
    status: "סטטוס",
    status_processing: "בעיבוד",
    status_completed: "הושלם",
    status_failed: "נכשל",
    status_cancelled: "בוטל",
    status_expired: "פג תוקף",
    createdAt: "נוצר ב",
    fileSize: "גודל",
    deleteExport: "מחיקת ייצוא",
    deleteConfirmTitle: "מחיקת ייצוא",
    deleteConfirmMessage: "האם ברצונכם למחוק ייצוא זה? לא ניתן לבטל פעולה זו.",
    deleteSuccess: "הייצוא נמחק בהצלחה",
    deleteError: "מחיקת הייצוא נכשלה",
    failureReasonProcessingError: "אירעה שגיאת עיבוד",
    failureReasonTimeout: "הפעולה חרגה מהזמן המוקצב",
    failureReasonSnapshotDeleted: "הדוח לייצוא הזה כבר אינו זמין.",
    failureReasonSnapshotIncomplete:
      "לא כל הנתונים הדרושים לייצוא נשמרו בדוח הזה.",
  },
  ja: {
    loadingStatus: "エクスポートの状況を読み込んでいます...",
    errorLoadingStatus: "エクスポートの状況の読み込みに失敗しました",
    processingMessage:
      "エクスポートが処理されています。このページは自動的に更新されます。",
    failedMessage:
      "エクスポートが失敗しました。エクスポート履歴ページに戻り、新しいエクスポートを作成してください。",
    cancelledMessage:
      "このエクスポートはキャンセルされました。エクスポート履歴ページに戻り、新しいエクスポートを作成してください。",
    expiredMessage: "このエクスポートは利用できなくなりました。",
    unavailableSince: "利用終了日時",
    originalError: "元のエラー",
    originalCancellation: "キャンセル理由",
    requestNewExport: "新しいエクスポートを作成",
    download: "ダウンロード",
    downloadExpired: "ダウンロードリンクの有効期限切れ",
    exportId: "エクスポートID",
    status: "ステータス",
    status_processing: "処理中",
    status_completed: "完了",
    status_failed: "失敗",
    status_cancelled: "キャンセル",
    status_expired: "期限切れ",
    createdAt: "作成日",
    fileSize: "サイズ",
    deleteExport: "エクスポートを削除",
    deleteConfirmTitle: "エクスポートを削除",
    deleteConfirmMessage:
      "このエクスポートを削除してもよろしいですか？この操作は元に戻せません。",
    deleteSuccess: "エクスポートが正常に削除されました",
    deleteError: "エクスポートの削除に失敗しました",
    failureReasonProcessingError: "処理中にエラーが発生しました",
    failureReasonTimeout: "操作がタイムアウトしました",
    failureReasonSnapshotDeleted:
      "エクスポート対象のレポートは利用できなくなりました。",
    failureReasonSnapshotIncomplete:
      "このレポートにはエクスポートに必要なデータがすべては保存されていません。",
  },
  ky: {
    loadingStatus: "Экспорттун абалы жүктөлүүдө...",
    errorLoadingStatus: "Экспорттун абалын жүктөө ишке ашкан жок",
    processingMessage:
      "Экспортуңуз иштетилүүдө. Бул барак автоматтык түрдө жаңыланат.",
    failedMessage:
      "Экспорт ишке ашкан жок. Тарых барагына кайтып, жаңы экспорт сурай аласыз.",
    cancelledMessage:
      "Бул экспорт жокко чыгарылды. Тарых барагына кайтып, жаңы экспорт сурай аласыз.",
    expiredMessage: "Бул экспорт мындан ары жеткиликтүү эмес.",
    unavailableSince: "Жеткиликтүүлүк аяктаган күн",
    originalError: "Баштапкы ката",
    originalCancellation: "Жокко чыгаруу себеби",
    requestNewExport: "Жаңы экспорт суроо",
    download: "Жүктөп алуу",
    downloadExpired: "Жүктөп алуу шилтемесинин мөөнөтү бүттү",
    exportId: "Экспорттун ID номери",
    status: "Абал",
    status_processing: "Иштетилүүдө",
    status_completed: "Аяктады",
    status_failed: "Ишке ашкан жок",
    status_cancelled: "Жокко чыгарылды",
    status_expired: "Мөөнөтү өттү",
    createdAt: "Түзүлгөн күн",
    fileSize: "Көлөмү",
    deleteExport: "Экспортту жок кылуу",
    deleteConfirmTitle: "Экспортту жок кылуу",
    deleteConfirmMessage:
      "Бул экспортту жок кылгыңыз келгени аныкбы? Бул аракетти кайтаруу мүмкүн эмес.",
    deleteSuccess: "Экспорт ийгиликтүү жок кылынды",
    deleteError: "Экспортту жок кылуу ишке ашкан жок",
    failureReasonProcessingError: "Иштетүүдө ката кетти",
    failureReasonTimeout: "Операция убактысы бүттү",
    failureReasonSnapshotDeleted:
      "Бул экспорт үчүн отчёт эми жеткиликтүү эмес.",
    failureReasonSnapshotIncomplete:
      "Бул отчётто экспорт үчүн зарыл болгон маалыматтардын баары сакталган эмес.",
  },
  ru: {
    loadingStatus: "Загрузка статуса экспорта...",
    errorLoadingStatus: "Не удалось загрузить статус экспорта",
    processingMessage:
      "Ваш экспорт обрабатывается. Страница обновится автоматически.",
    failedMessage:
      "Экспорт не удался. Вы можете запросить новый экспорт на странице истории.",
    cancelledMessage:
      "Этот экспорт был отменён. Вы можете запросить новый экспорт на странице истории.",
    expiredMessage: "Эта выгрузка больше недоступна.",
    unavailableSince: "Недоступна с",
    originalError: "Исходная ошибка",
    originalCancellation: "Причина отмены",
    requestNewExport: "Запросить новый экспорт",
    download: "Скачать",
    downloadExpired: "Срок действия ссылки истёк",
    exportId: "ID экспорта",
    status: "Статус",
    status_processing: "Обработка",
    status_completed: "Завершено",
    status_failed: "Ошибка",
    status_cancelled: "Отменено",
    status_expired: "Срок истёк",
    createdAt: "Дата создания",
    fileSize: "Размер",
    deleteExport: "Удалить экспорт",
    deleteConfirmTitle: "Удалить экспорт",
    deleteConfirmMessage:
      "Вы уверены, что хотите удалить этот экспорт? Это действие нельзя отменить.",
    deleteSuccess: "Экспорт успешно удалён",
    deleteError: "Не удалось удалить экспорт",
    failureReasonProcessingError: "Произошла ошибка обработки",
    failureReasonTimeout: "Время операции истекло",
    failureReasonSnapshotDeleted: "Отчёт для этого экспорта больше недоступен.",
    failureReasonSnapshotIncomplete:
      "В этом отчёте сохранились не все данные, необходимые для экспорта.",
  },
};
