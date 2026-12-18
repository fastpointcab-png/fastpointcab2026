export type EmailContent = {
  sender: { name?: string; email: string };
  to: { name?: string; email: string }[];
  subject: string;
  htmlContent: string;
};

export const validEmailContent = (content: any): content is EmailContent =>
  Boolean(content && typeof content === 'object' &&
    content.sender?.email === 'fastpointcab@gmail.com' &&
    Array.isArray(content.to) && content.to.length === 1 &&
    content.to[0]?.email === 'fastpointcab@gmail.com' &&
    typeof content.subject === 'string' && content.subject.length > 0 && content.subject.length <= 240 &&
    typeof content.htmlContent === 'string' && content.htmlContent.length > 0 && content.htmlContent.length <= 120_000);

export const sendBrevoNotification = async (bookingId: string, content: EmailContent, kind: 'confirmed' | 'abandoned') => {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    console.error('Booking email not sent: BREVO_API_KEY is missing', { bookingId, kind });
    return { accepted: false, reason: 'not_configured' };
  }

  // Brevo requires a verified sender. Keep the existing address as the default,
  // while allowing deployments to supply their verified sender explicitly.
  const senderEmail = process.env.BREVO_SENDER_EMAIL || content.sender.email;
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
