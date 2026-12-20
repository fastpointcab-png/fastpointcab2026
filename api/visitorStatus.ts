import { checkDeviceAccess } from '../security/deviceAccess.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const updateVisitorStatus = async (req: any, status: 'Booked' | 'Abandoned') => {
  const visitId = req.body?.visitId;
  const url = process.env.VISITOR_TRACKING_URL;
  const secret = process.env.VISITOR_TRACKING_SECRET;
  const access = checkDeviceAccess(req.headers?.cookie);
  if (typeof visitId !== 'string' || !UUID.test(visitId) || !url || !secret || access.state !== 'allowed') return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    try {
      const response = await fetch(url, {
        method: 'POST', headers: { 'content-type': 'text/plain' }, signal: controller.signal,
        body: JSON.stringify({ action: 'visitorStatus', secret, visitId, device_id: access.deviceId, bookingStatus: status }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.result !== 'success')
        console.error('Visitor status update rejected', response.status, result?.error || 'Invalid response');
    } catch (error) {
      console.error('Visitor status update unavailable', error instanceof Error ? error.name : 'UnknownError');
    } finally { clearTimeout(timeout); }
};
