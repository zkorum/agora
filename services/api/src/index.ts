import "./shared-backend/processFailure.js";
import {
    config,
    log,
    organizationInvitationSesSettings,
    phoneCountryPolicy,
    server,
} from "@/app.js";
import { abuseReportRoutes } from "@/controller/abuseReport.js";
import { accountRoutes } from "@/controller/account.js";
import { administratorOrganizationRoutes } from "@/controller/administratorOrganization.js";
import { administratorProjectRoutes } from "@/controller/administratorProject.js";
import { authRoutes } from "@/controller/auth.js";
import { comparisonRoutes } from "@/controller/comparison.js";
import { conversationRoutes } from "@/controller/conversation.js";
import { conversationDraftRoutes } from "@/controller/conversationDraft.js";
import { conversationEmailUpdateRoutes } from "@/controller/conversationEmailUpdate.js";
import { conversationEmailUpdateActionRoutes } from "@/controller/conversationEmailUpdateAction.js";
import { conversationEmailUpdateSnsRoutes } from "@/controller/conversationEmailUpdateSns.js";
import { conversationExportRoutes } from "@/controller/conversationExport.js";
import { conversationImportRoutes } from "@/controller/conversationImport.js";
import { conversationPageRoutes } from "@/controller/conversationPage.js";
import { conversationReadRoutes } from "@/controller/conversationRead.js";
import { discoveryIndexingRoutes } from "@/controller/discoveryIndexing.js";
import { emailRecipientRoutes } from "@/controller/emailRecipient.js";
import { exploreProjectRoutes } from "@/controller/exploreProject.js";
import { gatheringRoutes } from "@/controller/gathering.js";
import { githubWebhookRoutes } from "@/controller/githubWebhook.js";
import { managementRoutes } from "@/controller/management.js";
import { createManagementAccess } from "@/controller/managementAccess.js";
import { managementEmailUpdateRoutes } from "@/controller/managementEmailUpdate.js";
import { moderationRoutes } from "@/controller/moderation.js";
import { notificationRoutes } from "@/controller/notification.js";
import { opinionRoutes } from "@/controller/opinion.js";
import { opinionAnalysisRoutes } from "@/controller/opinionAnalysis.js";
import { organizationDeletionRoutes } from "@/controller/organizationDeletion.js";
import { organizationHandleRoutes } from "@/controller/organizationHandle.js";
import { organizationInvitationEmailFeedbackRoutes } from "@/controller/organizationInvitationEmailFeedback.js";
import { organizationProfileRoutes } from "@/controller/organizationProfile.js";
import { organizationRosterRoutes } from "@/controller/organizationRoster.js";
import { participantContributionRoutes } from "@/controller/participantContribution.js";
import { participantHistoryRoutes } from "@/controller/participantHistory.js";
import { participantProjectPageRoutes } from "@/controller/participantProjectPage.js";
import { createLocalizedReader } from "@/controller/participationReader.js";
import { phoneCountryPolicyRoutes } from "@/controller/phoneCountryPolicy.js";
import { premiumRoutes } from "@/controller/premium.js";
import { prioritizationItemRoutes } from "@/controller/prioritizationItem.js";
import { projectRoutes } from "@/controller/project.js";
import { projectAttributionRoutes } from "@/controller/projectAttribution.js";
import { projectBannerRoutes } from "@/controller/projectBanner.js";
import { projectDocumentRoutes } from "@/controller/projectDocument.js";
import { projectDocumentAccessRoutes } from "@/controller/projectDocumentAccess.js";
import { projectManagementRoutes } from "@/controller/projectManagement.js";
import { projectManagementOverviewRoutes } from "@/controller/projectManagementOverview.js";
import { projectOwnershipRoutes } from "@/controller/projectOwnership.js";
import { projectUpdateRoutes } from "@/controller/projectUpdate.js";
import { publishedContentRoutes } from "@/controller/publishedContent.js";
import { qvRoutes } from "@/controller/qv.js";
import { realtimeRoutes } from "@/controller/realtime.js";
import { createRequestAuthentication } from "@/controller/requestAuthentication.js";
import { seedSuggestionRoutes } from "@/controller/seedSuggestion.js";
import { readAiUsage } from "@/service/aiBudget.js";
import { surveyRoutes } from "@/controller/survey.js";
import { translationRoutes } from "@/controller/translation.js";
import { userRoutes } from "@/controller/user.js";
import { voteRoutes } from "@/controller/vote.js";
import { conversationEmailUpdateSimulatorRateLimitKey } from "@/runtimeProviders.js";
import { updateProjectAndScheduleTranslations } from "@/service/administrator/project.js";
import { createComparisonGitHubAccess } from "@/service/comparisonGitHubAccess.js";
import { createConversationDraftService } from "@/service/conversationDraft.js";
import { createConversationImportService } from "@/service/conversationImport/request.js";
import {
    isConversationIndexable,
    isProjectIndexable,
} from "@/service/conversationIndexing.js";
import { createConversationWriteService } from "@/service/conversationWrite.js";
import { checkInvitationEmailDeliverability } from "@/service/emailVerification.js";
import { createManagedMedia } from "@/service/managedMedia.js";
import { createOrganizationDeletion } from "@/service/organizationDeletion.js";
import { createOrganizationProfileEditor } from "@/service/organizationProfile.js";
import { createProjectAttributionEditor } from "@/service/projectAttributions.js";
import { createProjectBannerEditor } from "@/service/projectBanner.js";
import { accessProjectDocument } from "@/service/projectDocument.js";
import { createProjectWriteService } from "@/service/projectWrite.js";
import {
    createMappingDraftSeedSuggestionService,
    createPublishedMappingSeedSuggestionService,
} from "@/service/seedSuggestionService.js";
import { createDb } from "@/shared-backend/db.js";
import { MAPPING_GENERATION_TURNSTILE_ACTION } from "@/shared/types/turnstile.js";
import { normalizeEmail } from "@/shared/types/zod-email.js";
import { startBackgroundServices } from "@/startup/background.js";
import { configureEmailUpdates } from "@/startup/emailUpdates.js";
import { configureHttp } from "@/startup/http.js";
import { listen } from "@/startup/listen.js";
import { configurePhone } from "@/startup/phone.js";
import {
    configureSeedSuggestions,
    configuredTurnstile,
    loadGoogleCredentials,
} from "@/startup/providers.js";
import { connectQueue } from "@/startup/queue.js";
import { configureStorage } from "@/startup/storage.js";
import { configureTranslation } from "@/startup/translation.js";
import axios from "axios";

await configureHttp(server);
const db = await createDb({
    config,
    log,
    logQueries: config.API_LOG_SQL_QUERIES,
});

await configureStorage({ server, db });
const googleCloudCredentials = await loadGoogleCredentials();
const { queueValkeyRef, replayGuard } = await connectQueue(server);
const { seedSuggestionService, seedSuggestionsEnabled } =
    await configureSeedSuggestions({ server, db, queueValkeyRef });
const {
    readerTranslation,
    surveyPresentation,
    enqueueTranslationWork,
    getDisplayContentPreferencesForConversation,
    getContentDisplayLanguagePreferences,
} = configureTranslation({ server, db, valkeyRef: queueValkeyRef });
const { voteBuffer, importBuffer, realtimeSSEManager } =
    await startBackgroundServices({ server, db, queueValkeyRef });

const SERVER_URL =
    config.NODE_ENV === "production"
        ? config.SERVER_URL_PROD
        : config.NODE_ENV === "staging"
          ? config.SERVER_URL_STAGING
          : config.SERVER_URL_DEV;

const SERVER_DID =
    config.NODE_ENV === "production"
        ? config.SERVER_DID_PROD
        : config.NODE_ENV === "staging"
          ? config.SERVER_DID_STAGING
          : config.SERVER_DID_DEV;

const auth = createRequestAuthentication({
    db,
    replayGuard,
    serverUrl: SERVER_URL,
    audience: SERVER_DID,
});
const localizedReader = createLocalizedReader({
    auth,
    getContentDisplayLanguagePreferences,
});
const {
    requireOrganizationAccess,
    requireProjectAccess,
    requireSiteOrgAdmin,
    refuseUnreviewedDeletion,
} = createManagementAccess({ db, auth });
const phone = configurePhone({ db, server });
const speciallyAuthorizedEmails = new Set(
    config.NODE_ENV !== "production" && config.SPECIALLY_AUTHORIZED_EMAILS
        ? config.SPECIALLY_AUTHORIZED_EMAILS.replace(/\s/g, "")
              .split(",")
              .map(normalizeEmail)
        : [],
);
const axiosReacher =
    config.REACHER_BASE_URL === undefined
        ? undefined
        : axios.create({ baseURL: config.REACHER_BASE_URL });

const {
    conversationEmailUpdateOptions,
    conversationEmailUpdateService,
    managementEmailUpdateService,
    conversationEmailUpdateActionService,
    conversationEmailUpdateSnsIngressService,
    conversationEmailUpdateSnsSimulator,
} = configureEmailUpdates(db);
const {
    assertComparisonGitHubAllowed,
    assertComparisonGitHubAllowedForConversation,
} = createComparisonGitHubAccess({
    db,
    isOrgOnly: config.IS_MAXDIFF_GITHUB_ORG_ONLY,
    allowedOrgs: config.MAXDIFF_GITHUB_ALLOWED_ORGS,
    allowedUsers: config.MAXDIFF_GITHUB_ALLOWED_USERS,
});

const conversationWriteService = createConversationWriteService({
    db,
    googleCloudCredentials,
    valkeyRef: queueValkeyRef,
    realtimeSSEManager,
    voteBuffer,
    assertComparisonGitHubAllowed,
    enqueueTranslationWork,
});
const conversationDraftService = createConversationDraftService({
    db,
    verifyGenerationChallenge: configuredTurnstile(
        MAPPING_GENERATION_TURNSTILE_ACTION,
    )?.verify,
    seedSuggestionsEnabled,
    gatheringToPolisConfig: config.GATHERING_TO_POLIS_ENABLED
        ? {
              provider: config.GATHERING_TO_POLIS_PROVIDER,
              model: config.AI_SUGGESTIONS_BEDROCK_MODEL_ID,
              checkModel: config.GATHERING_TO_POLIS_CHECK_MODEL,
          }
        : undefined,
    createConversation: conversationWriteService.create,
});

const media = createManagedMedia({
    db,
    settings: config.MANAGED_MEDIA_S3_BUCKET
        ? {
              bucketName: config.MANAGED_MEDIA_S3_BUCKET,
              region: config.MANAGED_MEDIA_S3_REGION,
          }
        : undefined,
});

const apiPrefix = "/api/v1";
const api = { prefix: apiPrefix, db, auth };
const conversation = { prefix: `${apiPrefix}/conversation`, db, auth };
const images = {
    baseImageServiceUrl: config.IMAGES_SERVICE_BASE_URL,
    mediaOrigin: SERVER_URL,
};
const projectWrite = createProjectWriteService({
    db,
    googleCloudCredentials,
    enqueueTranslationWork,
});

// Accounts and sessions
server.register(phoneCountryPolicyRoutes, {
    prefix: `${apiPrefix}/auth`,
    // Existing login codes remain verifiable when sending capacity is exhausted.
    getPolicy: async () => ({
        mode: (await phone.getEffectivePhoneAuth({ forVerification: true }))
            .mode,
        countryPolicy: phoneCountryPolicy,
    }),
});
server.register(authRoutes, {
    ...api,
    queueValkeyRef,
    sessionLifetimeDays: config.SESSION_LIFETIME_DAYS,
    maxAttempt: config.EMAIL_OTP_MAX_ATTEMPT_AMOUNT,
    phone,
    email: {
        axiosReacher,
        minutesBeforeEmailCodeExpiry: config.MINUTES_BEFORE_EMAIL_OTP_EXPIRY,
        throttleEmailSecondsInterval: config.THROTTLE_EMAIL_SECONDS_INTERVAL,
        doUseTestCode: (email) =>
            speciallyAuthorizedEmails.has(normalizeEmail(email)),
        testCode: config.TEST_CODE,
    },
    axiosVerificatorSvc: axios.create({
        baseURL: config.VERIFICATOR_SVC_BASE_URL,
    }),
    baseEventId: config.BASE_EVENT_ID,
});
server.register(accountRoutes, api);
server.register(userRoutes, {
    prefix: `${apiPrefix}/user`,
    db,
    auth,
    baseImageServiceUrl: images.baseImageServiceUrl,
});
server.register(notificationRoutes, {
    prefix: `${apiPrefix}/notification`,
    db,
    auth,
});
server.register(participantHistoryRoutes, {
    prefix: `${apiPrefix}/participant/history`,
    db,
    auth,
    queueValkeyRef,
});
server.register(emailRecipientRoutes, {
    ...api,
    sendingEnabled: conversationEmailUpdateOptions.sendingEnabled,
});

// Reading and participation
server.register(realtimeRoutes, {
    ...api,
    streams: realtimeSSEManager,
});
server.register(translationRoutes, {
    prefix: apiPrefix,
    service: readerTranslation,
    authenticate: (request) =>
        auth.readDevice({ request, refreshSession: false }),
});
server.register(discoveryIndexingRoutes, {
    prefix: apiPrefix,
    isConversationIndexable: (request) =>
        isConversationIndexable({ db, ...request }),
    isProjectIndexable: (request) => isProjectIndexable({ db, ...request }),
});
server.register(exploreProjectRoutes, {
    prefix: `${apiPrefix}/explore/projects`,
    db,
    ...images,
});
server.register(participantProjectPageRoutes, {
    prefix: `${apiPrefix}/project/participant/page`,
    db,
    auth,
    ...images,
});
server.register(conversationPageRoutes, conversation);
server.register(conversationReadRoutes, {
    ...conversation,
    baseImageServiceUrl: images.baseImageServiceUrl,
    getContentDisplayLanguagePreferences,
});
server.register(participantContributionRoutes, {
    ...conversation,
    queueValkeyRef,
    voteBuffer,
});
server.register(opinionRoutes, {
    ...api,
    voteBuffer,
    googleCloudCredentials,
    realtimeSSEManager,
    enqueueTranslationWork,
    getContentDisplayLanguagePreferences,
    getDisplayContentPreferencesForConversation,
});
server.register(voteRoutes, {
    ...api,
    voteBuffer,
    queueValkeyRef,
});
server.register(moderationRoutes, {
    ...api,
    voteBuffer,
    queueValkeyRef,
    realtimeSSEManager,
});
server.register(abuseReportRoutes, {
    ...api,
    ...images,
});

// Activities and results
server.register(opinionAnalysisRoutes, {
    ...api,
    getDisplayContentPreferencesForConversation,
});
server.register(gatheringRoutes, {
    ...api,
    localizedReader,
});
server.register(comparisonRoutes, {
    ...api,
    ...images,
    queueValkeyRef,
    performanceEnabled: config.API_RANKING_PERFORMANCE_ENABLED,
    githubAccessToken: config.GITHUB_ACCESS_TOKEN,
    assertComparisonGitHubAllowedForConversation,
    getDisplayContentPreferencesForConversation,
});
server.register(qvRoutes, {
    ...api,
    voteBuffer,
    getDisplayContentPreferencesForConversation,
    localizedReader,
    getContentDisplayLanguagePreferences,
});
server.register(prioritizationItemRoutes, {
    ...api,
    queueValkeyRef,
    googleCloudCredentials,
});
server.register(surveyRoutes, {
    ...api,
    enqueueTranslationWork,
    queueValkeyRef,
    googleCloudCredentials,
    conversationEmailUpdateService,
    conversationEmailUpdateOptions,
    surveyPresentation,
});

// Conversation management
server.register(conversationDraftRoutes, {
    prefix: `${apiPrefix}/conversation/draft`,
    service: conversationDraftService,
    auth,
    baseImageServiceUrl: images.baseImageServiceUrl,
});
server.register(conversationRoutes, {
    ...conversation,
    refuseUnreviewedDeletion,
    conversationWriteService,
    baseImageServiceUrl: images.baseImageServiceUrl,
    queueValkeyRef,
    voteBuffer,
});
server.register(conversationImportRoutes, {
    ...conversation,
    submitImport:
        config.IMPORT_BUFFER_MAX_BATCH_SIZE === 0
            ? undefined
            : createConversationImportService({
                  db,
                  importBuffer,
                  realtimeSSEManager,
                  access: {
                      isOrgOnly: config.IS_ORG_IMPORT_ONLY,
                      allowedOrgs: config.IMPORT_ALLOWED_ORGS,
                      allowedUsers: config.IMPORT_ALLOWED_USERS,
                  },
              }),
});
server.register(conversationExportRoutes, {
    prefix: `${apiPrefix}/conversation/export`,
    db,
    auth,
    enabled: config.EXPORT_CONVOS_ENABLED,
    cooldownSeconds: config.EXPORT_CONVOS_COOLDOWN_SECONDS,
});
server.register(seedSuggestionRoutes, {
    prefix: `${apiPrefix}/conversation`,
    auth,
    usageFor: (userId) =>
        readAiUsage({
            database: db,
            userId,
            provider: config.GATHERING_TO_POLIS_ENABLED
                ? config.GATHERING_TO_POLIS_PROVIDER
                : config.AI_SUGGESTIONS_SOURCE,
        }),
    published: createPublishedMappingSeedSuggestionService({
        db,
        suggestions: seedSuggestionService,
    }),
    draft: createMappingDraftSeedSuggestionService({
        drafts: conversationDraftService,
        suggestions: seedSuggestionService,
    }),
    legacy: seedSuggestionsEnabled ? seedSuggestionService : undefined,
});
server.register(publishedContentRoutes, {
    prefix: `${apiPrefix}/conversation/management`,
    auth,
    service: conversationWriteService,
});

// Projects and organizations
server.register(managementRoutes, api);
server.register(projectRoutes, {
    prefix: `${apiPrefix}/project`,
    db,
    auth,
    ...images,
});
server.register(projectManagementRoutes, {
    prefix: `${apiPrefix}/project/management`,
    db,
    auth,
    ...images,
    discard: conversationDraftService.discard,
    projectWrite,
});
server.register(projectManagementOverviewRoutes, {
    ...api,
    saveSettings: conversationWriteService.saveSettings,
    seedSuggestionsEnabled,
    getContentDisplayLanguagePreferences,
});
server.register(projectDocumentAccessRoutes, {
    prefix: `${apiPrefix}/project/document`,
    auth,
    access: (input) => accessProjectDocument({ db, ...input }),
});
server.register(projectAttributionRoutes, {
    prefix: `${apiPrefix}/project/management/attributions`,
    auth,
    editor: createProjectAttributionEditor({
        db,
        media,
        ...images,
    }),
});
server.register(projectBannerRoutes, {
    prefix: `${apiPrefix}/project/management/banner`,
    auth,
    editor: createProjectBannerEditor({
        db,
        media,
        ...images,
    }),
});
const checkInvitationDeliverability =
    axiosReacher === undefined
        ? undefined
        : async (email: string) =>
              await checkInvitationEmailDeliverability({ axiosReacher, email });
server.register(projectOwnershipRoutes, {
    prefix: `${apiPrefix}/project/management/ownership`,
    db,
    auth,
    ...images,
    checkInvitationDeliverability,
});
server.register(organizationHandleRoutes, {
    prefix: `${apiPrefix}/organization`,
    db,
    auth,
    ...images,
});
server.register(organizationProfileRoutes, {
    prefix: apiPrefix,
    media,
    auth,
    editor: createOrganizationProfileEditor({
        db,
        media,
        origin: SERVER_URL,
        baseImageServiceUrl: images.baseImageServiceUrl,
    }),
});
server.register(organizationRosterRoutes, {
    prefix: `${apiPrefix}/organization`,
    db,
    auth,
    ...images,
    checkInvitationDeliverability,
});
server.register(organizationDeletionRoutes, {
    prefix: `${apiPrefix}/organization/deletion`,
    auth,
    deletion: createOrganizationDeletion({
        db,
        signingKey: config.ORGANIZATION_DELETION_SIGNING_KEY,
    }),
});

// Administration
server.register(premiumRoutes, {
    ...api,
    requireSiteOrgAdmin,
});
server.register(administratorOrganizationRoutes, {
    prefix: `${apiPrefix}/administrator/organization`,
    db,
    auth,
    requireOrganizationAccess,
    requireSiteOrgAdmin,
    refuseUnreviewedDeletion,
    baseImageServiceUrl: images.baseImageServiceUrl,
});
server.register(administratorProjectRoutes, {
    prefix: `${apiPrefix}/administrator/project`,
    db,
    auth,
    requireProjectAccess,
    requireSiteOrgAdmin,
    refuseUnreviewedDeletion,
    projectWrite,
});
server.register(projectUpdateRoutes, {
    prefix: `${apiPrefix}/administrator/project`,
    requireProjectAccess,
    update: ({ data, userId }) =>
        updateProjectAndScheduleTranslations({
            db,
            userId,
            data,
            googleCloudCredentials,
            enqueueTranslationWork,
        }),
});
server.register(projectDocumentRoutes, {
    prefix: `${apiPrefix}/administrator/project/document`,
    db,
    auth,
});

// Email updates and webhooks
server.register(conversationEmailUpdateRoutes, {
    ...api,
    service: conversationEmailUpdateService,
    emailUpdateOptions: conversationEmailUpdateOptions,
    devPreviewsEnabled:
        config.NODE_ENV === "development" && config.MODE !== "test",
});
server.register(managementEmailUpdateRoutes, {
    prefix: `${apiPrefix}/project/manage/email-update`,
    auth,
    service: managementEmailUpdateService,
});
server.register(conversationEmailUpdateActionRoutes, {
    prefix: `${apiPrefix}/conversation/email-update/action`,
    service: conversationEmailUpdateActionService,
});
server.register(conversationEmailUpdateSnsRoutes, {
    prefix: apiPrefix,
    ingress: conversationEmailUpdateSnsIngressService,
    simulator: conversationEmailUpdateSnsSimulator,
    isSimulatorEnabled: () =>
        config.NODE_ENV === "development" &&
        config.CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED,
    simulatorRateLimitKey: conversationEmailUpdateSimulatorRateLimitKey,
    requireSiteOrgAdmin,
});
if (organizationInvitationSesSettings !== undefined) {
    server.register(organizationInvitationEmailFeedbackRoutes, {
        prefix: apiPrefix,
        db,
        settings: organizationInvitationSesSettings,
    });
}
server.register(githubWebhookRoutes, {
    prefix: apiPrefix,
    db,
    queueValkeyRef,
    secret: config.GITHUB_WEBHOOK_SECRET,
});

await listen(server);
