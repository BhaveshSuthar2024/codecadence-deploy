import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import type { AuthUserResponse } from "@/features/auth/types/auth.types";
import type { UserProfile } from "../types/profile.types";
export async function synchronizeProfileEdit(
  client: QueryClient,
  userId: string,
  profile: UserProfile,
) {
  const previous = client.getQueryData<AuthUserResponse>(queryKeys.auth.me);
  await Promise.all([
    client.cancelQueries({ queryKey: queryKeys.profiles.owner(userId) }),
    client.cancelQueries({
      queryKey: queryKeys.profiles.public(profile.username),
    }),
    ...(previous?.user.id === userId
      ? [client.cancelQueries({ queryKey: queryKeys.auth.me })]
      : []),
  ]);
  const current = client.getQueryData<AuthUserResponse>(queryKeys.auth.me);
  // An old in-flight mutation must never replace another account's identity.
  if (current?.user.id === userId) {
    client.setQueryData(queryKeys.profiles.owner(userId), profile);
    client.setQueryData<AuthUserResponse>(queryKeys.auth.me, {
      ...current,
      user: {
        ...current.user,
        profile: {
          ...current.user.profile,
          username: profile.username,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          bio: profile.bio,
        },
      },
    });
  }
  await Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.profiles.owner(userId) }),
    client.invalidateQueries({
      queryKey: queryKeys.profiles.public(profile.username),
    }),
    ...(current?.user.id === userId
      ? [client.invalidateQueries({ queryKey: queryKeys.auth.me })]
      : []),
  ]);
}
export async function invalidateProfileStatistics(
  client: QueryClient,
  userId: string,
) {
  const auth = client.getQueryData<AuthUserResponse>(queryKeys.auth.me);
  const username =
    auth?.user.id === userId
      ? auth.user.profile.username
      : client.getQueryData<UserProfile>(queryKeys.profiles.owner(userId))
          ?.username;
  await Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.profiles.owner(userId) }),
    client.invalidateQueries({
      queryKey: username
        ? queryKeys.profiles.public(username)
        : queryKeys.profiles.publicAll,
    }),
  ]);
}
export async function clearOwnerProfiles(client: QueryClient) {
  await client.cancelQueries({ queryKey: queryKeys.profiles.owners });
  client.removeQueries({ queryKey: queryKeys.profiles.owners });
}
