import type { SupportedDisplayLanguageCodes } from "src/shared/languages";

export interface AdministratorProjectApiTranslations {
  createdProject: string;
  failedToCreateProject: string;
  failedToFetchProjects: string;
  updatedProject: string;
  failedToUpdateProject: string;
  updatedProjectSlug: string;
  failedToUpdateProjectSlug: string;
  projectNotFound: string;
  projectChanged: string;
  unknownOrganizationSlug: string;
  organizationNotListed: string;
  projectSlugAlreadyExists: string;
  projectConflict: string;
  dynamicTranslationEntitlementRequired: string;
}

const en: AdministratorProjectApiTranslations = {
  createdProject: "Created project",
  failedToCreateProject: "Failed to create project",
  failedToFetchProjects: "Failed to fetch projects",
  updatedProject: "Updated project",
  failedToUpdateProject: "Failed to update project",
  updatedProjectSlug: "Updated project slug",
  failedToUpdateProjectSlug: "Failed to update project slug",
  projectNotFound: "Project not found",
  projectChanged:
    "The project changed. Copy your edits, then reload to review the latest version.",
  unknownOrganizationSlug: "Unknown organization slug: {organizationSlugs}",
  organizationNotListed: "Organization must be listed: {organizationSlugs}",
  projectSlugAlreadyExists: "A project with this slug already exists",
  projectConflict: "Project data conflicts with an existing record",
  dynamicTranslationEntitlementRequired:
    "At least one project owner organization must have the dynamic translation entitlement",
};

const ar: AdministratorProjectApiTranslations = {
  createdProject: "تم إنشاء المشروع",
  failedToCreateProject: "فشل إنشاء المشروع",
  failedToFetchProjects: "فشل جلب المشاريع",
  updatedProject: "تم تحديث المشروع",
  failedToUpdateProject: "فشل تحديث المشروع",
  updatedProjectSlug: "تم تحديث المعرّف المختصر للمشروع",
  failedToUpdateProjectSlug: "فشل تحديث المعرّف المختصر للمشروع",
  projectNotFound: "لم يتم العثور على المشروع",
  projectChanged:
    "تغيّر المشروع. انسخ تعديلاتك ثم أعد تحميل الصفحة لمراجعة أحدث نسخة.",
  unknownOrganizationSlug: "معرّف مختصر غير معروف للمؤسسة: {organizationSlugs}",
  organizationNotListed: "يجب أن تكون المؤسسة مدرجة: {organizationSlugs}",
  projectSlugAlreadyExists: "يوجد مشروع بهذا المعرّف المختصر بالفعل",
  projectConflict: "تتعارض بيانات المشروع مع سجل موجود",
  dynamicTranslationEntitlementRequired:
    "يجب أن تتمتع مؤسسة واحدة على الأقل من المؤسسات المالكة للمشروع بصلاحية الترجمة الديناميكية",
};

const es: AdministratorProjectApiTranslations = {
  createdProject: "Proyecto creado",
  failedToCreateProject: "No se pudo crear el proyecto",
  failedToFetchProjects: "No se pudieron obtener los proyectos",
  updatedProject: "Proyecto actualizado",
  failedToUpdateProject: "No se pudo actualizar el proyecto",
  updatedProjectSlug: "Slug del proyecto actualizado",
  failedToUpdateProjectSlug: "No se pudo actualizar el slug del proyecto",
  projectNotFound: "Proyecto no encontrado",
  projectChanged:
    "El proyecto ha cambiado. Copia tus cambios y recarga la página para revisar la última versión.",
  unknownOrganizationSlug:
    "Slug de organización desconocido: {organizationSlugs}",
  organizationNotListed:
    "La organización debe estar listada: {organizationSlugs}",
  projectSlugAlreadyExists: "Ya existe un proyecto con este slug",
  projectConflict:
    "Los datos del proyecto entran en conflicto con un registro existente",
  dynamicTranslationEntitlementRequired:
    "Al menos una organización propietaria del proyecto debe tener habilitada la traducción dinámica",
};

const fa: AdministratorProjectApiTranslations = {
  createdProject: "پروژه ایجاد شد",
  failedToCreateProject: "ایجاد پروژه ناموفق بود",
  failedToFetchProjects: "دریافت پروژه‌ها ناموفق بود",
  updatedProject: "پروژه به‌روزرسانی شد",
  failedToUpdateProject: "به‌روزرسانی پروژه ناموفق بود",
  updatedProjectSlug: "اسلاگ پروژه به‌روزرسانی شد",
  failedToUpdateProjectSlug: "به‌روزرسانی اسلاگ پروژه ناموفق بود",
  projectNotFound: "پروژه یافت نشد",
  projectChanged:
    "پروژه تغییر کرده است. ویرایش‌هایتان را کپی کنید و صفحه را دوباره بارگیری کنید تا آخرین نسخه را ببینید.",
  unknownOrganizationSlug: "اسلاگ سازمان ناشناخته است: {organizationSlugs}",
  organizationNotListed: "سازمان باید در فهرست باشد: {organizationSlugs}",
  projectSlugAlreadyExists: "پروژه‌ای با این اسلاگ از قبل وجود دارد",
  projectConflict: "داده‌های پروژه با یک رکورد موجود تداخل دارد",
  dynamicTranslationEntitlementRequired:
    "حداقل یکی از سازمان‌های مالک پروژه باید مجوز ترجمه پویا را داشته باشد",
};

const fr: AdministratorProjectApiTranslations = {
  createdProject: "Projet créé",
  failedToCreateProject: "Échec de la création du projet",
  failedToFetchProjects: "Échec de la récupération des projets",
  updatedProject: "Projet mis à jour",
  failedToUpdateProject: "Échec de la mise à jour du projet",
  updatedProjectSlug: "Slug du projet mis à jour",
  failedToUpdateProjectSlug: "Échec de la mise à jour du slug du projet",
  projectNotFound: "Projet introuvable",
  projectChanged:
    "Le projet a changé. Copiez vos modifications, puis rechargez la page pour consulter la dernière version.",
  unknownOrganizationSlug: "Slug d’organisation inconnu : {organizationSlugs}",
  organizationNotListed:
    "L’organisation doit être répertoriée : {organizationSlugs}",
  projectSlugAlreadyExists: "Un projet avec ce slug existe déjà",
  projectConflict:
    "Les données du projet sont en conflit avec un enregistrement existant",
  dynamicTranslationEntitlementRequired:
    "Au moins une organisation propriétaire du projet doit disposer du droit à la traduction dynamique",
};

const he: AdministratorProjectApiTranslations = {
  createdProject: "הפרויקט נוצר",
  failedToCreateProject: "יצירת הפרויקט נכשלה",
  failedToFetchProjects: "טעינת הפרויקטים נכשלה",
  updatedProject: "הפרויקט עודכן",
  failedToUpdateProject: "עדכון הפרויקט נכשל",
  updatedProjectSlug: "המזהה המקוצר של הפרויקט עודכן",
  failedToUpdateProjectSlug: "עדכון המזהה המקוצר של הפרויקט נכשל",
  projectNotFound: "הפרויקט לא נמצא",
  projectChanged:
    "הפרויקט השתנה. יש להעתיק את השינויים שלך ולטעון מחדש את הדף כדי לראות את הגרסה העדכנית.",
  unknownOrganizationSlug: "מזהה מקוצר לא מוכר של ארגון: {organizationSlugs}",
  organizationNotListed: "הארגון חייב להופיע ברשימה: {organizationSlugs}",
  projectSlugAlreadyExists: "כבר קיים פרויקט עם המזהה המקוצר הזה",
  projectConflict: "נתוני הפרויקט מתנגשים עם רשומה קיימת",
  dynamicTranslationEntitlementRequired:
    "לפחות אחד מהארגונים שבבעלותם הפרויקט חייב להיות זכאי לתרגום דינמי",
};

const ja: AdministratorProjectApiTranslations = {
  createdProject: "プロジェクトを作成しました",
  failedToCreateProject: "プロジェクトを作成できませんでした",
  failedToFetchProjects: "プロジェクトを取得できませんでした",
  updatedProject: "プロジェクトを更新しました",
  failedToUpdateProject: "プロジェクトを更新できませんでした",
  updatedProjectSlug: "プロジェクトのスラッグを更新しました",
  failedToUpdateProjectSlug: "プロジェクトのスラッグを更新できませんでした",
  projectNotFound: "プロジェクトが見つかりません",
  projectChanged:
    "プロジェクトが変更されました。編集内容をコピーしてからページを再読み込みし、最新版を確認してください。",
  unknownOrganizationSlug: "不明な組織スラッグ: {organizationSlugs}",
  organizationNotListed:
    "組織が一覧に掲載されている必要があります: {organizationSlugs}",
  projectSlugAlreadyExists: "このスラッグのプロジェクトはすでに存在します",
  projectConflict: "プロジェクトデータが既存のレコードと競合しています",
  dynamicTranslationEntitlementRequired:
    "プロジェクトを所有する組織のうち、少なくとも1つに動的翻訳の利用権限が必要です",
};

const ky: AdministratorProjectApiTranslations = {
  createdProject: "Долбоор түзүлдү",
  failedToCreateProject: "Долбоорду түзүү ишке ашкан жок",
  failedToFetchProjects: "Долбоорлорду алуу ишке ашкан жок",
  updatedProject: "Долбоор жаңыртылды",
  failedToUpdateProject: "Долбоорду жаңыртуу ишке ашкан жок",
  updatedProjectSlug: "Долбоордун слагы жаңыртылды",
  failedToUpdateProjectSlug: "Долбоордун слагын жаңыртуу ишке ашкан жок",
  projectNotFound: "Долбоор табылган жок",
  projectChanged:
    "Долбоор өзгөрдү. Өзгөртүүлөрүңүздү көчүрүп, акыркы нускасын көрүү үчүн баракты кайра жүктөңүз.",
  unknownOrganizationSlug: "Уюмдун белгисиз слагы: {organizationSlugs}",
  organizationNotListed: "Уюм тизмеде болушу керек: {organizationSlugs}",
  projectSlugAlreadyExists: "Мындай слагы бар долбоор мурунтан эле бар",
  projectConflict: "Долбоордун дайындары учурдагы жазууга карама-каршы келет",
  dynamicTranslationEntitlementRequired:
    "Долбоорго ээлик кылган уюмдардын жок дегенде биринде динамикалык котормого укук болушу керек",
};

const ru: AdministratorProjectApiTranslations = {
  createdProject: "Проект создан",
  failedToCreateProject: "Не удалось создать проект",
  failedToFetchProjects: "Не удалось получить проекты",
  updatedProject: "Проект обновлен",
  failedToUpdateProject: "Не удалось обновить проект",
  updatedProjectSlug: "Слаг проекта обновлен",
  failedToUpdateProjectSlug: "Не удалось обновить слаг проекта",
  projectNotFound: "Проект не найден",
  projectChanged:
    "Проект изменился. Скопируйте свои правки и перезагрузите страницу, чтобы увидеть последнюю версию.",
  unknownOrganizationSlug: "Неизвестный слаг организации: {organizationSlugs}",
  organizationNotListed:
    "Организация должна быть указана в списке: {organizationSlugs}",
  projectSlugAlreadyExists: "Проект с таким слагом уже существует",
  projectConflict: "Данные проекта конфликтуют с существующей записью",
  dynamicTranslationEntitlementRequired:
    "По крайней мере одна организация-владелец проекта должна иметь право на динамический перевод",
};

const zhHans: AdministratorProjectApiTranslations = {
  createdProject: "项目已创建",
  failedToCreateProject: "创建项目失败",
  failedToFetchProjects: "获取项目失败",
  updatedProject: "项目已更新",
  failedToUpdateProject: "更新项目失败",
  updatedProjectSlug: "项目网址别名已更新",
  failedToUpdateProjectSlug: "更新项目网址别名失败",
  projectNotFound: "未找到项目",
  projectChanged: "项目已更改。请先复制你的修改，再刷新页面查看最新版本。",
  unknownOrganizationSlug: "未知的组织网址别名：{organizationSlugs}",
  organizationNotListed: "组织必须已列出：{organizationSlugs}",
  projectSlugAlreadyExists: "已存在使用此网址别名的项目",
  projectConflict: "项目数据与现有记录冲突",
  dynamicTranslationEntitlementRequired:
    "至少一个项目所有者组织必须拥有动态翻译权限",
};

const zhHant: AdministratorProjectApiTranslations = {
  createdProject: "專案已建立",
  failedToCreateProject: "建立專案失敗",
  failedToFetchProjects: "取得專案失敗",
  updatedProject: "專案已更新",
  failedToUpdateProject: "更新專案失敗",
  updatedProjectSlug: "專案網址代稱已更新",
  failedToUpdateProjectSlug: "更新專案網址代稱失敗",
  projectNotFound: "找不到專案",
  projectChanged: "專案已變更。請先複製你的修改，再重新載入頁面查看最新版本。",
  unknownOrganizationSlug: "未知的組織網址代稱：{organizationSlugs}",
  organizationNotListed: "組織必須已列出：{organizationSlugs}",
  projectSlugAlreadyExists: "已有專案使用此網址代稱",
  projectConflict: "專案資料與現有記錄衝突",
  dynamicTranslationEntitlementRequired:
    "至少一個專案擁有者組織必須具備動態翻譯權限",
};

export const administratorProjectApiTranslations: Record<
  SupportedDisplayLanguageCodes,
  AdministratorProjectApiTranslations
> = {
  en,
  de: {
    createdProject: "Projekt erstellt",
    failedToCreateProject: "Es ist fehlgeschlagen, das Projekt zu erstellen",
    failedToFetchProjects: "Es ist fehlgeschlagen, die Projekte abzurufen",
    updatedProject: "Projekt aktualisiert",
    failedToUpdateProject:
      "Es ist fehlgeschlagen, das Projekt zu aktualisieren",
    updatedProjectSlug: "Projekt-Slug aktualisiert",
    failedToUpdateProjectSlug:
      "Es ist fehlgeschlagen, den Projekt-Slug zu aktualisieren",
    projectNotFound: "Projekt nicht gefunden",
    projectChanged:
      "Das Projekt wurde geändert. Kopiere deine Änderungen und lade die Seite neu, um die aktuelle Version zu prüfen.",
    unknownOrganizationSlug:
      "Unbekannter Organisations-Slug: {organizationSlugs}",
    organizationNotListed:
      "Die Organisation muss aufgeführt sein: {organizationSlugs}",
    projectSlugAlreadyExists: "Ein Projekt mit diesem Slug existiert bereits",
    projectConflict:
      "Die Projektdaten stehen im Konflikt mit einem bestehenden Datensatz",
    dynamicTranslationEntitlementRequired:
      "Mindestens eine Organisation des Projektbesitzers muss das Recht auf dynamische Übersetzung besitzen",
  },
  hi: {
    createdProject: "परियोजना बनाई गई",
    failedToCreateProject: "परियोजना बनाने में विफल",
    failedToFetchProjects: "परियोजनाएं प्राप्त करने में विफल",
    updatedProject: "परियोजना अपडेट हुई",
    failedToUpdateProject: "परियोजना अपडेट करने में विफल",
    updatedProjectSlug: "परियोजना स्लग अपडेट हुआ",
    failedToUpdateProjectSlug: "परियोजना स्लग अपडेट करने में विफल",
    projectNotFound: "परियोजना नहीं मिली",
    projectChanged:
      "परियोजना बदल गई है। अपने बदलाव कॉपी करें, फिर नया संस्करण देखने के लिए पेज दोबारा लोड करें।",
    unknownOrganizationSlug: "अज्ञात संगठन स्लग: {organizationSlugs}",
    organizationNotListed: "संगठन सूचीबद्ध होना चाहिए: {organizationSlugs}",
    projectSlugAlreadyExists: "इस स्लग का एक प्रोजेक्ट पहले से मौजूद है",
    projectConflict: "प्रोजेक्ट डेटा मौजूदा रिकॉर्ड से टकराता है",
    dynamicTranslationEntitlementRequired:
      "कम से कम एक प्रोजेक्ट मालिक संगठन के पास डायनामिक अनुवाद का अधिकार होना चाहिए",
  },
  ar,
  es,
  fa,
  fr,
  he,
  ja,
  ky,
  ru,
  "zh-Hans": zhHans,
  "zh-Hant": zhHant,
};
