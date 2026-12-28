import { readFile } from "node:fs/promises";

const keys = [
  "DB_PASSWORD",
  "EXECUTION_REDIS_PASSWORD",
  "JUDGE0_AUTH_TOKEN",
  "MAIL_PASSWORD",
  "BREVO_API_KEY",
  "EXECUTION_CONTROL_KEY",
];
export async function secretEnvironment(input, reader = readFile) {
  const environment = { ...input };
  const caFile = input.EXECUTION_REDIS_TLS_CA_PEM_FILE;
  if (caFile) {
    if (
      input.EXECUTION_REDIS_TLS_CA_PEM !== undefined ||
      !/^\/run\/secrets\/[a-z0-9_-]+$/.test(caFile)
    )
      throw Error("Conflicting or invalid Redis trust source.");
    const ca = String(await reader(caFile, "utf8"));
    if (
      ca.length > 32768 ||
      !/-----BEGIN CERTIFICATE-----/.test(ca) ||
      /PRIVATE KEY/.test(ca)
    )
      throw Error("Invalid Redis CA bundle.");
    environment.EXECUTION_REDIS_TLS_CA_PEM = ca;
    delete environment.EXECUTION_REDIS_TLS_CA_PEM_FILE;
  }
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
