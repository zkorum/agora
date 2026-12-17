import { defineStore } from "pinia";
import type {
  ConversationProjectAssignment,
  ExtendedConversation,
  ExtendedOpinion,
  OrganizationProperties,
} from "src/shared/types/zod";
import { getConversationProjectContextFromAssignment } from "src/shared/utils/conversationProject";
import { useBackendUserApi } from "src/utils/api/user";
import { ref } from "vue";

import { useAuthenticationStore } from "./authentication";

export const useUserStore = defineStore("user", () => {
  const { fetchUserProfile, fetchUserPosts, fetchUserComments } =
    useBackendUserApi();
  const authStore = useAuthenticationStore();

  interface UserProfile {
    postsComplete: boolean;
    createdAt: Date;
    userName: string;
    userPostList: ExtendedConversation[];
    userCommentList: ExtendedOpinion[];
    isSiteModerator: boolean;
    isSiteOrgAdmin: boolean;
    dataLoaded: boolean;
    postsLoadFailed: boolean;
    commentsLoadFailed: boolean;
    organizationList: OrganizationProperties[];
  }

  function createEmptyProfile(): UserProfile {
    return {
      postsComplete: false,
      createdAt: new Date(),
      userName: "",
      userPostList: [],
      userCommentList: [],
      isSiteModerator: false,
      isSiteOrgAdmin: false,
      dataLoaded: false,
      postsLoadFailed: false,
      commentsLoadFailed: false,
      organizationList: [],
    };
  }

  const profileData = ref(createEmptyProfile());
  let profileGeneration = 0;
  let activityGeneration = 0;

  function clearProfileData() {
    profileGeneration += 1;
    profileData.value = createEmptyProfile();
  }
  function applyProjectAssignment({
    conversationSlugId,
    assignment,
    freshConversation,
  }: {
    conversationSlugId: string;
    assignment: ConversationProjectAssignment;
    freshConversation?: Pick<ExtendedConversation, "metadata" | "interaction">;
  }): void {
    profileData.value.userPostList = profileData.value.userPostList.map(
      (conversation) =>
        conversation.metadata.conversationSlugId === conversationSlugId
          ? {
              ...conversation,
              interaction:
                freshConversation?.interaction ?? conversation.interaction,
              metadata: freshConversation?.metadata ?? {
                ...conversation.metadata,
                currentProjectSlug: assignment.projectSlug,
                projectContext: getConversationProjectContextFromAssignment({
                  assignment,
                  conversationSlugId,
                  currentContext: conversation.metadata.projectContext,
                }),
              },
            }
          : conversation
    );
  }

  function captureProfileRequest(): () => boolean {
    const requestUserId = authStore.userId;
    const requestGeneration = profileGeneration;
    // Account clearing can precede the auth-store update during logout.
    return () =>
      authStore.userId === requestUserId &&
      profileGeneration === requestGeneration;
  }

  async function loadUserProfileMetadata(): Promise<void> {
    const isCurrentRequest = captureProfileRequest();
    const userProfile = await fetchUserProfile();
    if (!isCurrentRequest() || userProfile === undefined) {
      return;
    }

    profileData.value = {
      ...profileData.value,
      createdAt: userProfile.createdAt,
      userName: userProfile.username,
      isSiteModerator: userProfile.isSiteModerator,
      isSiteOrgAdmin: userProfile.isSiteOrgAdmin,
      dataLoaded: true,
      organizationList: userProfile.organizationList,
    };
  }

  async function loadUserActivity(): Promise<void> {
    const isCurrentRequest = captureActivityRequest();
    const [userPosts, userComments] = await Promise.all([
      fetchUserPosts(undefined),
      fetchUserComments(undefined),
    ]);
    if (!isCurrentRequest()) return;

    profileData.value = {
      ...profileData.value,
      userPostList: userPosts ?? [],
      postsComplete: userPosts?.length === 0,
      userCommentList: userComments ?? [],
      postsLoadFailed: userPosts === null,
      commentsLoadFailed: userComments === null,
    };
  }

  async function loadUserProfile(): Promise<void> {
    await Promise.all([loadUserProfileMetadata(), loadUserActivity()]);
  }

  function captureActivityRequest(): () => boolean {
    const generation = activityGeneration;
    const isSameProfile = captureProfileRequest();
    return () => generation === activityGeneration && isSameProfile();
  }

  function invalidateActivity({ refresh }: { refresh: boolean }): void {
    activityGeneration++;
    profileData.value.userPostList = [];
    profileData.value.postsComplete = false;
    profileData.value.userCommentList = [];
    if (refresh) void loadUserActivity();
  }

  async function retryUserPosts() {
    const isCurrentRequest = captureActivityRequest();
    const userPosts = await fetchUserPosts(undefined);
    if (!isCurrentRequest()) {
      return;
    }
    if (userPosts) {
      profileData.value.userPostList = userPosts;
      profileData.value.postsComplete = userPosts.length === 0;
      profileData.value.postsLoadFailed = false;
    }
  }

  async function retryUserComments() {
    const isCurrentRequest = captureActivityRequest();
    const userComments = await fetchUserComments(undefined);
    if (!isCurrentRequest()) {
      return;
    }
    if (userComments) {
      profileData.value.userCommentList = userComments;
      profileData.value.commentsLoadFailed = false;
    }
  }

  async function loadMoreUserPosts() {
    if (profileData.value.postsComplete) return { reachedEndOfFeed: true };
    let lastPostSlugId: undefined | string = undefined;
    if (profileData.value.userPostList.length > 0) {
      const lastPostItem = profileData.value.userPostList.at(-1);
      if (lastPostItem) {
        lastPostSlugId = lastPostItem.metadata.conversationSlugId;
      } else {
        console.log(
          "Error failed to fetch the last post item from the existing list"
        );
      }
    }

    const isCurrentRequest = captureActivityRequest();
    const userPosts = await fetchUserPosts(lastPostSlugId);
    if (!isCurrentRequest()) {
      return { reachedEndOfFeed: true };
    }
    if (userPosts) {
      profileData.value.userPostList.push(...userPosts);
      profileData.value.postsComplete = userPosts.length === 0;
      return { reachedEndOfFeed: profileData.value.postsComplete };
    } else {
      return { reachedEndOfFeed: true };
    }
  }

  async function loadMoreUserComments() {
    let lastCommentSlugId: undefined | string = undefined;
    if (profileData.value.userCommentList.length > 0) {
      const lastCommentItem = profileData.value.userCommentList.at(-1);
      if (lastCommentItem) {
        lastCommentSlugId = lastCommentItem.opinionItem.opinionSlugId;
      } else {
        console.log("Failed to fetch the last comment item from the list");
      }
    }

    const isCurrentRequest = captureActivityRequest();
    const userComments = await fetchUserComments(lastCommentSlugId);
    if (!isCurrentRequest()) {
      return { reachedEndOfFeed: true };
    }
    if (userComments) {
      profileData.value.userCommentList.push(...userComments);
      return { reachedEndOfFeed: userComments.length == 0 };
    } else {
      return { reachedEndOfFeed: true };
    }
  }

  return {
    invalidateActivity,
    applyProjectAssignment,
    loadUserProfile,
    loadUserProfileMetadata,
    retryUserPosts,
    retryUserComments,
    loadMoreUserPosts,
    loadMoreUserComments,
    clearProfileData,
    profileData,
  };
});
