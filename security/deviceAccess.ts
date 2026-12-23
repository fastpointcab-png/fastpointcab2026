import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { envValue, type WorkerEnv } from '../api/runtime.js';

export const DEVICE_COOKIE = 'fp_device';
export const FINGERPRINT_COOKIE = 'fp_fingerprint';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FINGERPRINT = /^[0-9a-f]{16,64}$/i;

export const validDeviceId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);
export const validFingerprint = (value: unknown): value is string =>
  typeof value === 'string' && FINGERPRINT.test(value);

const signingKey = (env?: WorkerEnv) => {
  const value = envValue(env, 'DEVICE_SIGNING_SECRET');
  return /^[A-Za-z0-9_-]{43,}$/.test(value) && Buffer.from(value, 'base64url').length >= 32
    ? value : null;
};

const blockedValues = (name: 'BLOCKED_DEVICE_IDS' | 'BLOCKED_FINGERPRINTS', env?: WorkerEnv) => {
  const valid = name === 'BLOCKED_DEVICE_IDS' ? validDeviceId : validFingerprint;
  return new Set(envValue(env, name).split(',').map((value) => value.trim().toLowerCase()).filter(valid));
};

const sign = (kind: 'device' | 'fingerprint', value: string, key: string) =>
  createHmac('sha256', key).update(`${kind}:${value}`).digest('base64url');

export const signedCredential = (kind: 'device' | 'fingerprint', value: string, env?: WorkerEnv) => {
  const key = signingKey(env);
  if (!key) throw new Error('DEVICE_SIGNING_SECRET is missing or invalid');
  return `${value.toLowerCase()}.${sign(kind, value.toLowerCase(), key)}`;
};

export const cookieValue = (header: string | undefined, name: string): string | null => {
  const found = (header || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!found) return null;
  try { return decodeURIComponent(found.slice(name.length + 1)); } catch { return ''; }
};

const verifiedValue = (kind: 'device' | 'fingerprint', credential: string | null, key: string) => {
  if (credential === null) return { state: 'missing' as const, value: null };
  const dot = credential.lastIndexOf('.');
  if (dot < 1) return { state: 'invalid' as const, value: null };
  const value = credential.slice(0, dot).toLowerCase();
  const signature = credential.slice(dot + 1);
  if (!(kind === 'device' ? validDeviceId(value) : validFingerprint(value)) || !/^[A-Za-z0-9_-]{43}$/.test(signature))
    return { state: 'invalid' as const, value: null };
  const expected = Buffer.from(sign(kind, value, key));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual)
    ? { state: 'valid' as const, value }
    : { state: 'invalid' as const, value: null };
};

export type DeviceAccess =
  | { state: 'allowed'; deviceId: string; fingerprint: string | null }
  | { state: 'blocked' | 'invalid' | 'missing' | 'unconfigured' };

export const checkDeviceAccess = (cookieHeader: string | undefined, env?: WorkerEnv): DeviceAccess => {
  const key = signingKey(env);
  if (!key) return { state: 'unconfigured' };
  const device = verifiedValue('device', cookieValue(cookieHeader, DEVICE_COOKIE), key);
  const fingerprint = verifiedValue('fingerprint', cookieValue(cookieHeader, FINGERPRINT_COOKIE), key);
  if ((device.value && blockedValues('BLOCKED_DEVICE_IDS', env).has(device.value)) ||
      (fingerprint.value && blockedValues('BLOCKED_FINGERPRINTS', env).has(fingerprint.value)))
    return { state: 'blocked' };
  if (device.state === 'missing') return { state: 'missing' };
  if (device.state !== 'valid' || fingerprint.state === 'invalid') return { state: 'invalid' };
  return { state: 'allowed', deviceId: device.value, fingerprint: fingerprint.value };
};

export const isBlockedFingerprint = (value: string, env?: WorkerEnv) => blockedValues('BLOCKED_FINGERPRINTS', env).has(value.toLowerCase());
export const newDeviceId = () => randomUUID();

export const persistentCookie = (name: string, credential: string, secure: boolean) =>
  `${name}=${encodeURIComponent(credential)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
