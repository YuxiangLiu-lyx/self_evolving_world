/**
 * Provider configuration of a local run: one provider and model per role. A configuration is
 * safe to save with a run; it never holds a key (see `provider-keys.ts`).
 */
export const ROLES = ['decision', 'world', 'developer'] as const;
export type RoleId = (typeof ROLES)[number];
export const PROVIDER_KINDS = [
  'chatgpt-signin',
  'openai-compatible',
  'anthropic',
] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];
/** Optional reasoning effort: Anthropic `output_config.effort`, OpenAI `reasoning_effort`. */
export const EFFORTS = ['low', 'medium', 'high'] as const;
export type Effort = (typeof EFFORTS)[number];

export interface ProviderConfig {
  kind: ProviderKind;
  model: string;
  /** Required for openai-compatible (for example `https://api.openai.com/v1`); optional for
   * anthropic (a gateway or proxy; `https://api.anthropic.com` otherwise). */
  baseUrl?: string;
  effort?: Effort;
}

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/;
/** Fields that would carry a secret; a saved configuration must never contain one. */
const SECRET_FIELDS = /key|token|secret|password|authorization|bearer/i;

/** Validate a role's provider configuration. Keys are refused: they travel separately. */
export function parseProviderConfig(
  value: unknown,
  role: RoleId,
): ProviderConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`The ${role} provider must be an object.`);
  const raw = value as Record<string, unknown>;
  const secret = Object.keys(raw).find((k) => SECRET_FIELDS.test(k));
  if (secret)
    throw new Error(
      `The ${role} provider configuration has a "${secret}" field; keys are entered separately and never saved.`,
    );
  const unknown = Object.keys(raw).filter(
    (k) => !['kind', 'model', 'baseUrl', 'effort'].includes(k),
  );
  if (unknown.length)
    throw new Error(`Unknown ${role} provider fields: ${unknown.join(', ')}.`);
  const kind = raw.kind;
  if (!PROVIDER_KINDS.includes(kind as ProviderKind))
    throw new Error(
      `The ${role} provider kind must be one of ${PROVIDER_KINDS.join(', ')}.`,
    );
  if (typeof raw.model !== 'string' || !MODEL.test(raw.model))
    throw new Error(`The ${role} model name is missing or invalid.`);
  const config: ProviderConfig = {
    kind: kind as ProviderKind,
    model: raw.model,
  };
  if (raw.baseUrl !== undefined && raw.baseUrl !== '') {
    if (config.kind === 'chatgpt-signin')
      throw new Error('The ChatGPT sign-in provider takes no base URL.');
    config.baseUrl = parseBaseUrl(raw.baseUrl, role);
  } else if (config.kind === 'openai-compatible')
    throw new Error(`The ${role} openai-compatible provider needs a base URL.`);
  if (raw.effort !== undefined && raw.effort !== '') {
    if (!EFFORTS.includes(raw.effort as Effort))
      throw new Error(
        `The ${role} effort must be one of ${EFFORTS.join(', ')}.`,
      );
    if (config.kind === 'chatgpt-signin')
      throw new Error('The ChatGPT sign-in provider takes no effort setting.');
    config.effort = raw.effort as Effort;
  }
  return config;
}

/** An http(s) URL without credentials, query or fragment, without a trailing slash. */
export function parseBaseUrl(value: unknown, role: RoleId): string {
  if (typeof value !== 'string')
    throw new Error(`The ${role} base URL must be text.`);
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`The ${role} base URL is not a URL.`);
  }
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error(`The ${role} base URL must use http or https.`);
  if (url.username || url.password || url.search || url.hash)
    throw new Error(
      `The ${role} base URL must not contain credentials, a query or a fragment; enter the key separately.`,
    );
  return url.toString().replace(/\/+$/, '');
}

/** Short label of a configuration for logs and ledgers. */
export const providerLabel = (config: ProviderConfig): string =>
  `${config.kind}:${config.model}`;

/**
 * The environment variable that may hold a role's key: the role-specific
 * `SEW_DECISION_API_KEY`, `SEW_WORLD_API_KEY` or `SEW_DEVELOPER_API_KEY` first, then
 * `ANTHROPIC_API_KEY` for anthropic, `OPENAI_API_KEY` for api.openai.com and
 * `OPENROUTER_API_KEY` for openrouter.ai. Local servers need no key.
 */
export function environmentKeyName(
  role: RoleId,
  config: ProviderConfig,
  env: Record<string, string | undefined>,
): string | undefined {
  const specific = `SEW_${role.toUpperCase()}_API_KEY`;
  if (env[specific]) return specific;
  if (config.kind === 'anthropic')
    return env.ANTHROPIC_API_KEY ? 'ANTHROPIC_API_KEY' : undefined;
  if (config.kind === 'openai-compatible' && config.baseUrl) {
    const host = new URL(config.baseUrl).hostname;
    if (host === 'api.openai.com')
      return env.OPENAI_API_KEY ? 'OPENAI_API_KEY' : undefined;
    if (host === 'openrouter.ai' || host.endsWith('.openrouter.ai'))
      return env.OPENROUTER_API_KEY ? 'OPENROUTER_API_KEY' : undefined;
  }
  return undefined;
}
