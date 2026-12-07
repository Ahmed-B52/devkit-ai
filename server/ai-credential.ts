import { blockedHostnameReason, normalizeHost } from "../shared/security/ssrf";

export function getServerCredential(): { key: string; origin: string } | undefined {
  const key = process.env.DEVKIT_PROVIDER_KEY?.trim() ?? "";
  const configuredHost = process.env.DEVKIT_PROVIDER_HOST ?? "";
  if (key.length < 8 || blockedHostnameReason(configuredHost)) return undefined;
  return { key, origin: `https://${normalizeHost(configuredHost)}` };
}
