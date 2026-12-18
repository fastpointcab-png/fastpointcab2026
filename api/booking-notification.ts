import { waitUntil } from '@vercel/functions';
import { sendBrevoNotification, type EmailContent } from './booking-delivery';

export const notifySavedBooking = async (
  bookingId: string,
  content: EmailContent,
  kind: 'confirmed' | 'abandoned',
): Promise<{ emailPending: boolean; emailAccepted: boolean }> => {
  const task = sendBrevoNotification(bookingId, content, kind);
  // @vercel/functions.waitUntil silently returns when the runtime has no
  // request context. In that case, finish the email attempt before returning.
  const requestContext = (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.();
  if (typeof requestContext?.waitUntil === 'function') {
    try {
      waitUntil(task.then(() => undefined));
      return { emailPending: true, emailAccepted: false };
    } catch (error) {
      console.error('Booking email background registration failed', {
        bookingId, kind, error: error instanceof Error ? error.name : 'UnknownError',
      });
    }
  } else {
    console.error('Booking email background context unavailable; awaiting delivery attempt', { bookingId, kind });
  }
  const result = await task;
  return { emailPending: false, emailAccepted: result.accepted };
};
