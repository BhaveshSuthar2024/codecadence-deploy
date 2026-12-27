"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError } from "@/lib/api/api-error";
import { queryKeys } from "@/lib/query-keys";
import { getCurrentUser, logout } from "../api/auth.api";
import { clearOwnerProfiles } from "@/features/profile/services/profile-cache";

export async function clearUserCache(
  queryClient: ReturnType<typeof useQueryClient>,
) {
  await clearOwnerProfiles(queryClient);
  await queryClient.cancelQueries({ queryKey: ["submissions"] });
  queryClient.removeQueries({ queryKey: ["submissions"] });
  await queryClient.cancelQueries({ queryKey: queryKeys.auth.all });
  queryClient.removeQueries({ queryKey: queryKeys.auth.all });
  queryClient.removeQueries({ queryKey: queryKeys.users.all });
}

export function useAuth() {
  const queryClient = useQueryClient();
  const currentUserQuery = useQuery({
    queryKey: queryKeys.auth.me,
    queryFn: ({ signal }) => getCurrentUser(signal),
    staleTime: Infinity,
  });

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => clearUserCache(queryClient),
    onError: (error) => {
      if (error instanceof ApiError && error.isUnauthorized) {
        return clearUserCache(queryClient);
      }
    },
  });

  const isUnauthenticated =
    currentUserQuery.error instanceof ApiError &&
    currentUserQuery.error.isUnauthorized;
  const user = currentUserQuery.isSuccess
    ? currentUserQuery.data.user
    : isUnauthenticated
      ? null
      : undefined;

  return {
    user,
    isAuthenticated: user === undefined ? undefined : user !== null,
    status: currentUserQuery.isLoading
      ? "loading"
      : user
        ? "authenticated"
        : isUnauthenticated
          ? "unauthenticated"
          : currentUserQuery.isError
            ? "error"
            : "loading",
    isLoading: currentUserQuery.isLoading,
    isError: currentUserQuery.isError,
    isUnauthenticated,
    refetchUser: currentUserQuery.refetch,
    logout: logoutMutation.mutateAsync,
    isLoggingOut: logoutMutation.isPending,
  };
}
