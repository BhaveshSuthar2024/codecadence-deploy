/**
 * Cheap shape check for tokens taken from the URL. The backend is the only real validator;
 * this just avoids rendering a form for obviously missing or absurd values.
 * Never log, display or persist the token.
 */
export function isPlausibleToken(value: string | undefined): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 512 && !/\s/.test(value);
}
