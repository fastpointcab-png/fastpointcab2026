import {
  checkDeviceAccess, DEVICE_COOKIE, FINGERPRINT_COOKIE, isBlockedFingerprint,
  newDeviceId, persistentCookie, signedCredential, validFingerprint,
} from '../security/deviceAccess.js';
import { type WorkerEnv } from './runtime.js';

export default function handler(req: any, res: any, env?: WorkerEnv) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const access = checkDeviceAccess(req.headers?.cookie, env);
  if (access.state === 'unconfigured') return res.status(503).json({ error: 'Device validation unavailable' });
  if (access.state === 'blocked') return res.status(403).json({ error: 'Access blocked' });

  const supplied = req.body?.fingerprint;
  if (supplied != null && supplied !== '' && !validFingerprint(supplied))
    return res.status(400).json({ error: 'Invalid browser fingerprint' });
  const fingerprint = validFingerprint(supplied) ? supplied.toLowerCase() : access.state === 'allowed' ? access.fingerprint : null;
  if (fingerprint && isBlockedFingerprint(fingerprint, env)) return res.status(403).json({ error: 'Access blocked' });

  const deviceId = access.state === 'allowed' ? access.deviceId : newDeviceId();
  const secure = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0] === 'https' || req.headers?.['cf-connecting-ip'] !== undefined;
  const cookies = [persistentCookie(DEVICE_COOKIE, signedCredential('device', deviceId, env), secure)];
  if (fingerprint) cookies.push(persistentCookie(FINGERPRINT_COOKIE, signedCredential('fingerprint', fingerprint, env), secure));
  res.setHeader('Set-Cookie', cookies);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ allowed: true, deviceId });
}
