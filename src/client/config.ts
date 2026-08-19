export interface ResolvedConfig {
  baseUrl: string;
  apiKey: string;
  /** Per-HTTP-request timeout in ms, applied by transport.request(). */
  timeoutMs: number;
  settingsPath: string;
  sessionCachePath: string;
}

export const DEFAULT_TIMEOUT_MS = 30_000;

interface SettingsJson {
  auth?: { api_key?: string };
  server?: { host?: string; port?: number };
}

export async function resolveConfig(overrides?: {
  baseUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
}): Promise<ResolvedConfig> {
  const home = process.env.HOME ?? "";
  const settingsPath = `${home}/.omlx/settings.json`;
  const sessionCachePath = `${home}/.cache/omlxctl/session.json`;

  let fileSettings: SettingsJson = {};
  try {
    fileSettings = await Bun.file(settingsPath).json() as SettingsJson;
  } catch {
    // file absent or unreadable — use defaults
  }

  const fileHost = fileSettings.server?.host ?? "127.0.0.1";
  const filePort = fileSettings.server?.port ?? 8000;
  const fileBaseUrl = `http://${fileHost}:${filePort}`;

  const baseUrl =
    overrides?.baseUrl ??
    process.env.OMLX_BASE_URL ??
    fileBaseUrl ??
    "http://127.0.0.1:8000";

  const apiKey =
    overrides?.apiKey ??
    process.env.OMLX_API_KEY ??
    fileSettings.auth?.api_key ??
    "";

  const envTimeout = Number(process.env.OMLX_TIMEOUT_MS);
  const timeoutMs =
    overrides?.timeoutMs ??
    (Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : undefined) ??
    DEFAULT_TIMEOUT_MS;

  return { baseUrl, apiKey, timeoutMs, settingsPath, sessionCachePath };
}
