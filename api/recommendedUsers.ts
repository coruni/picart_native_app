import { initializeApiClient } from "./client";
import type { DtoUserSearchItemDto } from "./generated";

export type RecommendedUser = DtoUserSearchItemDto & { id: string };
type ResponseBody = { data?: { list?: DtoUserSearchItemDto[] } };

export async function fetchRecommendedUsers(
  viewerId: string | undefined,
  signal: AbortSignal,
) {
  const client = await initializeApiClient();
  const { data } = await client.get<ResponseBody>("/user/recommend/random", { signal });
  const seen = new Set<string>();
  return (data.data?.list ?? []).filter((user): user is RecommendedUser => {
    if (!user.id || user.id === viewerId || user.is_followed || seen.has(user.id)) return false;
    seen.add(user.id);
    return true;
  });
}
