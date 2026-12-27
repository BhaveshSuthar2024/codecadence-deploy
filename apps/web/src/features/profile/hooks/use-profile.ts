"use client";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/api-error";
import { queryKeys } from "@/lib/query-keys";
import {
  getOwnerProfile,
  getOwnerProfileSummary,
  getOwnerProfileActivity,
  getProfileActivity,
  getProfileSubmissions,
  getProfileSummary,
  getOwnerProfileSubmissions,
} from "../services/profile.service";
import type { ActivityRange } from "../types/profile.types";
const profileRetry = (count: number, error: Error) =>
  !(
    error instanceof ApiError &&
    [400, 401, 403, 404].includes(error.status ?? 0)
  ) && count < 1;
export function useOwnerProfile(userId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.profiles.owner(userId ?? ""),
    queryFn: ({ signal }) => getOwnerProfile(signal),
    enabled: !!userId,
    staleTime: 30000,
    retry: profileRetry,
  });
}
export function useProfileSummary(username: string, ownerUserId?: string) {
  return useQuery({
    queryKey: ownerUserId
      ? queryKeys.profiles.ownerSummary(ownerUserId)
      : queryKeys.profiles.summary(username),
    queryFn: ({ signal }) =>
      ownerUserId
        ? getOwnerProfileSummary(signal)
        : getProfileSummary(username, signal),
    enabled: !!username,
    staleTime: 30000,
    retry: profileRetry,
  });
}
export function useProfileActivity(
  username: string,
  range: ActivityRange,
  ownerUserId?: string,
) {
  return useQuery({
    queryKey: ownerUserId
      ? queryKeys.profiles.ownerActivity(ownerUserId, range.from, range.to)
      : queryKeys.profiles.activity(username, range.from, range.to),
    queryFn: ({ signal }) =>
      ownerUserId
        ? getOwnerProfileActivity(range, signal)
        : getProfileActivity(username, range, signal),
    staleTime: 30000,
    retry: profileRetry,
  });
}
export function useProfileSubmissions(
  username: string,
  limit: number,
  cursor?: string,
  ownerUserId?: string,
) {
  return useQuery({
    queryKey: ownerUserId
      ? queryKeys.profiles.ownerSubmissions(ownerUserId, limit, cursor)
      : queryKeys.profiles.submissions(username, limit, cursor),
    queryFn: ({ signal }) =>
      ownerUserId
        ? getOwnerProfileSubmissions(limit, cursor, signal)
        : getProfileSubmissions(username, limit, cursor, signal),
    staleTime: 30000,
    retry: profileRetry,
  });
}
