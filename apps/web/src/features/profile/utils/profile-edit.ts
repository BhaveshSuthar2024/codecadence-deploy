import type { ProfilePatch } from "../types/profile.types";
export const profileEditFields = [
  "displayName",
  "bio",
  "location",
  "githubUrl",
  "linkedinUrl",
  "websiteUrl",
] as const;
export type ProfileEditField = (typeof profileEditFields)[number];
export type ProfileEditValues = Record<ProfileEditField, string>;
export function validateProfileEdit(values: ProfileEditValues): {
  patch: ProfilePatch;
  errors: Partial<Record<ProfileEditField, string>>;
} {
  const errors: Partial<Record<ProfileEditField, string>> = {};
  const displayName = values.displayName.trim();
  if (!displayName || [...displayName].length > 100)
    errors.displayName = "Enter a display name of 1–100 characters.";
  if ([...values.bio.trim()].length > 300)
    errors.bio = "Use at most 300 characters.";
  if ([...values.location.trim()].length > 100)
    errors.location = "Use at most 100 characters.";
  for (const field of ["githubUrl", "linkedinUrl", "websiteUrl"] as const) {
    const value = values[field].trim();
    if (!value) continue;
    const hosts =
      field === "githubUrl"
        ? ["github.com", "www.github.com"]
        : field === "linkedinUrl"
          ? ["linkedin.com", "www.linkedin.com"]
          : null;
    try {
      const url = new URL(value);
      if (
        value.length > 2048 ||
        /[\s\\\u0000-\u001f\u007f]/.test(value) ||
        !/^https:\/\//i.test(value) ||
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        (hosts && !hosts.includes(url.hostname.toLowerCase()))
      )
        throw new Error();
    } catch {
      errors[field] =
        "Use a permitted HTTPS URL without credentials or a custom port.";
    }
  }
  return {
    patch: {
      displayName,
      ...Object.fromEntries(
        profileEditFields
          .filter((field) => field !== "displayName")
          .map((field) => [field, values[field].trim() || null]),
      ),
    },
    errors,
  };
}
