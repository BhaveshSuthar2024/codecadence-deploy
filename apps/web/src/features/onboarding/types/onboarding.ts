import type {
  EXPERIENCE_LEVEL_OPTIONS,
  GOAL_OPTIONS,
  LANGUAGE_OPTIONS,
} from "../constants";

export type GoalValue = (typeof GOAL_OPTIONS)[number]["value"];
export type LanguageValue = (typeof LANGUAGE_OPTIONS)[number]["value"];
export type ExperienceLevel = (typeof EXPERIENCE_LEVEL_OPTIONS)[number]["value"];

export interface OnboardingSubmission {
  displayName: string;
  bio: string;
  experienceLevel: ExperienceLevel;
  primaryLanguage: LanguageValue;
  additionalLanguages: LanguageValue[];
  goals: GoalValue[];
}

export type OnboardingFormState = Omit<
  OnboardingSubmission,
  "experienceLevel" | "primaryLanguage"
> & {
  experienceLevel: ExperienceLevel | "";
  primaryLanguage: LanguageValue | "";
};
