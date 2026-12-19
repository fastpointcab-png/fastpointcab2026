import React, { useLayoutEffect, useState } from 'react';
import { ChevronRight, Phone, ShieldAlert } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../i18n';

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
  const { t } = useLanguage();
  const [state, setState] = useState<'checking' | 'allowed' | 'blocked' | 'error'>('checking');
  const [retry, setRetry] = useState(0);

  useLayoutEffect(() => {
    if (import.meta.env.DEV) { setState('allowed'); return; }
    let active = true;
    const controller = new AbortController();
    setState('checking');
    void (async () => {
      try {
        const fingerprint = await fingerprintForSession();
        const response = await fetch('/api/device-access', {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fingerprint }),
        });
        if (!active) return;
        if (response.status === 403) { setState('blocked'); return; }
        if (!response.ok) { setState('error'); return; }
        const data = await response.json();
        if (!active || data.allowed !== true || typeof data.deviceId !== 'string') { setState('error'); return; }
        try { localStorage.setItem('fastpointcab-device-id', data.deviceId); } catch { /* Cookies remain authoritative. */ }
        setState('allowed');
      } catch {
        if (active) setState('error');
      }
    })();
    return () => { active = false; controller.abort(); };
  }, [pathname, retry]);

  if (state === 'blocked') return <AccessBlocked />;
  if (state === 'error') return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-white px-6 text-center">
      <p className="text-base text-gray-700">{t('Unable to verify website access right now. Please retry.')}</p>
      <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-4 rounded-lg bg-[#FF5F68] px-5 py-3 font-bold text-white">{t('Retry')}</button>
    </main>
  );
  if (state === 'checking') return <div className="min-h-[100dvh] bg-white" aria-hidden="true" />;
  return <>{children}</>;
};
