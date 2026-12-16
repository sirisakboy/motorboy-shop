import type { AIConfig } from '../types/chat';

type LegacyAIConfig = Omit<AIConfig, 'provider'> & {
  provider?: unknown;
  [key: string]: unknown;
};

// Old releases let a provider key be stored in browser localStorage. Remove those fields on upgrade.
const CLIENT_SECRET_FIELDS = ['geminiApiKey', 'geminiModel', 'apiKey', 'api_key', 'GEMINI_API_KEY'] as const;

/** Pin the supported route and erase any legacy client-side AI key/model configuration. */
export function migrateAIConfig(config: AIConfig): AIConfig | null {
  const legacy = config as unknown as LegacyAIConfig;
  const hasLegacySecret = CLIENT_SECRET_FIELDS.some((key) =>
    Object.prototype.hasOwnProperty.call(legacy, key),
  );
  if (legacy.provider === 'gemini' && !hasLegacySecret) return null;

  const clean: Record<string, unknown> = { ...legacy, provider: 'gemini' };
  for (const key of CLIENT_SECRET_FIELDS) delete clean[key];
  return clean as unknown as AIConfig;
}
