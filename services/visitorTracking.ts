const KEY = 'fastpointcab-visit';
const IDLE_MS = 30 * 60 * 1000;
type Visit = { id: string; lastSeen: number; click: string; landingPage: string; referrer: string; params: Record<string, string>; tracked?: boolean };
let inFlightId = '';

const cleanUrl = (value: string) => {
  try { const url = new URL(value); return `${url.origin}${url.pathname}`.slice(0, 500); }
  catch { return ''; }
};

const trackingParams = () => {
  const query = new URLSearchParams(location.search);
  const names = ['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'campaignid', 'adgroupid', 'keyword'];
  return Object.fromEntries(names.map((name) => [name, (query.get(name) || '').slice(0, 150)]));
};

export const currentVisitId = () => {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) || 'null') as Visit | null;
    if (!stored || Date.now() - stored.lastSeen > IDLE_MS) trackVisit();
    const current = JSON.parse(sessionStorage.getItem(KEY) || 'null') as Visit | null;
    return current?.id || '';
  } catch { return ''; }
};

export const trackVisit = () => {
  try {
    const now = Date.now();
    const params = trackingParams();
    const click = params.gclid || params.gbraid || params.wbraid || '';
    let stored: Visit | null = null;
    try { stored = JSON.parse(sessionStorage.getItem(KEY) || 'null') as Visit | null; } catch { /* New visit. */ }
    const fresh = !stored || now - stored.lastSeen > IDLE_MS || Boolean(click && click !== stored.click);
    const visit: Visit = fresh ? {
      id: crypto.randomUUID(), lastSeen: now, click,
      landingPage: cleanUrl(location.href), referrer: cleanUrl(document.referrer), params,
    } : { ...stored, lastSeen: now };
    sessionStorage.setItem(KEY, JSON.stringify(visit));
    if (visit.tracked || inFlightId === visit.id) return;
    inFlightId = visit.id;
    void fetch('/api/visitor-tracking', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'visitorTrack', visitId: visit.id, landingPage: visit.landingPage, referrer: visit.referrer, ...visit.params }),
    }).then((response) => {
      if (!response.ok) return;
      const current = JSON.parse(sessionStorage.getItem(KEY) || 'null') as Visit | null;
      if (current?.id === visit.id) sessionStorage.setItem(KEY, JSON.stringify({ ...current, tracked: true }));
    }).catch(() => { /* Tracking must never affect access. */ }).finally(() => { inFlightId = ''; });
  } catch { /* Storage or crypto may be unavailable. */ }
};
