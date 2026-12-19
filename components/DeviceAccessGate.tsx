import React, { useLayoutEffect, useState } from 'react';
import { ChevronRight, Phone, ShieldAlert } from 'lucide-react';
import { useLocation } from 'react-router-dom';

let sessionFingerprint: Promise<string | null> | null = null;
const fingerprintForSession = () => {
  if (!sessionFingerprint) {
    sessionFingerprint = import('@fingerprintjs/fingerprintjs')
      .then((module) => module.default.load({ monitoring: false }))
      .then((agent) => agent.get())
      .then((result) => result.visitorId || null)
      .catch(() => null);
  }
  return sessionFingerprint;
};

export type DeviceAccessResult = 'allowed' | 'blocked' | 'unavailable';

/** Establishes the signed first-party credentials required by booking APIs. */
export const ensureDeviceAccess = async (): Promise<DeviceAccessResult> => {
  if (import.meta.env.DEV) return 'allowed';
  try {
    const fingerprint = await fingerprintForSession();
    const response = await fetch('/api/device-access', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fingerprint }),
    });
    if (response.status === 403) return 'blocked';
    if (!response.ok) return 'unavailable';
    const data = await response.json().catch(() => null);
    if (data?.allowed !== true || typeof data.deviceId !== 'string') return 'unavailable';
    try { localStorage.setItem('fastpointcab-device-id', data.deviceId); } catch { /* Cookies remain authoritative. */ }
    return 'allowed';
  } catch {
    return 'unavailable';
  }
};

const AccessBlocked: React.FC = () => (
  <main className="flex min-h-[100dvh] items-center justify-center bg-white px-6 py-8 text-center">
    <div className="w-full max-w-[480px]">
      <ShieldAlert aria-hidden="true" className="mx-auto mb-6 h-14 w-14 text-red-600" strokeWidth={1.8} />
      <h1 className="mb-4 text-[clamp(28px,6vw,38px)] font-extrabold text-black">Access Blocked</h1>
      <p className="mb-4 text-base leading-relaxed text-gray-600">Your device has been blocked due to suspicious booking activity.</p>
      <p className="my-6 text-base font-semibold leading-relaxed text-red-600">Fraudulent bookings may be reported to the police for investigation.</p>
      <p className="text-base leading-relaxed text-gray-600">If you believe this is a mistake, contact customer care.</p>
      <a href="tel:+914223596446" className="mx-auto mt-7 flex max-w-[300px] items-center gap-3 rounded-full border border-gray-200 bg-white p-2.5 text-left text-black no-underline">
        <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-green-100 text-green-600"><Phone aria-hidden="true" size={20} /></span>
        <span><span className="text-xs text-gray-500">Customer Care</span><br /><strong className="whitespace-nowrap text-base">+91 422-3596446</strong></span>
        <ChevronRight aria-hidden="true" className="ml-auto shrink-0 text-gray-400" size={19} />
      </a>
    </div>
  </main>
);

export const DeviceAccessGate: React.FC<React.PropsWithChildren> = ({ children }) => {
  const { pathname } = useLocation();
  const [state, setState] = useState<'allowed' | 'blocked'>('allowed');

  useLayoutEffect(() => {
    if (import.meta.env.DEV) { setState('allowed'); return; }
    let active = true;
    void ensureDeviceAccess().then((result) => {
      // A network/configuration failure is not evidence of a blocked device.
      // Keep the site usable; booking APIs perform their own mandatory check.
      if (active && result === 'blocked') setState('blocked');
    });
    return () => { active = false; };
  }, [pathname]);

  if (state === 'blocked') return <AccessBlocked />;
  return <>{children}</>;
};
