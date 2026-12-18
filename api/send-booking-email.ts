import { sendBrevoNotification, validEmailContent } from './booking-delivery';

const MAX_PAYLOAD_BYTES = 150_000;
const REQUEST_TIMEOUT_MS = 6000;
const validateBrevoRequest = (req: any) => {
  const origin = req.headers?.origin;
  const allowedOrigin = !origin || /^(https?:\/\/)(www\.)?fastpointcab\.in$/.test(origin) || /^https?:\/\/localhost(?::\d+)?$/.test(origin) || /^https?:\/\/127\.0\.0\.1(?::\d+)?$/.test(origin);
  if (!allowedOrigin) return { ok: false, status: 403, error: 'Request origin not allowed' };
  if (JSON.stringify(req.body || {}).length > MAX_PAYLOAD_BYTES) return { ok: false, status: 413, error: 'Request payload is too large' };
  return { ok: true as const };
};

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const requestCheck = validateBrevoRequest(req);
  if (!requestCheck.ok) {
    res.status(requestCheck.status).json({ error: requestCheck.error });
    return;
  }

  const emailContent = req.body?.emailContent;
  const bookingDetails = req.body?.bookingDetails;
  const bookingId = typeof req.body?.bookingId === 'string' ? req.body.bookingId : '';
  const scriptUrl = process.env.GOOGLE_SCRIPT_URL || process.env.VITE_GOOGLE_SCRIPT_URL;

  if (!bookingId || bookingId.length > 100 || !scriptUrl || !validEmailContent(emailContent) || !/^.*ABANDONED LEAD:\s/.test(emailContent.subject) || !bookingDetails || typeof bookingDetails.phone !== 'string' || !/^[6-9]\d{9}$/.test(bookingDetails.phone) || typeof bookingDetails.pickup !== 'string' || bookingDetails.pickup.length === 0 || bookingDetails.pickup.length > 500) {
    res.status(400).json({ error: 'Invalid booking email request' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const sheetResponse = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ ...bookingDetails, bookingId, timestamp: new Date().toISOString() }),
      signal: controller.signal,
    });
    const sheetText = await sheetResponse.text();
    let sheetBody: any = {};
    try { sheetBody = sheetText ? JSON.parse(sheetText) : {}; } catch { /* Non-JSON is not proof of persistence. */ }
    if (!sheetResponse.ok || sheetBody?.success === false || sheetBody?.ok === false || sheetBody?.error) {
      res.status(502).json({ error: 'Booking could not be recorded', bookingId, uncertain: !sheetResponse.ok });
      return;
    }
    const acknowledged = sheetBody?.persisted === true || sheetBody?.success === true || sheetBody?.ok === true;
    if (!acknowledged || (sheetBody?.bookingId && sheetBody.bookingId !== bookingId)) {
      console.error('Abandoned booking sheet response did not verify persistence', { bookingId });
      res.status(502).json({ error: 'Booking status is uncertain', bookingId, uncertain: true });
      return;
    }
    const email = sheetBody?.duplicate !== true
      ? await sendBrevoNotification(bookingId, emailContent, 'abandoned')
      : { accepted: false, messageId: undefined };
    res.status(201).json({ ok: true, bookingId, persisted: true, emailAccepted: email.accepted, emailMessageId: 'messageId' in email ? email.messageId : undefined });
  } catch (error) {
    console.error('Abandoned booking persistence or email request failed', {
      bookingId,
      error: error instanceof Error ? error.name : 'UnknownError',
    });
    res.status(502).json({ error: 'Booking notification service unavailable', bookingId, uncertain: true });
  } finally {
    clearTimeout(timeout);
  }
}
