"use client";
import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CalendarDays,
  Check,
  ExternalLink,
  Github,
  Linkedin,
  MapPin,
  Pencil,
  Share2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { controlStyles } from "@/components/ui/control";
import { ApiError } from "@/lib/api/api-error";
import { updateProfile } from "../services/profile.service";
import { synchronizeProfileEdit } from "../services/profile-cache";
import {
  profileEditFields,
  validateProfileEdit,
  type ProfileEditField,
  type ProfileEditValues,
} from "../utils/profile-edit";
import { formatProfileDate } from "../utils/profile-utils";
import type { ProfilePatch, UserProfile } from "../types/profile.types";
import { ProfilePanel } from "./profile-primitives";
import { ComingSoonOverlay } from "./coming-soon-overlay";
import { UNAVAILABLE_ARTWORK } from "../data/profile-fixtures";

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "CC"
  );
}
export function ProfileHeader({
  profile,
  isOwner,
  userId,
}: {
  profile: UserProfile;
  isOwner: boolean;
  userId?: string;
}) {
  const [editing, setEditing] = useState(false);
  const close = useCallback(() => setEditing(false), []);
  const name = profile.displayName || profile.username;
  async function share() {
    try {
      await navigator.clipboard.writeText(
        new URL(
          `/u/${encodeURIComponent(profile.username)}`,
          window.location.origin,
        ).href,
      );
      toast.success("Profile link copied.");
    } catch {
      toast.error(
        "Couldn’t copy the link. Open the public profile URL to share it.",
      );
    }
  }
  return (
    <>
      <ProfilePanel className="p-4 sm:p-5 lg:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-1 items-start gap-4">
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-active text-lg font-semibold text-ink sm:h-20 sm:w-20">
              {profile.avatarUrl ? (
                <Image
                  src={profile.avatarUrl}
                  alt={`${name}'s avatar`}
                  fill
                  sizes="80px"
                  unoptimized
                  className="object-cover"
                />
              ) : (
                initials(name)
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="break-words text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                  {name}
                </h1>
                {!isOwner && (
                  <ComingSoonOverlay
                    label="Profile badge"
                    inline
                    className="min-w-40"
                  >
                    <span className="rounded border border-line px-2 py-0.5 text-[11px] font-medium text-ink-2">
                      {UNAVAILABLE_ARTWORK.header.level}
                    </span>
                  </ComingSoonOverlay>
                )}
              </div>
              <p className="mt-0.5 break-all text-sm text-ink-2">
                @{profile.username}
              </p>
              {profile.bio && (
                <p className="mt-3 max-w-3xl whitespace-pre-wrap break-words text-sm leading-6 text-ink">
                  {profile.bio}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-ink-2">
                {profile.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {profile.location}
                  </span>
                )}
                {!isOwner && (
                  <ComingSoonOverlay
                    label="Organization"
                    inline
                    className="min-w-40"
                  >
                    <span>{UNAVAILABLE_ARTWORK.header.organization}</span>
                  </ComingSoonOverlay>
                )}
                {profile.joinedAt && (
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    Joined{" "}
                    {formatProfileDate(profile.joinedAt, {
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {profile.githubUrl && (
                  <SocialLink href={profile.githubUrl} label="GitHub">
                    <Github className="h-4 w-4" aria-hidden="true" />
                    GitHub
                  </SocialLink>
                )}
                {profile.linkedinUrl && (
                  <SocialLink href={profile.linkedinUrl} label="LinkedIn">
                    <Linkedin className="h-4 w-4" aria-hidden="true" />
                    LinkedIn
                  </SocialLink>
                )}
                {profile.websiteUrl && (
                  <SocialLink href={profile.websiteUrl} label="Website">
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Website
                  </SocialLink>
                )}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
            <button
              type="button"
              onClick={() => void share()}
              className={controlStyles({ className: "h-9 gap-1.5" })}
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              Share profile
            </button>
            {isOwner && userId && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className={controlStyles({ className: "h-9 gap-1.5" })}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                Edit profile
              </button>
            )}
          </div>
        </div>
      </ProfilePanel>
      {editing && isOwner && userId && (
        <ProfileEditDialog
          key={userId}
          profile={profile}
          userId={userId}
          onClose={close}
        />
      )}
    </>
  );
}

const labels: Record<ProfileEditField, string> = {
  displayName: "Display name",
  bio: "Biography",
  location: "Location",
  githubUrl: "GitHub URL",
  linkedinUrl: "LinkedIn URL",
  websiteUrl: "Website URL",
};
export function ProfileEditDialog({
  profile,
  userId,
  onClose,
}: {
  profile: UserProfile;
  userId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [values, setValues] = useState<ProfileEditValues>(
    () =>
      Object.fromEntries(
        profileEditFields.map((field) => [field, profile[field] ?? ""]),
      ) as ProfileEditValues,
  );
  const [errors, setErrors] = useState<
    Partial<Record<ProfileEditField, string>>
  >({});
  const [failure, setFailure] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null),
    pending = useRef(false),
    request = useRef<AbortController | null>(null);
  const mutation = useMutation({
    mutationFn: (patch: ProfilePatch) =>
      updateProfile(patch, request.current?.signal),
    onSuccess: (profile) => synchronizeProfileEdit(client, userId, profile),
    retry: false,
  });
  useEffect(() => {
    request.current = new AbortController();
    const previous = document.activeElement as HTMLElement | null;
    form.current
      ?.querySelector<HTMLInputElement>('input[name="displayName"]')
      ?.focus();
    return () => {
      request.current?.abort();
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    if (mutation.isPending) form.current?.focus();
  }, [mutation.isPending]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const result = validateProfileEdit(values);
    setErrors(result.errors);
    setFailure(null);
    if (Object.keys(result.errors).length) {
      const field = form.current?.elements.namedItem(
        Object.keys(result.errors)[0],
      );
      if (field && field instanceof HTMLElement) field.focus();
      return;
    }
    pending.current = true;
    try {
      await mutation.mutateAsync(result.patch);
      if (!request.current?.signal.aborted) {
        toast.success("Profile saved.");
        onClose();
      }
    } catch (error) {
      if (!request.current?.signal.aborted)
        setFailure(
          error instanceof ApiError
            ? error.message
            : "Couldn’t save your profile. Please try again.",
        );
    } finally {
      pending.current = false;
    }
  }
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending.current) onClose();
      }}
    >
      <form
        ref={form}
        onSubmit={save}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-profile-heading"
        aria-busy={mutation.isPending}
        tabIndex={-1}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-lg border border-line bg-surface p-5 shadow-xl"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            if (!pending.current) onClose();
          }
          if (event.key === "Tab") {
            const fields = Array.from(
              form.current?.querySelectorAll<HTMLElement>(
                "input:not(:disabled),textarea:not(:disabled),button:not(:disabled)",
              ) ?? [],
            );
            const first = fields[0],
              last = fields[fields.length - 1];
            if (!fields.length) {
              event.preventDefault();
              form.current?.focus();
              return;
            }
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="edit-profile-heading" className="text-base font-semibold">
            Edit profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            aria-label="Close editor"
            className={controlStyles({
              variant: "ghost",
              className: "h-8 w-8 px-0",
            })}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-3">
          {profileEditFields.map((field) => (
            <label key={field} className="block text-[13px] font-medium">
              {labels[field]}
              {field === "bio" ? (
                <textarea
                  name={field}
                  rows={3}
                  maxLength={300}
                  value={values[field]}
                  disabled={mutation.isPending}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [field]: event.target.value,
                    }))
                  }
                  aria-invalid={!!errors[field]}
                  aria-describedby={
                    errors[field] ? `${field}-error` : undefined
                  }
                  className="mt-1.5 w-full resize-y rounded-md border border-line bg-canvas px-3 py-2 text-sm"
                />
              ) : (
                <input
                  name={field}
                  type={field.endsWith("Url") ? "url" : "text"}
                  maxLength={field.endsWith("Url") ? 2048 : 100}
                  required={field === "displayName"}
                  value={values[field]}
                  disabled={mutation.isPending}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [field]: event.target.value,
                    }))
                  }
                  aria-invalid={!!errors[field]}
                  aria-describedby={
                    errors[field] ? `${field}-error` : undefined
                  }
                  className="mt-1.5 h-10 w-full rounded-md border border-line bg-canvas px-3 text-sm"
                />
              )}
              {errors[field] && (
                <span
                  id={`${field}-error`}
                  className="mt-1 block text-xs text-hard"
                >
                  {errors[field]}
                </span>
              )}
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs text-ink-2">
          Optional fields can be cleared. Links must use HTTPS; GitHub and
          LinkedIn links must use their official domains.
        </p>
        {failure && (
          <p role="alert" className="mt-3 text-sm text-hard">
            {failure}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={mutation.isPending}
            onClick={onClose}
            className={controlStyles()}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className={controlStyles({ variant: "solid" })}
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            {mutation.isPending ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
function SocialLink({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: ReactNode;
}) {
  // Stored links are validated on edit; avoid unsafe historical schemes as well.
  if (!/^https:\/\//i.test(href)) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} (opens in a new tab)`}
      className="focus-ring inline-flex items-center gap-1.5 rounded text-xs font-medium text-ink-2 hover:text-ink"
    >
      {children}
    </a>
  );
}
