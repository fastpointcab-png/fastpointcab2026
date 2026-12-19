import { next } from '@vercel/functions/middleware';
import { checkDeviceAccess } from './security/deviceAccess';

export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!api|assets|images|fonts|robots\\.txt|sitemap\\.xml|manifest\\.json|favicon\\.ico).*)'],
};

const blockedPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Access Blocked</title><style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font-family:Arial,sans-serif}main{min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center}.content{max-width:480px;width:100%}.shield{color:#dc2626;width:56px;height:56px;margin:0 auto 22px}h1{font-size:clamp(28px,6vw,38px);margin:0 0 14px;font-weight:800}p{color:#4b5563;font-size:16px;line-height:1.6;margin:0 0 16px}.warning{color:#dc2626;font-weight:600;margin:22px 0}.call{max-width:300px;margin:28px auto 0;display:flex;align-items:center;gap:12px;text-align:left;text-decoration:none;color:#111;border:1px solid #e5e7eb;border-radius:999px;padding:10px 14px;background:#fff}.phone{width:42px;height:42px;display:grid;place-items:center;border-radius:50%;background:#dcfce7;color:#16a34a;flex:none}.label{font-size:12px;color:#6b7280}.number{font-size:16px;font-weight:700;white-space:nowrap}.chevron{margin-left:auto;color:#9ca3af;font-size:24px}
</style></head><body><main><div class="content"><svg class="shield" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="M12 8v5m0 3h.01"/></svg><h1>Access Blocked</h1><p>Your device has been blocked due to suspicious booking activity.</p><p class="warning">Fraudulent bookings may be reported to the police for investigation.</p><p>If you believe this is a mistake, contact customer care.</p><a class="call" href="tel:+914223596446"><span class="phone">☎</span><span><span class="label">Customer Care</span><br><span class="number">+91 422-3596446</span></span><span class="chevron">›</span></a></div></main></body></html>`;

export default function middleware(request: Request) {
  try {
    const access = checkDeviceAccess(request.headers.get('cookie') || undefined);
    if (access.state === 'blocked' || access.state === 'invalid')
      return new Response(blockedPage, {
        status: 403,
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
      });
    if (access.state === 'unconfigured')
      throw new Error('DEVICE_SIGNING_SECRET is missing or invalid');
    return next();
  } catch (error) {
    console.error('Device middleware validation failed:', error);
    return new Response('Website access is temporarily unavailable. Please try again.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}
