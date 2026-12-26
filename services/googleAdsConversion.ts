const CONVERSION_PREFIX = 'fastpointcab-booking-conversion:';
const firedBookingIds = new Set<string>();
const CONVERSION_SEND_TO = 'AW-17693607921/_BuDCLCI_tEdEPGP_PRB';

type BookingCustomerData = {
  phone: string;
  email?: string;
};

const normalizeIndianPhone = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  return null;
};

const sha256 = async (value: string) => {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

// Called only after the booking API (or its status check) confirms persistence.
export const trackSuccessfulBookingConversion = async (bookingId: string, customer: BookingCustomerData) => {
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
    const userData: Record<string, string> = {};
    const phone = normalizeIndianPhone(customer.phone);
    if (phone) userData.phone_number = await sha256(phone);

    if (customer.email?.trim()) {
      userData.email = await sha256(customer.email.trim().toLowerCase());
    }

    // In-page Enhanced Conversions data must be set before the existing conversion event.
    // Values are normalized and SHA-256 hashed locally; no customer data is logged or placed
    // in a URL/analytics parameter. The booking form is the site's existing first-party
    // customer-data collection point and this runs only after confirmed persistence.
    if (Object.keys(userData).length > 0) googleTag('set', 'user_data', userData);
    googleTag('event', 'conversion', {
      send_to: CONVERSION_SEND_TO,
      transaction_id: bookingId,
    });
  } catch { /* Ads tracking must never affect a confirmed booking. */ }
};
