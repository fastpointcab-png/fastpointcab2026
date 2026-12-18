import { sendBrevoNotification, validEmailContent } from './booking-delivery';

const REQUEST_TIMEOUT_MS = 6000;
const MAX_PAYLOAD_BYTES = 150_000;
const validateBrevoRequest = (req: any) => {
  const origin = req.headers?.origin;
  const allowedOrigin = !origin || /^(https?:\/\/)(www\.)?fastpointcab\.in$/.test(origin) || /^https?:\/\/localhost(?::\d+)?$/.test(origin) || /^https?:\/\/127\.0\.0\.1(?::\d+)?$/.test(origin);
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

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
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
  const scriptUrl = process.env.GOOGLE_SCRIPT_URL || process.env.VITE_GOOGLE_SCRIPT_URL;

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
    const acknowledged = sheetResponseBody?.persisted === true || sheetResponseBody?.success === true || sheetResponseBody?.ok === true;
    if (!acknowledged || (sheetResponseBody?.bookingId && sheetResponseBody.bookingId !== bookingId)) {
      console.error('Booking sheet response did not verify persistence', { bookingId });
      res.status(502).json({ error: 'Booking status is uncertain', bookingId, uncertain: true });
      return;
    }
    if (sheetResponseBody?.duplicate === true) {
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
  const email = await sendBrevoNotification(bookingId, emailContent, 'confirmed');
  res.status(201).json({ ok: true, bookingId, persisted: true, emailAccepted: email.accepted, emailMessageId: 'messageId' in email ? email.messageId : undefined });
}
