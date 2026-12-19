import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { build } from 'esbuild';

const load = async (entryPoint, mockVercel = false) => {
  const plugins = mockVercel ? [{
    name: 'mock-vercel-next',
    setup(builder) {
      builder.onResolve({ filter: /^@vercel\/functions$/ }, () => ({ path: 'vercel-next', namespace: 'mock' }));
      builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: "export const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } });", loader: 'js' }));
    },
  }] : [];
  const bundle = await build({ entryPoints: [entryPoint], bundle: true, platform: 'node', format: 'esm', write: false, plugins });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
};
const access = await load('security/deviceAccess.ts');
const issueAccess = (await load('api/device-access.ts')).default;
const middleware = (await load('middleware.ts', true)).default;
const createBooking = (await load('api/create-booking.ts')).default;
const saveAbandoned = (await load('api/send-booking-email.ts')).default;
process.env.DEVICE_SIGNING_SECRET = randomBytes(32).toString('base64url');
const deviceId = 'a0b1c2d3-1234-4567-89ab-123456789abc';
const fingerprint = 'abcdef0123456789abcdef0123456789';
const cookie = (name, value) => `${name}=${encodeURIComponent(value)}`;
const signedCookies = () => `${cookie(access.DEVICE_COOKIE, access.signedCredential('device', deviceId))}; ${cookie(access.FINGERPRINT_COOKIE, access.signedCredential('fingerprint', fingerprint))}`;
const response = () => ({
  headers: {}, setHeader(name, value) { this.headers[name] = value; return this; },
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});

test('device credentials are signed, issued, and reusable', () => {
  const res = response();
  issueAccess({ method: 'POST', headers: { 'x-forwarded-proto': 'https' }, body: { fingerprint } }, res);
  assert.equal(res.code, 200);
  assert.match(res.body.deviceId, /^[0-9a-f-]{36}$/);
  const cookies = res.headers['Set-Cookie'];
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((item) => item.includes('HttpOnly') && item.includes('Secure')));
  const sentCookie = cookies.map((item) => item.split(';')[0]).join('; ');
  const reused = response();
  issueAccess({ method: 'POST', headers: { cookie: sentCookie, 'x-forwarded-proto': 'https' }, body: { fingerprint } }, reused);
  assert.equal(reused.body.deviceId, res.body.deviceId);
});

test('empty lists allow; tampered credentials and missing device credentials fail', () => {
  delete process.env.BLOCKED_DEVICE_IDS;
  delete process.env.BLOCKED_FINGERPRINTS;
  assert.equal(access.checkDeviceAccess(signedCookies()).state, 'allowed');
  assert.equal(access.checkDeviceAccess('').state, 'missing');
  assert.equal(access.checkDeviceAccess(signedCookies().replace(deviceId, 'b0b1c2d3-1234-4567-89ab-123456789abc')).state, 'invalid');
});

test('device and fingerprint lists trim, deduplicate, and block independently', () => {
  process.env.BLOCKED_DEVICE_IDS = ` invalid, ${deviceId}, ${deviceId} `;
  assert.equal(access.checkDeviceAccess(signedCookies()).state, 'blocked');
  delete process.env.BLOCKED_DEVICE_IDS;
  process.env.BLOCKED_FINGERPRINTS = ` wrong, ${fingerprint}, ${fingerprint} `;
  assert.equal(access.checkDeviceAccess(signedCookies()).state, 'blocked');
  delete process.env.BLOCKED_FINGERPRINTS;
});

test('blocked fingerprint is detected after cookies and storage are cleared', () => {
  process.env.BLOCKED_FINGERPRINTS = fingerprint;
  const res = response();
  issueAccess({ method: 'POST', headers: {}, body: { fingerprint } }, res);
  assert.equal(res.code, 403);
  assert.equal(res.headers['Set-Cookie'], undefined);
  delete process.env.BLOCKED_FINGERPRINTS;
});

test('middleware serves only blocked content for a blocked direct URL', () => {
  process.env.BLOCKED_DEVICE_IDS = deviceId;
  const result = middleware(new Request('https://fastpointcab.in/fleet', { headers: { cookie: signedCookies() } }));
  assert.equal(result.status, 403);
  assert.match(result.headers.get('content-type'), /text\/html/);
  delete process.env.BLOCKED_DEVICE_IDS;
});

test('middleware passes normal direct requests with empty block lists', () => {
  delete process.env.BLOCKED_DEVICE_IDS;
  delete process.env.BLOCKED_FINGERPRINTS;
  const result = middleware(new Request('https://fastpointcab.in/fleet', { headers: { cookie: signedCookies() } }));
  assert.equal(result.headers.get('x-middleware-next'), '1');
});

test('middleware returns a controlled response when signing configuration is missing', () => {
  const key = process.env.DEVICE_SIGNING_SECRET;
  const originalError = console.error;
  try {
    delete process.env.DEVICE_SIGNING_SECRET;
    console.error = () => {};
    const result = middleware(new Request('https://fastpointcab.in/fleet'));
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('cache-control'), 'no-store');
  } finally {
    process.env.DEVICE_SIGNING_SECRET = key;
    console.error = originalError;
  }
});

test('missing signing secret is a temporary validation failure, not a confirmed block', () => {
  const key = process.env.DEVICE_SIGNING_SECRET;
  delete process.env.DEVICE_SIGNING_SECRET;
  const res = response();
  issueAccess({ method: 'POST', headers: {}, body: { fingerprint } }, res);
  assert.equal(res.code, 503);
  process.env.DEVICE_SIGNING_SECRET = key;
});

test('blocked and unsigned booking requests cannot reach Sheets or Brevo', async () => {
  let sideEffects = 0;
  globalThis.fetch = async () => { sideEffects++; throw Error('Must not run'); };
  process.env.GOOGLE_SCRIPT_URL = 'https://sheet.test';
  const body = {
    bookingId: 'test-lead',
    bookingDetails: { leadId: 'test-lead', phone: '9876543210', pickup: 'Pickup', drop: 'Drop', vehicleType: 'Mini', tripType: 'Local' },
    emailContent: { sender: { email: 'fastpointcab@gmail.com' }, to: [{ email: 'fastpointcab@gmail.com' }], subject: 'ABANDONED LEAD: test', htmlContent: '<p>Test</p>' },
  };
  const missing = response();
  await createBooking({ method: 'POST', headers: {}, body }, missing);
  assert.equal(missing.code, 403);
  process.env.BLOCKED_FINGERPRINTS = fingerprint;
  const blocked = response();
  await saveAbandoned({ method: 'POST', headers: { cookie: signedCookies() }, body }, blocked);
  assert.equal(blocked.code, 403);
  assert.equal(sideEffects, 0);
  delete process.env.BLOCKED_FINGERPRINTS;
});
