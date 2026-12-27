import { z } from "zod";

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;

export const usernameSchema = z
  .string()
  .trim()
  .min(1, "Username is required")
  .min(USERNAME_MIN_LENGTH, `Use at least ${USERNAME_MIN_LENGTH} characters`)
  .max(USERNAME_MAX_LENGTH, `Use ${USERNAME_MAX_LENGTH} characters or fewer`)
  .regex(/^[a-zA-Z]/, "Start with a letter")
  .regex(/^[a-zA-Z0-9_]+$/, "Use only letters, numbers, and underscores")
  .toLowerCase();

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Email address is required")
  .email("Enter a valid email address");

export const PASSWORD_MIN_LENGTH = 12;

export const passwordSchema = z
  .string()
  .min(1, "Password is required")
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, "Use 128 characters or fewer")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/\d/, "Include at least one number");

export const registerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Display name is required")
    .min(2, "Use at least 2 characters")
    .max(50, "Use 50 characters or fewer"),
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z.boolean().refine((value) => value, {
    message: "Agree to the Terms of Service and Privacy Policy to continue",
  }),
});

export type RegisterFormValues = z.infer<typeof registerSchema>;
