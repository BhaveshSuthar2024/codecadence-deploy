import { PASSWORD_MIN_LENGTH } from "../schemas/register-schema";

export type PasswordStrength = "empty" | "weak" | "medium" | "strong";

export interface PasswordCheck {
  id: "length" | "letter" | "number";
  label: string;
  met: boolean;
}

export function getPasswordChecks(password: string): PasswordCheck[] {
  return [
    { id: "length", label: `At least ${PASSWORD_MIN_LENGTH} characters`, met: password.length >= PASSWORD_MIN_LENGTH },
    { id: "letter", label: "At least one letter", met: /[A-Za-z]/.test(password) },
    { id: "number", label: "At least one number", met: /\d/.test(password) },
  ];
}

/**
 * weak: required rules not met · medium: rules met · strong: rules met, 12+ characters
 * and either mixed case or a symbol.
 */
export function getPasswordStrength(password: string): PasswordStrength {
  if (!password) return "empty";
  if (!getPasswordChecks(password).every((check) => check.met)) return "weak";
  const mixedCase = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  return password.length >= 12 && (mixedCase || hasSymbol) ? "strong" : "medium";
}
