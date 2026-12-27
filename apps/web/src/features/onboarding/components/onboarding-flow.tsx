"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthNotice } from "@/features/auth/components/auth-notice";
import { useAuth } from "@/features/auth/hooks/use-auth";
import {
  EXPERIENCE_LEVEL_OPTIONS,
  GOAL_OPTIONS,
  LANGUAGE_OPTIONS,
} from "../constants";
import { useCompleteOnboarding } from "../hooks/use-complete-onboarding";
import type {
  LanguageValue,
  OnboardingFormState,
  OnboardingSubmission,
} from "../types/onboarding";
import { OptionCard } from "./option-card";

const STEPS = ["profile", "experience", "goals"] as const;
type Step = (typeof STEPS)[number];

const copy = {
  profile: {
    title: "Let’s set up your profile",
    description: "Tell the community what name to use and a little about you.",
  },
  experience: {
    title: "Where are you in your coding journey?",
    description: "We’ll use this to make your problem-solving experience relevant.",
  },
  goals: {
    title: "What brings you to CodeCadence?",
    description: "Choose the goals you want to work toward. You can change them later.",
  },
} as const;

interface OnboardingErrors {
  displayName?: string;
  experienceLevel?: string;
  primaryLanguage?: string;
  goals?: string;
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function OnboardingFlow() {
  const router = useRouter();
  const { user } = useAuth();
  const completeOnboarding = useCompleteOnboarding();
  const [stepIndex, setStepIndex] = useState(0);
  const [form, setForm] = useState<OnboardingFormState>({
    displayName: user?.profile.displayName ?? "",
    bio: user?.profile.bio ?? "",
    experienceLevel: "",
    primaryLanguage: "",
    additionalLanguages: [],
    goals: [],
  });
  const [errors, setErrors] = useState<OnboardingErrors>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [stepIndex]);

  const step: Step = STEPS[stepIndex];
  const busy = completeOnboarding.isPending;

  function validateStep(): boolean {
    const nextErrors: OnboardingErrors = {};
    if (step === "profile" && !form.displayName.trim()) {
      nextErrors.displayName = "Enter the name you’d like to use.";
    }
    if (step === "experience" && !form.experienceLevel) {
      nextErrors.experienceLevel = "Choose your experience level.";
    }
    if (step === "experience" && !form.primaryLanguage) {
      nextErrors.primaryLanguage = "Choose your primary language.";
    }
    if (step === "goals" && form.goals.length === 0) {
      nextErrors.goals = "Choose at least one goal to continue.";
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function continueToNextStep() {
    if (!validateStep()) return;
    setStepIndex((current) => Math.min(current + 1, STEPS.length - 1));
  }

  function submit() {
    if (!validateStep()) return;

    const { experienceLevel, primaryLanguage } = form;
    if (!experienceLevel || !primaryLanguage) return;

    const payload: OnboardingSubmission = {
      ...form,
      displayName: form.displayName.trim(),
      bio: form.bio.trim(),
      experienceLevel,
      primaryLanguage,
    };

    completeOnboarding.mutate(payload, {
      onSuccess: () => {
        router.replace("/problems");
        router.refresh();
      },
    });
  }

  function updateForm<K extends keyof OnboardingFormState>(
    key: K,
    value: OnboardingFormState[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function selectPrimaryLanguage(language: LanguageValue) {
    setForm((current) => ({
      ...current,
      primaryLanguage: language,
      additionalLanguages: current.additionalLanguages.filter(
        (value) => value !== language,
      ),
    }));
    setErrors((current) => ({ ...current, primaryLanguage: undefined }));
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-[#6B6B6B]">
          Step {stepIndex + 1} of {STEPS.length}
        </p>
      </div>

      <div
        className="mt-3 flex gap-1.5"
        role="progressbar"
        aria-label="Onboarding progress"
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-valuenow={stepIndex + 1}
      >
        {STEPS.map((id, index) => (
          <span key={id} className={`h-1.5 flex-1 rounded-full transition-colors ${index <= stepIndex ? "bg-[#F28C28]" : "bg-[#E7E5E0]"}`} />
        ))}
      </div>

      <h1
        ref={headingRef}
        id="onboarding-heading"
        tabIndex={-1}
        className="mt-10 text-2xl font-semibold tracking-tight text-[#202020] focus:outline-none sm:text-[28px]"
      >
        {copy[step].title}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[#6B6B6B]">{copy[step].description}</p>

      <div className="mt-8">
        {step === "profile" && (
          <div className="space-y-5">
            <div>
              <label htmlFor="onboarding-display-name" className="mb-1.5 block text-sm font-medium text-[#202020]">
                Display name
              </label>
              <Input
                id="onboarding-display-name"
                autoComplete="name"
                maxLength={100}
                value={form.displayName}
                invalid={!!errors.displayName}
                aria-describedby={errors.displayName ? "display-name-error" : undefined}
                onChange={(event) => updateForm("displayName", event.currentTarget.value)}
              />
              {errors.displayName && (
                <p id="display-name-error" className="mt-1.5 text-sm text-red-600">
                  {errors.displayName}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="onboarding-bio" className="mb-1.5 block text-sm font-medium text-[#202020]">
                Short bio <span className="font-normal text-[#6B6B6B]">(optional)</span>
              </label>
              <textarea
                id="onboarding-bio"
                rows={3}
                maxLength={300}
                value={form.bio}
                onChange={(event) => updateForm("bio", event.currentTarget.value)}
                className="w-full resize-y rounded-lg border border-[#E7E5E0] bg-white px-3 py-2.5 text-sm text-[#202020] placeholder:text-[#8A8A8A] focus:border-[#202020] focus:outline-none focus:ring-1 focus:ring-[#202020]"
              />
            </div>
          </div>
        )}

        {step === "experience" && (
          <div className="space-y-7">
            <div>
              <p className="mb-3 text-sm font-medium text-[#202020]">Experience level</p>
              <div role="radiogroup" aria-labelledby="onboarding-heading" className="grid gap-3">
                {EXPERIENCE_LEVEL_OPTIONS.map((option) => (
                  <OptionCard
                    key={option.value}
                    type="radio"
                    name="experienceLevel"
                    value={option.value}
                    label={`${option.label} — ${option.description}`}
                    checked={form.experienceLevel === option.value}
                    onChange={() => updateForm("experienceLevel", option.value)}
                  />
                ))}
              </div>
              {errors.experienceLevel && (
                <p className="mt-1.5 text-sm text-red-600">{errors.experienceLevel}</p>
              )}
            </div>
            <div>
              <p className="mb-3 text-sm font-medium text-[#202020]">Primary language</p>
              <div role="radiogroup" aria-label="Primary coding language" className="grid gap-3 sm:grid-cols-2">
                {LANGUAGE_OPTIONS.map((option) => (
                  <OptionCard
                    key={option.value}
                    type="radio"
                    name="primaryLanguage"
                    value={option.value}
                    label={option.label}
                    checked={form.primaryLanguage === option.value}
                    onChange={() => selectPrimaryLanguage(option.value)}
                  />
                ))}
              </div>
              {errors.primaryLanguage && (
                <p className="mt-1.5 text-sm text-red-600">{errors.primaryLanguage}</p>
              )}
            </div>
            <div>
              <p className="mb-3 text-sm font-medium text-[#202020]">
                Other languages <span className="font-normal text-[#6B6B6B]">(optional)</span>
              </p>
              <div role="group" aria-label="Additional coding languages" className="grid gap-3 sm:grid-cols-2">
                {LANGUAGE_OPTIONS.filter(
                  (option) => option.value !== form.primaryLanguage,
                ).map((option) => (
                  <OptionCard
                    key={option.value}
                    type="checkbox"
                    name="additionalLanguages"
                    value={option.value}
                    label={option.label}
                    checked={form.additionalLanguages.includes(option.value)}
                    onChange={() =>
                      updateForm(
                        "additionalLanguages",
                        toggle(form.additionalLanguages, option.value),
                      )
                    }
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {step === "goals" && (
          <div role="group" aria-labelledby="onboarding-heading" className="grid gap-3 sm:grid-cols-2">
            {GOAL_OPTIONS.map((option) => (
              <OptionCard
                key={option.value}
                type="checkbox"
                name="goals"
                value={option.value}
                label={option.label}
                checked={form.goals.includes(option.value)}
                onChange={() => updateForm("goals", toggle(form.goals, option.value))}
              />
            ))}
            {errors.goals && (
              <p className="text-sm text-red-600 sm:col-span-2">{errors.goals}</p>
            )}
          </div>
        )}
      </div>

      <div role="status" aria-live="polite" className="mt-6 empty:hidden">
        {completeOnboarding.isError && (
          <AuthNotice variant="error">
            {completeOnboarding.error instanceof Error
              ? completeOnboarding.error.message
              : "Could not save your onboarding details. Please try again."}
          </AuthNotice>
        )}
      </div>

      <div className="mt-8 flex gap-3">
        {stepIndex > 0 && (
          <Button
            variant="outline"
            className="w-auto px-6"
            disabled={busy}
            onClick={() => setStepIndex((index) => index - 1)}
          >
            Back
          </Button>
        )}
        {stepIndex === STEPS.length - 1 ? (
          <Button className="flex-1" loading={busy} onClick={submit}>
            Complete setup
          </Button>
        ) : (
          <Button className="flex-1" disabled={busy} onClick={continueToNextStep}>
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}
