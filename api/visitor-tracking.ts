import { isIP } from 'node:net';
import { checkDeviceAccess } from '../security/deviceAccess.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FIELDS = ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'campaignid', 'adgroupid', 'keyword'] as const;
const bounded = (value: unknown, max = 150) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').slice(0, max) : '';
const publicUrl = (value: unknown) => {
  try {
    const url = new URL(bounded(value, 1000));
    return /^https?:$/.test(url.protocol) ? `${url.origin}${url.pathname}`.slice(0, 500) : '';
  } catch { return ''; }
};

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (Number(req.headers?.['content-length'] || 0) > 4096 || JSON.stringify(req.body || {}).length > 4096)
    return res.status(413).json({ ok: false });
  const access = checkDeviceAccess(req.headers?.cookie);
  if (access.state === 'blocked') return res.status(403).json({ ok: false });
  if (access.state !== 'allowed') return res.status(204).end();
  const url = process.env.VISITOR_TRACKING_URL;
  const secret = process.env.VISITOR_TRACKING_SECRET;
  if (!url || !secret || process.env.VERCEL !== '1') return res.status(204).end();
  // Vercel's ipAddress helper reads x-real-ip. Only use it in the Vercel runtime;
  // never fall back to a client-supplied JSON field or an arbitrary forwarded chain.
  const realIp = req.headers?.['x-real-ip'];
  const ip = typeof realIp === 'string' ? realIp.trim() : '';
  if (!isIP(ip)) return res.status(204).end();
  const visitId = req.body?.visitId;
  if (req.body?.action !== 'visitorTrack' || typeof visitId !== 'string' || !UUID.test(visitId))
    return res.status(400).json({ ok: false });
  const fields = Object.fromEntries(FIELDS.map((field) => [field, bounded(req.body[field])]));
  const agent = bounded(req.headers?.['user-agent'], 500);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'text/plain' }, signal: controller.signal,
      body: JSON.stringify({ action: 'visitorTrack', secret, visitId, ip, device_id: access.deviceId,
        landingPage: publicUrl(req.body.landingPage), referrer: publicUrl(req.body.referrer), userAgent: agent, ...fields }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.result !== 'success') {
      console.error('Visitor tracking rejected by Apps Script', response.status, result?.error || 'Invalid response');
      return res.status(503).json({ ok: false });
    }
  } catch (error) {
    console.error('Visitor tracking unavailable', error instanceof Error ? error.name : 'UnknownError');
    return res.status(503).json({ ok: false });
  } finally { clearTimeout(timeout); }
  return res.status(204).end();
}
