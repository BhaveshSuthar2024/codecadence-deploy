import { z } from "zod";

import { passwordSchema } from "./register-schema";

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords don’t match",
  });

export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
