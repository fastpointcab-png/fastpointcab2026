import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { build } from 'esbuild';

const bundleHandler = async (entryPoint) => {
const bundled = await build({
  entryPoints: [entryPoint],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
return (await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)).default;
};
const createBooking = await bundleHandler('api/create-booking.ts');
const saveAbandonedBooking = await bundleHandler('api/send-booking-email.ts');
const bookingStatus = await bundleHandler('api/booking-status.ts');
process.env.GOOGLE_SCRIPT_URL = 'https://sheet.test';
process.env.BREVO_API_KEY = 'test-key';
process.env.DEVICE_SIGNING_SECRET = randomBytes(32).toString('base64url');
const testDeviceId = 'a0b1c2d3-1234-4567-89ab-123456789abc';
const testFingerprint = 'abcdef0123456789abcdef0123456789';
const signed = (kind, value) => `${value}.${createHmac('sha256', process.env.DEVICE_SIGNING_SECRET).update(`${kind}:${value}`).digest('base64url')}`;
const deviceCookies = `fp_device=${signed('device', testDeviceId)}; fp_fingerprint=${signed('fingerprint', testFingerprint)}`;

const request = (id) => ({
  method: 'POST',
  headers: { origin: 'http://localhost:3000', cookie: deviceCookies },
  body: {
    bookingDetails: { leadId: id, phone: '9876543210', pickup: 'Pickup', drop: 'Drop', vehicleType: 'Mini', tripType: 'Local' },
    emailContent: {
      sender: { email: 'fastpointcab@gmail.com' },
      to: [{ email: 'fastpointcab@gmail.com' }],
      subject: `NEW BOOKING ${id}`,
      htmlContent: '<p>Booking</p>',
    },
  },
});
const response = () => ({
  headers: {}, setHeader(name, value) { this.headers[name] = value; return this; },
  status(code) { this.code = code; return this; },
  json(body) { this.body = body; return this; },
});
test('confirmed response follows Sheets acknowledgement and Brevo acceptance', async () => {
  let emailDone = false;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId }));
    await new Promise((resolve) => setTimeout(resolve, 120));
    emailDone = true;
    return new Response(JSON.stringify({ messageId: 'message-1' }), { status: 201 });
  };
  const res = response();
  await createBooking(request('saved-1'), res);
  assert.equal(res.code, 201);
  assert.equal(res.body.persisted, true);
  assert.equal(emailDone, true);
  assert.equal(res.body.emailAccepted, true);
});

test('existing Apps Script result success receipt triggers confirmed email with device fields', async () => {
  let emails = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') {
      const saved = JSON.parse(init.body);
      assert.equal(saved.device_id, testDeviceId);
      assert.equal(saved.browser_fingerprint, testFingerprint);
      return new Response(JSON.stringify({ result: 'success' }));
    }
    emails++;
    return new Response(JSON.stringify({ messageId: 'confirmed-result' }), { status: 201 });
  };
  const res = response();
  await createBooking(request('result-success-1'), res);
  assert.equal(res.code, 201);
  assert.equal(res.body.persisted, true);
  assert.equal(res.body.emailAccepted, true);
  assert.equal(emails, 1);
});

test('existing Apps Script result success receipt triggers abandoned email with device fields', async () => {
  let emails = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') {
      const saved = JSON.parse(init.body);
      assert.equal(saved.device_id, testDeviceId);
      assert.equal(saved.browser_fingerprint, testFingerprint);
      return new Response(JSON.stringify({ result: 'success' }));
    }
    emails++;
    return new Response(JSON.stringify({ messageId: 'abandoned-result' }), { status: 201 });
  };
  const req = request('result-success-lead-1');
  req.body.bookingId = 'result-success-lead-1';
  req.body.emailContent.subject = 'ABANDONED LEAD: 9876543210';
  const res = response();
  await saveAbandonedBooking(req, res);
  assert.equal(res.code, 201);
  assert.equal(res.body.persisted, true);
  assert.equal(res.body.emailAccepted, true);
  assert.equal(emails, 1);
});

test('duplicate abandoned Lead ID skips Brevo and drop-only eligibility is accepted', async () => {
  let emails = 0;
  globalThis.fetch = async (url) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ result: 'success', duplicate: true }));
    emails++;
    return new Response('{}', { status: 201 });
  };
  const req = request('lead-duplicate');
  req.body.bookingId = 'lead-duplicate';
  req.body.bookingDetails.pickup = '';
  req.body.bookingDetails.drop = 'Destination';
  req.body.emailContent.subject = 'ABANDONED LEAD: 9876543210';
  const res = response();
  await saveAbandonedBooking(req, res);
  assert.equal(res.code, 201);
  assert.equal(res.body.persisted, true);
  assert.equal(emails, 0);
});

test('email attempt completes in the same invocation', async () => {
  let emails = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId }));
    emails++;
    return new Response(JSON.stringify({ messageId: 'fallback-message' }), { status: 201 });
  };
  const res = response();
  await createBooking(request('no-context-1'), res);
  assert.equal(res.body.persisted, true);
  assert.equal(res.body.emailAccepted, true);
  assert.equal(emails, 1);
});

test('slow email is attempted before confirming a saved booking', async () => {
  let emailDone = false;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') {
      await new Promise((resolve) => setTimeout(resolve, 800));
      return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId }));
    }
    await new Promise((resolve) => setTimeout(resolve, 1600));
    emailDone = true;
    return new Response('{}', { status: 201 });
  };
  const res = response();
  const start = performance.now();
  await createBooking(request('timed-1'), res);
  const elapsed = performance.now() - start;
  assert.equal(res.body.persisted, true);
  assert.ok(elapsed >= 2400, `Mocked confirmation took ${elapsed.toFixed(0)}ms`);
  assert.equal(emailDone, true);
  assert.equal(res.body.emailAccepted, true);
});

test('abandoned lead is persisted before notification and awaits Brevo', async () => {
  let emailDone = false;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    emailDone = true;
    return new Response('{}', { status: 201 });
  };
  const req = request('abandoned-1');
  req.body.bookingId = 'abandoned-1';
  req.body.emailContent.subject = 'ABANDONED LEAD: 9876543210';
  const res = response();
  await saveAbandonedBooking(req, res);
  assert.equal(res.body.persisted, true);
  assert.equal(emailDone, true);
  assert.equal(res.body.emailAccepted, true);
});

test('unverified Sheets response cannot confirm a booking or send email', async () => {
  let emails = 0;
  globalThis.fetch = async (url) => {
    if (url === 'https://sheet.test') return new Response('<html>Sign in</html>');
    emails++;
    return new Response('{}', { status: 201 });
  };
  const res = response();
  await createBooking(request('unverified-1'), res);
  assert.equal(res.body.persisted, undefined);
  assert.equal(res.body.uncertain, true);
  assert.equal(emails, 0);
});

test('an upstream duplicate receipt does not trigger a second email', async () => {
  let emails = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId, duplicate: true }));
    emails++;
    return new Response('{}', { status: 201 });
  };
  const res = response();
  await createBooking(request('duplicate-1'), res);
  assert.equal(res.body.persisted, true);
  assert.equal(res.body.duplicate, true);
  assert.equal(emails, 0);
});

test('status lookup does not mistake a successful query for a saved booking', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ success: true, bookingId: 'lookup-1' }));
  const res = response();
  await bookingStatus({ method: 'GET', query: { bookingId: 'lookup-1' } }, res);
  assert.equal(res.body.found, false);
  globalThis.fetch = async () => new Response(JSON.stringify({ found: true, bookingId: 'lookup-1' }));
  await bookingStatus({ method: 'GET', query: { bookingId: 'lookup-1' } }, res);
  assert.equal(res.body.found, true);
});

test('Sheets timeout reports uncertain state without sending email', async () => {
  globalThis.fetch = async (url, init) => {
    if (url !== 'https://sheet.test') throw Error('Email should not run');
    return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
  };
  const res = response();
  await createBooking(request('timeout-1'), res);
  assert.equal(res.code, 504);
  assert.equal(res.body.uncertain, true);
});

test('Brevo temporary rejection retries, permanent rejection does not', async () => {
  let attempts = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId }));
    attempts++;
    return new Response('{}', { status: attempts < 3 ? 429 : 201 });
  };
  const res = response();
  await createBooking(request('retry-1'), res);
  assert.equal(res.body.persisted, true);
  assert.equal(attempts, 3);
  attempts = 0;
  globalThis.fetch = async (url, init) => {
    if (url === 'https://sheet.test') return new Response(JSON.stringify({ success: true, bookingId: JSON.parse(init.body).bookingId }));
    attempts++;
    return new Response('{}', { status: 400 });
  };
  await createBooking(request('rejected-1'), response());
  assert.equal(attempts, 1);
});

for (const count of [10, 25, 50, 100]) {
  test(`${count} simultaneous unique bookings retain separate IDs`, async () => {
    const written = new Set();
    const emailed = new Set();
    globalThis.fetch = async (url, init) => {
      if (url === 'https://sheet.test') {
        const id = JSON.parse(init.body).bookingId;
        written.add(id);
        return new Response(JSON.stringify({ success: true, bookingId: id }));
      }
      const id = JSON.parse(init.body).subject.replace('NEW BOOKING ', '');
      emailed.add(id);
      return new Response(JSON.stringify({ messageId: id }), { status: 201 });
    };
    const results = await Promise.all(Array.from({ length: count }, (_, i) => {
      const res = response();
      return createBooking(request(`${count}-${i}`), res).then(() => res);
    }));
    assert.equal(written.size, count);
    assert.ok(results.every((res) => res.body.persisted && written.has(res.body.bookingId)));
    assert.equal(emailed.size, count);
  });
}
