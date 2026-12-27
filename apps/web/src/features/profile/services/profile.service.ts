import { apiRequest } from "@/lib/api/client";
import type {
  ActivityRange,
  ProfileActivityResponse,
  ProfilePatch,
  ProfileSubmissionPage,
  ProfileSummary,
  UserProfile,
  OwnerProfileSubmissionPage,
} from "../types/profile.types";
export function getOwnerProfile(signal?: AbortSignal) {
  return apiRequest<UserProfile>("/profiles/me", { signal, cache: "no-store" });
}
export function updateProfile(patch: ProfilePatch, signal?: AbortSignal) {
  return apiRequest<UserProfile>("/profiles/me", {
    method: "PATCH",
    body: patch,
    signal,
  });
}
const path = (username: string) => `/profiles/${encodeURIComponent(username)}`;
export function getOwnerProfileSummary(signal?: AbortSignal) {
  return apiRequest<ProfileSummary>("/profiles/me/summary", {
    signal,
    cache: "no-store",
  });
}
export function getOwnerProfileActivity(
  range: ActivityRange = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  return apiRequest<ProfileActivityResponse>(
    `/profiles/me/activity${params.size ? `?${params}` : ""}`,
    { signal, cache: "no-store" },
  );
}
export function getProfileSummary(username: string, signal?: AbortSignal) {
  return apiRequest<ProfileSummary>(path(username), {
    signal,
    cache: "no-store",
  });
}
export function getProfileActivity(
  username: string,
  range: ActivityRange = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  return apiRequest<ProfileActivityResponse>(
    `${path(username)}/activity${params.size ? `?${params}` : ""}`,
    { signal, cache: "no-store" },
  );
}
export function getProfileSubmissions(
  username: string,
  limit = 20,
  cursor?: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return apiRequest<ProfileSubmissionPage>(
    `${path(username)}/submissions?${params}`,
    { signal, cache: "no-store" },
  );
}

export function getOwnerProfileSubmissions(
  limit = 6,
  cursor?: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return apiRequest<OwnerProfileSubmissionPage>(
    `/profiles/me/submissions?${params}`,
    { signal, cache: "no-store" },
  );
}
