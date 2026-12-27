/**
 * Thrown by service functions whose backend endpoint doesn't exist yet.
 * The UI treats it as "pending integration" rather than a real failure.
 */
export class NotIntegratedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotIntegratedError";
  }
}
