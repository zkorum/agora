import { manageRoute } from "$components/agora/management-navigation.js";

import type { LayoutLoad } from "./$types.js";

export const load: LayoutLoad = ({ route }) =>
  route.id === manageRoute ? {} : { requiredIdentity: "registered" };
