import { type PostgresJsDatabase as PostgresDatabase } from "drizzle-orm/postgres-js";
import { config } from "@/app.js";
import {
    createConversationEmailUpdateService,
    createManagementEmailUpdateService,
} from "@/service/conversationEmailUpdate.js";
import { createConversationEmailUpdateActionService } from "@/service/conversationEmailUpdateAction.js";
import { createConversationEmailUpdateSnsIngressService } from "@/service/conversationEmailUpdateSns.js";
import {
    CONVERSATION_EMAIL_UPDATE_SIMULATOR_TOPIC_ARN,
    createConversationEmailUpdateSnsSimulator,
} from "@/runtimeProviders.js";

export function configureEmailUpdates(db: PostgresDatabase) {
    const conversationEmailUpdateOptions = {
        baseImageServiceUrl: config.IMAGES_SERVICE_BASE_URL,
        siteBaseUrl:
            config.CONVERSATION_EMAIL_UPDATE_SITE_BASE_URL ??
            (config.NODE_ENV === "production"
                ? config.SERVER_URL_PROD
                : config.NODE_ENV === "staging"
                  ? config.SERVER_URL_STAGING
                  : "http://localhost:5173"),
        managementSiteBaseUrl:
            config.CONVERSATION_EMAIL_UPDATE_MANAGEMENT_SITE_BASE_URL,
        previousSiteBaseUrl:
            config.CONVERSATION_EMAIL_UPDATE_PREVIOUS_SITE_BASE_URL,
        sendingEnabled:
            config.CONVERSATION_EMAIL_UPDATES_ENABLED &&
            !config.CONVERSATION_EMAIL_UPDATES_KILL_SWITCH,
    };
    const conversationEmailUpdateService = createConversationEmailUpdateService(
        {
            db,
            ...conversationEmailUpdateOptions,
        },
    );
    const managementEmailUpdateService = createManagementEmailUpdateService({
        db,
        service: conversationEmailUpdateService,
        sendingEnabled: conversationEmailUpdateOptions.sendingEnabled,
    });
    const conversationEmailUpdateActionService =
        createConversationEmailUpdateActionService({ db });
    const conversationEmailUpdateSnsIngressService =
        config.CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN === undefined
            ? undefined
            : createConversationEmailUpdateSnsIngressService({
                  db,
                  expectedTopicArn:
                      config.CONVERSATION_EMAIL_UPDATE_EXPECTED_SNS_TOPIC_ARN,
              });
    const conversationEmailUpdateSnsSimulator =
        config.CONVERSATION_EMAIL_UPDATE_SNS_SIMULATOR_ENABLED
            ? createConversationEmailUpdateSnsSimulator({
                  db,
                  topicArn: CONVERSATION_EMAIL_UPDATE_SIMULATOR_TOPIC_ARN,
              })
            : undefined;

    return {
        conversationEmailUpdateOptions,
        conversationEmailUpdateService,
        managementEmailUpdateService,
        conversationEmailUpdateActionService,
        conversationEmailUpdateSnsIngressService,
        conversationEmailUpdateSnsSimulator,
    };
}
