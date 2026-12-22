import type {
  SupportedDisplayLanguageCodes,
  SupportedSpokenLanguageCodes,
} from "../../../../shared/src/languages.js";
import { isUncertainWrite } from "./api-request-error.js";
import { boundedRead } from "./create-api-client.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1AccountGenerateUnusedRandomUsername,
  postApiV1AccountUsernameChange,
  postApiV1UserLanguagePreferencesGet,
  postApiV1UserLanguagePreferencesUpdate,
  postApiV1UserProfileGet,
} from "./generated/sdk.gen.js";
import type { PostApiV1AccountUsernameChangeData } from "./generated/types.gen.js";
import { readDeviceLoginStatus } from "./read-device-login-status.js";
import { SessionChangedError } from "./session-changed-error.js";

export async function changeSettingsUsername({
  client,
  signal,
  body,
}: {
  client: Client;
  signal: AbortSignal;
  body: PostApiV1AccountUsernameChangeData["body"];
}) {
  try {
    return (
      await postApiV1AccountUsernameChange({
        client,
        signal,
        body,
        throwOnError: true,
      })
    ).data.outcome;
  } catch (error) {
    if (signal.aborted || !isUncertainWrite(error)) throw error;
    return "unconfirmed";
  }
}

export async function readProfileUsername({
  client,
  signal,
  expectedUserId,
}: {
  client: Client;
  signal: AbortSignal;
  expectedUserId?: string;
}) {
  const { data } = await boundedRead({
    client,
    signal,
    read: (options) => postApiV1UserProfileGet(options),
  });
  if (expectedUserId !== undefined) {
    const status = await readDeviceLoginStatus({ client, signal });
    if (
      !status.isRegistered ||
      !status.isLoggedIn ||
      status.userId !== expectedUserId
    )
      throw new SessionChangedError();
  }
  return data.username;
}

export function accountSetup({
  client,
  signal,
  currentDisplayLanguage,
}: {
  client: Client;
  signal: AbortSignal;
  currentDisplayLanguage: SupportedDisplayLanguageCodes;
}) {
  const options = { client, signal, throwOnError: true } as const;
  const readUsername = () => readProfileUsername({ client, signal });
  async function readLanguages() {
    const { data } = await boundedRead({
      client,
      signal,
      read: (request) =>
        postApiV1UserLanguagePreferencesGet({
          ...request,
          body: { currentDisplayLanguage },
        }),
    });
    return data.spokenLanguages;
  }
  return {
    readUsername,
    readLanguages,
    async suggestUsername() {
      return (await postApiV1AccountGenerateUnusedRandomUsername(options)).data;
    },
    async saveLanguages(spokenLanguages: SupportedSpokenLanguageCodes[]) {
      try {
        await postApiV1UserLanguagePreferencesUpdate({
          ...options,
          body: { spokenLanguages },
        });
      } catch (error) {
        if (!isUncertainWrite(error)) throw error;
        const saved = new Set(await readLanguages());
        if (
          saved.size !== spokenLanguages.length ||
          !spokenLanguages.every((language) => saved.has(language))
        )
          throw error;
      }
    },
  };
}
