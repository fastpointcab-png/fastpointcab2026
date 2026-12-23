export type WorkerEnv = {
  ASSETS?: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
  GOOGLE_SCRIPT_URL?: string;
  VITE_GOOGLE_SCRIPT_URL?: string;
  BREVO_API_KEY?: string;
  BREVO_SENDER_EMAIL?: string;
  VISITOR_TRACKING_URL?: string;
  VISITOR_TRACKING_SECRET?: string;
  DEVICE_SIGNING_SECRET?: string;
  BLOCKED_DEVICE_IDS?: string;
  BLOCKED_FINGERPRINTS?: string;
};

/** The small request shape retained by the API tests and legacy exports. */
export type ApiRequest = {
  method: string;
  headers?: Record<string, string | undefined>;
  query?: Record<string, string | undefined>;
  body?: any;
};

export type ApiResponse = {
  setHeader(name: string, value: string | string[]): ApiResponse;
  status(code: number): ApiResponse;
  json(body: unknown): void;
  end(): void;
};

export const envValue = (env: WorkerEnv | undefined, name: keyof WorkerEnv): string => {
  const value = env?.[name];
  if (typeof value === 'string') return value;
  // Kept only for the existing Node test suite and Vercel rollback deployment.
  return typeof process !== 'undefined' ? process.env[name] || '' : '';
};

/** Prefer the private Worker binding while retaining the existing Vercel/Vite name as a fallback. */
export const googleScriptUrl = (env?: WorkerEnv): string =>
  envValue(env, 'GOOGLE_SCRIPT_URL') || envValue(env, 'VITE_GOOGLE_SCRIPT_URL');
