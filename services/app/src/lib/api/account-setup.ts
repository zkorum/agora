import type {
  SupportedDisplayLanguageCodes,
  SupportedSpokenLanguageCodes,
} from "../../../../shared/src/languages.js";
import { ApiRequestError, isUncertainWrite } from "./api-request-error.js";
import type { Client } from "./generated/client/index.js";
import {
  postApiV1AccountGenerateUnusedRandomUsername,
  postApiV1AccountIsUsernameInUse,
  postApiV1UserLanguagePreferencesGet,
  postApiV1UserLanguagePreferencesUpdate,
  postApiV1UserProfileGet,
  postApiV1UserUsernameUpdate,
} from "./generated/sdk.gen.js";

export async function readProfileUsername({
  client,
  signal,
}: {
  client: Client;
  signal: AbortSignal;
}) {
  const { data } = await postApiV1UserProfileGet({
    client,
    signal,
    throwOnError: true,
  });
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
    return (
      await postApiV1UserLanguagePreferencesGet({
        ...options,
        body: { currentDisplayLanguage },
      })
    ).data.spokenLanguages;
  }
  return {
    readUsername,
    readLanguages,
    async suggestUsername() {
      return (await postApiV1AccountGenerateUnusedRandomUsername(options)).data;
    },
    async saveUsername(username: string): Promise<"saved" | "taken"> {
      const body = { username };
      try {
        await postApiV1UserUsernameUpdate({ ...options, body });
        return "saved";
      } catch (error) {
        if (isUncertainWrite(error) && (await readUsername()) === username)
          return "saved";
        // Validation and unavailability both return 400. Don't mislabel a
        // validation error, and don't reissue the update after an ambiguous write.
        if (
          error instanceof ApiRequestError &&
          error.failure.kind === "http" &&
          error.failure.status === 400 &&
          (await postApiV1AccountIsUsernameInUse({ ...options, body })).data
        )
          return "taken";
        throw error;
      }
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
