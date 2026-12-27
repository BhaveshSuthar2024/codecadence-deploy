export const GOAL_OPTIONS = [
  { value: "problem-solving", label: "Improve problem-solving" },
  { value: "interviews", label: "Prepare for technical interviews" },
  { value: "daily-habit", label: "Build a daily coding habit" },
  { value: "competitive", label: "Explore competitive programming" },
] as const;

export const LANGUAGE_OPTIONS = [
  { value: "cpp", label: "C++" },
  { value: "python", label: "Python" },
  { value: "javascript", label: "JavaScript" },
] as const;

export const EXPERIENCE_LEVEL_OPTIONS = [
  { value: "beginner", label: "Beginner", description: "I’m learning the basics." },
  { value: "intermediate", label: "Intermediate", description: "I can solve problems and want to improve." },
  { value: "advanced", label: "Advanced", description: "I’m refining speed and problem-solving depth." },
] as const;
