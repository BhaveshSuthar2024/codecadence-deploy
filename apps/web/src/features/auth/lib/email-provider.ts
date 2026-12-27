// Only well-known webmail providers, matched by exact domain. Anything else gets no "Open email" button.
const PROVIDERS = new Map<string, string>([
  ["gmail.com", "https://mail.google.com"],
  ["googlemail.com", "https://mail.google.com"],
  ["outlook.com", "https://outlook.live.com/mail"],
  ["hotmail.com", "https://outlook.live.com/mail"],
  ["live.com", "https://outlook.live.com/mail"],
  ["yahoo.com", "https://mail.yahoo.com"],
  ["icloud.com", "https://www.icloud.com/mail"],
  ["proton.me", "https://mail.proton.me"],
  ["protonmail.com", "https://mail.proton.me"],
]);

export function getEmailProviderUrl(email?: string): string | undefined {
  const domain = email?.split("@")[1]?.toLowerCase();
  return domain ? PROVIDERS.get(domain) : undefined;
}
