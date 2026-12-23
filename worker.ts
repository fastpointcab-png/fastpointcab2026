import bookingStatus from './api/booking-status.js';
import createBooking from './api/create-booking.js';
import currentTime from './api/current-time.js';
import deviceAccess from './api/device-access.js';
import sendBookingEmail from './api/send-booking-email.js';
import visitorTracking from './api/visitor-tracking.js';
import type { ApiRequest, ApiResponse, WorkerEnv } from './api/runtime.js';

type Assets = { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
type CloudflareEnv = WorkerEnv & { ASSETS: Assets };
type LegacyHandler = (req: ApiRequest, res: ApiResponse, env: WorkerEnv) => unknown;

const routes: Record<string, LegacyHandler> = {
  '/api/booking-status': bookingStatus,
  '/api/create-booking': createBooking,
  '/api/current-time': currentTime,
  '/api/device-access': deviceAccess,
  '/api/send-booking-email': sendBookingEmail,
  '/api/visitor-tracking': visitorTracking,
};

async function toLegacyRequest(request: Request): Promise<ApiRequest> {
  const url = new URL(request.url);
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
  const req: ApiRequest = { method: request.method, headers, query: Object.fromEntries(url.searchParams.entries()) };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const text = await request.text();
    if (text) {
      try { req.body = JSON.parse(text); } catch { req.body = {}; }
    } else req.body = {};
  }
  return req;
}

function runLegacy(handler: LegacyHandler, req: ApiRequest, env: WorkerEnv): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers = new Headers();
    let status = 200;
    let settled = false;
    const finish = (body?: unknown) => {
      if (settled) return;
      settled = true;
      if (body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json; charset=utf-8');
      if (!headers.has('cache-control')) headers.set('cache-control', 'no-store, max-age=0');
      resolve(new Response(body === undefined ? null : JSON.stringify(body), { status, headers }));
    };
    const response: ApiResponse = {
      setHeader(name, value) {
        if (Array.isArray(value)) { headers.delete(name); value.forEach((item) => headers.append(name, item)); }
        else headers.set(name, value);
        return response;
      },
      status(code) { status = code; return response; },
      json(body) { finish(body); },
      end() { finish(); },
    };
    Promise.resolve(handler(req, response, env)).then(() => { if (!settled) finish(); }).catch(reject);
  });
}

function withStaticHeaders(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  const path = new URL(request.url).pathname;
  if (path.startsWith('/assets/')) headers.set('cache-control', 'public, max-age=31536000, immutable');
  else if (path.startsWith('/images/')) headers.set('cache-control', 'public, max-age=604800');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function staticAssetRequest(request: Request): Request {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const isExtensionlessRoute = pathname !== '/' && !/\/[^/]*\.[^/]+$/.test(pathname);
  if (!isExtensionlessRoute) return request;
  url.pathname = `${pathname.replace(/\/?$/, '/') }index.html`;
  return new Request(url, request);
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const pathname = new URL(request.url).pathname.replace(/\/$/, '') || '/';
    const handler = routes[pathname];
    if (handler) return runLegacy(handler, await toLegacyRequest(request), env);
    return withStaticHeaders(await env.ASSETS.fetch(staticAssetRequest(request)), request);
  },
};
