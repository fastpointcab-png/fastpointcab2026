import { checkDeviceAccess } from '../security/deviceAccess.js';
import { updateVisitorStatus } from './visitorStatus.js';
import { envValue, googleScriptUrl, type WorkerEnv } from './runtime.js';

type EmailContent = {
  sender: { name?: string; email: string };
  to: { name?: string; email: string }[];
  subject: string;
  htmlContent: string;
};

const validEmailContent = (content: any): content is EmailContent =>
  Boolean(content && typeof content === 'object' &&
    content.sender?.email === 'fastpointcab@gmail.com' &&
    Array.isArray(content.to) && content.to.length === 1 &&
    content.to[0]?.email === 'fastpointcab@gmail.com' &&
    typeof content.subject === 'string' && content.subject.length > 0 && content.subject.length <= 240 &&
    typeof content.htmlContent === 'string' && content.htmlContent.length > 0 && content.htmlContent.length <= 120_000);

const sendBrevoNotification = async (bookingId: string, content: EmailContent, kind: 'confirmed' | 'abandoned', env?: WorkerEnv) => {
  const apiKey = envValue(env, 'BREVO_API_KEY');
  if (!apiKey) {
    console.error('Booking email not sent: BREVO_API_KEY is missing', { bookingId, kind });
    return { accepted: false, reason: 'not_configured' };
  }

  // Brevo requires a verified sender. Keep the existing address as the default,
  // while allowing deployments to supply their verified sender explicitly.
  const senderEmail = envValue(env, 'BREVO_SENDER_EMAIL') || content.sender.email;
  const message = { ...content, sender: { ...content.sender, email: senderEmail } };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let retryDelayMs = 500 * attempt;
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { accept: 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(message),
        signal: controller.signal,
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        console.info('Brevo accepted booking email', { bookingId, kind, messageId: body?.messageId });
        return { accepted: true, messageId: body?.messageId };
      }
      console.error('Brevo rejected booking email', {
        bookingId, kind, attempt, status: response.status, code: body?.code, message: body?.message,
      });
      // Explicit rejection is retryable only for throttling and temporary server errors.
      if (![408, 429].includes(response.status) && response.status < 500) return { accepted: false, reason: 'rejected' };
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) retryDelayMs = Math.min(retryAfter * 1000, 10_000);
    } catch (error) {
      // A timeout or dropped response may follow a successful acceptance. Avoid
      // sending another copy when Brevo's outcome cannot be determined.
      console.error('Brevo booking email outcome uncertain', {
        bookingId, kind, attempt, error: error instanceof Error ? error.name : 'UnknownError',
      });
      return { accepted: false, reason: 'uncertain' };
    } finally {
      clearTimeout(timer);
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, retryDelayMs + Math.random() * 250));
  }
  console.error('Booking email exhausted retries; manual recovery required', { bookingId, kind });
  return { accepted: false, reason: 'retry_exhausted' };
};

const REQUEST_TIMEOUT_MS = 6000;
const MAX_PAYLOAD_BYTES = 150_000;
const validateBrevoRequest = (req: any) => {
  const origin = req.headers?.origin;
  const allowedOrigin = !origin || /^(https?:\/\/)(www\.)?fastpointcab\.in$/.test(origin) || /^https:\/\/fastpointcab2026\.fastpointcab\.workers\.dev$/.test(origin) || /^https?:\/\/localhost(?::\d+)?$/.test(origin) || /^https?:\/\/127\.0\.0\.1(?::\d+)?$/.test(origin);
  if (!allowedOrigin) return { ok: false, status: 403, error: 'Request origin not allowed' };
  if (JSON.stringify(req.body || {}).length > MAX_PAYLOAD_BYTES) return { ok: false, status: 413, error: 'Request payload is too large' };
  return { ok: true as const };
};

const withTimeout = async <T>(action: (signal: AbortSignal) => Promise<T>): Promise<T> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await action(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
};

export default async function handler(req: any, res: any, env?: WorkerEnv) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const deviceAccess = checkDeviceAccess(req.headers?.cookie, env);
  if (deviceAccess.state === 'blocked') {
    res.status(403).json({ error: 'Access blocked', uncertain: false });
    return;
  }

  const requestCheck = validateBrevoRequest(req);
  if (!requestCheck.ok) {
    res.status(requestCheck.status).json({ error: requestCheck.error, uncertain: false });
    return;
  }

  const bookingDetails = req.body?.bookingDetails;
  const emailContent = req.body?.emailContent;
  const bookingId = bookingDetails?.leadId;
  const scriptUrl = googleScriptUrl(env);

  if (
    !bookingDetails || typeof bookingDetails !== 'object' ||
    typeof bookingId !== 'string' || !bookingId || bookingId.length > 100 ||
    typeof bookingDetails.phone !== 'string' || !/^[6-9]\d{9}$/.test(bookingDetails.phone) ||
    typeof bookingDetails.pickup !== 'string' || bookingDetails.pickup.length < 1 || bookingDetails.pickup.length > 500 ||
    typeof bookingDetails.drop !== 'string' || bookingDetails.drop.length > 500 ||
    typeof bookingDetails.vehicleType !== 'string' || typeof bookingDetails.tripType !== 'string' ||
    !validEmailContent(emailContent)
  ) {
    res.status(400).json({ error: 'Booking details and booking ID are required' });
    return;
  }

  if (!scriptUrl) {
    console.error('Booking persistence is not configured');
    res.status(503).json({ error: 'Booking persistence is not configured', uncertain: false });
    return;
  }

  try {
    // The booking ID is sent to the Apps Script so its handler can treat retries
    // as idempotent. Do not move the email call ahead of this durable write.
    const { sheetResponse, sheetResponseText } = await withTimeout(async (signal) => {
      const sheetResponse = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify({
          ...bookingDetails,
          device_id: deviceAccess.state === 'allowed' ? deviceAccess.deviceId : '',
          browser_fingerprint: deviceAccess.state === 'allowed' ? deviceAccess.fingerprint || '' : '',
          bookingId,
          timestamp: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
        }),
        signal,
      });
      return { sheetResponse, sheetResponseText: await sheetResponse.text() };
    });
    let sheetResponseBody: any = null;
    try {
      sheetResponseBody = sheetResponseText ? JSON.parse(sheetResponseText) : null;
    } catch {
      // A non-JSON response is not proof of a saved row.
    }

    if (!sheetResponse.ok || sheetResponseBody?.success === false || sheetResponseBody?.ok === false || sheetResponseBody?.error) {
      console.error(`Booking persistence failed with status ${sheetResponse.status}`);
      res.status(502).json({ error: 'Booking could not be verified', bookingId, uncertain: sheetResponse.status >= 500 || sheetResponse.ok });
      return;
    }
    const acknowledged = sheetResponseBody?.persisted === true || sheetResponseBody?.success === true || sheetResponseBody?.ok === true || sheetResponseBody?.result === 'success';
    if (!acknowledged || (sheetResponseBody?.bookingId && sheetResponseBody.bookingId !== bookingId)) {
      console.error('Booking sheet response did not verify persistence', { bookingId });
      res.status(502).json({ error: 'Booking status is uncertain', bookingId, uncertain: true });
      return;
    }
    if (sheetResponseBody?.duplicate === true) {
      await updateVisitorStatus(req, 'Booked', env);
      res.status(200).json({ ok: true, bookingId, persisted: true, emailAccepted: false, duplicate: true });
      return;
    }
  } catch (error) {
    const uncertain = error instanceof Error && error.name === 'AbortError';
    console.error('Booking persistence request failed', { bookingId, uncertain: true });
    res.status(uncertain ? 504 : 502).json({
      error: 'Booking status is uncertain',
      bookingId,
      uncertain: true,
    });
    return;
  }

  // Keep the notification in this invocation: a runtime/background-task failure
  // must not silently discard the email after the booking has been saved.
  const email = await sendBrevoNotification(bookingId, emailContent, 'confirmed', env);
  await updateVisitorStatus(req, 'Booked', env);
  res.status(201).json({ ok: true, bookingId, persisted: true, emailAccepted: email.accepted, emailMessageId: 'messageId' in email ? email.messageId : undefined });
}
