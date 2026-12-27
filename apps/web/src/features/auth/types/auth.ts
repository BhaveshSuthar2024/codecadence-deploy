export interface ResetPasswordPayload {
  /** Sensitive. Lives only in memory and is sent straight to the API; never log or store it. */
  token: string;
  password: string;
}

export type UsernameStatus =
  | "empty"
  | "invalid"
  | "checking"
  | "available"
  | "taken"
  | "error"
  | "unchecked"; // format is valid, but availability can't be checked yet

export type VerificationLinkStatus = "pending" | "verified" | "already-verified" | "expired" | "invalid";

export type ResetLinkStatus = "expired" | "invalid";

/** Failure kinds the UI knows how to present. The service layer maps API responses onto these. */
export type AuthFlowErrorKind = "expired" | "invalid" | "failed";
