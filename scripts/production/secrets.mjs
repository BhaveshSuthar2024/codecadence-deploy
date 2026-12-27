import { readFile } from "node:fs/promises";

const keys = [
  "DB_PASSWORD",
  "EXECUTION_REDIS_PASSWORD",
  "JUDGE0_AUTH_TOKEN",
  "MAIL_PASSWORD",
  "BREVO_API_KEY",
];
export async function secretEnvironment(input, reader = readFile) {
  const environment = { ...input };
  for (const key of keys) {
    const file = input[key + "_FILE"];
    if (!file) continue;
    if (input[key] !== undefined || !/^\/run\/secrets\/[a-z0-9_-]+$/.test(file))
      throw Error("Conflicting or invalid secret source: " + key);
    const value = String(await reader(file, "utf8")).replace(/\r?\n$/, "");
    if (
      !value ||
      /[\r\n\0]/.test(value) ||
      /REPLACE_WITH|PLACEHOLDER/.test(value)
    )
      throw Error("Invalid secret file: " + key);
    environment[key] = value;
    delete environment[key + "_FILE"];
  }
  return environment;
}
