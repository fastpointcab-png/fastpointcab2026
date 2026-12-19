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
  <main className="flex min-h-[100dvh] items-center justify-center overflow-y-auto bg-white px-6 py-[max(32px,env(safe-area-inset-top))] text-left [padding-bottom:max(32px,env(safe-area-inset-bottom))]">
    <div className="w-full max-w-[340px]">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-[#F5F5F5]">
        <ShieldAlert aria-hidden="true" className="h-6 w-6 text-[#B91C1C]" strokeWidth={1.8} />
      </div>
      <h1 className="mb-4 text-[26px] font-bold leading-tight text-[#171717]">Access Blocked</h1>
      <p className="mb-4 text-[14px] leading-[1.5] text-[#525252]">Access to this website has been restricted due to suspicious booking activity.</p>
      <div className="mb-4 h-px w-full bg-[#E5E5E5]" />
      <p className="mb-4 text-[14px] leading-[1.5] text-[#B91C1C]">Fraudulent activity may be reported to the police for investigation.</p>
      <p className="mb-4 text-[13px] leading-[1.5] text-[#737373]">If you believe this is a mistake, contact customer care.</p>
      <a href="tel:+914223596446" className="flex w-full items-center gap-3 rounded-lg border border-[#D4D4D4] bg-white px-3 py-3 text-left text-black no-underline">
        <Phone aria-hidden="true" className="h-5 w-5 shrink-0 text-black" strokeWidth={1.8} />
        <span className="min-w-0">
          <span className="block text-[12px] leading-4 text-[#737373]">Customer Care</span>
          <strong className="block whitespace-nowrap text-[16px] font-semibold leading-6 text-black">+91 422-3596446</strong>
        </span>
        <ChevronRight aria-hidden="true" className="ml-auto h-4 w-4 shrink-0 text-[#737373]" strokeWidth={1.8} />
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
