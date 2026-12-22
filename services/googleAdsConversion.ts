const CONVERSION_PREFIX = 'fastpointcab-booking-conversion:';
const firedBookingIds = new Set<string>();

// Called only after the booking API (or its status check) confirms persistence.
export const trackSuccessfulBookingConversion = (bookingId: string) => {
  if (!bookingId || firedBookingIds.has(bookingId)) return;

  const googleTag = (window as typeof window & { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof googleTag !== 'function') return;

  const key = `${CONVERSION_PREFIX}${bookingId}`;
  let storage: Storage | undefined;
  try { storage = window.localStorage; } catch { /* Fall back for restricted browsers. */ }
  if (!storage) {
    try { storage = window.sessionStorage; } catch { /* In-memory deduplication remains. */ }
  }

  try {
    if (storage?.getItem(key)) return;
    storage?.setItem(key, '1');
  } catch { /* In-memory deduplication remains. */ }

  firedBookingIds.add(bookingId);
  try {
    googleTag('event', 'conversion', {
      send_to: 'AW-17693607921/_BuDCLCI_tEdEPGP_PRB',
      transaction_id: bookingId,
    });
  } catch { /* Ads tracking must never affect a confirmed booking. */ }
};
