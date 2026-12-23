import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import vm from 'node:vm';

class Sheet {
  constructor(name, rows = []) { this.name = name; this.rows = rows; this.bandings = []; this.filter = null; this.columns = 26; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map((row) => row.length)); }
  getMaxRows() { return 1000; }
  getMaxColumns() { return this.columns; }
  insertColumnsAfter(_at, amount) { this.columns += amount; }
  appendRow(row) { this.rows.push([...row]); }
  deleteRows(start, count) { this.rows.splice(start - 1, count); }
  setFrozenRows() {}
  setColumnWidth() {}
  getBandings() { return this.bandings; }
  getFilter() { return this.filter; }
  getRange(start, column, count = 1, width = 1) {
    const sheet = this;
    return {
      getValues() { return Array.from({ length: count }, (_, i) => Array.from({ length: width }, (_, j) => sheet.rows[start - 1 + i]?.[column - 1 + j] ?? '')); },
      getValue() { return sheet.rows[start - 1]?.[column - 1] ?? ''; },
      setValues(values) { values.forEach((row, i) => { const target = sheet.rows[start - 1 + i] ||= []; row.forEach((value, j) => { target[column - 1 + j] = value; }); }); return this; },
      setValue(value) { const target = sheet.rows[start - 1] ||= []; target[column - 1] = value; return this; },
      setBackground() { return this; }, setFontColor() { return this; }, setFontWeight() { return this; }, setNumberFormat() { return this; },
      applyRowBanding() { sheet.bandings.push(true); return this; },
      createFilter() { sheet.filter = true; return this; },
      createTextFinder(text) { return { matchEntireCell() { return this; }, findNext() { for (let i = start - 1; i < Math.min(start - 1 + count, sheet.rows.length); i++) if (sheet.rows[i]?.[column - 1] === text) return { getRow: () => i + 1 }; return null; } }; },
    };
  }
}

test('existing bookings and visitor tabs remain separate; dedup, flags, status and cleanup work', () => {
  const booking = new Sheet('Bookings', [['timestamp', 'leadId', 'type', 'phone', 'pickup', 'drop', 'date', 'time', 'vehicleType', 'estimatedFare', 'distance']]);
  const sheets = new Map([['Bookings', booking]]);
  const properties = { BOOKING_SHEET_NAME: 'Bookings', VISITOR_TRACKING_SECRET: 'a'.repeat(40) };
  const cache = new Map();
  const triggers = [];
  const spreadsheet = { getSheetByName: (name) => sheets.get(name) || null, insertSheet(name) { const sheet = new Sheet(name); sheets.set(name, sheet); return sheet; } };
  const context = {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, BandingTheme: { LIGHT_GREY: 'grey' } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => properties[key] }) },
    CacheService: { getScriptCache: () => ({ get: (key) => cache.get(key), put: (key, value) => cache.set(key, value) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ScriptApp: { getProjectTriggers: () => triggers, newTrigger(name) { return { timeBased() { return this; }, everyDays() { return this; }, atHour() { return this; }, inTimezone() { return this; }, create() { triggers.push({ getHandlerFunction: () => name }); } }; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput(value) { return { value, setMimeType() { return this; } }; } },
    Utilities: { formatDate(date) { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(date); }, computeDigest(_kind, value) { return [...createHash('sha256').update(value).digest()]; }, base64EncodeWebSafe(bytes) { return Buffer.from(bytes).toString('base64url'); }, DigestAlgorithm: { SHA_256: 'sha256' } },
    Date, Intl, JSON, String, Number, Object, Array, RegExp, Math, isFinite, Error, Buffer,
  };
  vm.createContext(context);
  vm.runInContext(readFileSync('google-apps-script/Code.gs', 'utf8'), context);
  context.setupVisitorTracking();
  context.setupVisitorTracking();
  assert.equal(context.validIp_('203.0.113.7'), true);
  assert.equal(context.validIp_('2001:db8::1'), true);
  assert.equal(context.validIp_('::ffff:192.0.2.1'), true);
  assert.equal(context.validIp_('999.0.0.1'), false);
  assert.equal(context.source_({}, ''), 'Direct / Unknown');
  assert.equal(context.source_({}, 'https://www.google.com/search'), 'Google Organic');
  assert.equal(context.source_({ gclid: 'abc' }, ''), 'Google Ads');
  assert.equal(context.source_({ utm_source: 'google', utm_medium: 'cpc' }, ''), 'Google Ads');
  assert.equal(context.source_({ utm_source: 'facebook' }, ''), 'Facebook');
  assert.equal(context.source_({}, 'https://wa.me/123'), 'WhatsApp');
  assert.equal(context.source_({}, 'https://example.org/path'), 'Other Referral');
  assert.equal(context.source_({ gclid: '{gclid}' }, ''), 'Direct / Unknown');
  assert.equal(sheets.size, 5);
  assert.equal(triggers.length, 1);
  assert.equal(booking.rows.length, 1);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).value);
  assert.equal(post({ leadId: 'B-1', phone: '9876543210', device_id: 'device', browser_fingerprint: 'fingerprint' }).result, 'success');
  assert.equal(booking.rows.length, 2);
  assert.equal(booking.rows[1][11], 'device');
  assert.equal(booking.rows[1][12], 'fingerprint');
  assert.equal(post({ isLead: true, leadId: 'lead_1_abc', phone: '9876543210', pickup: 'Pickup' }).result, 'success');
  assert.equal(post({ isLead: true, leadId: 'lead_1_abc', phone: '9876543210', pickup: 'Pickup' }).duplicate, true);
  assert.equal(booking.rows.length, 3);
  const device = randomUUID();
  const visits = [];
  for (let i = 0; i < 5; i++) {
    const visitId = randomUUID(); visits.push(visitId);
    const body = { action: 'visitorTrack', secret: properties.VISITOR_TRACKING_SECRET, visitId, device_id: device, ip: '2001:db8::1', gclid: 'click-' + i, landingPage: 'https://fastpointcab.in/?phone=secret', userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Safari/605.1.15' };
    assert.equal(post(body).result, 'success');
    if (i === 0) assert.equal(post(body).duplicate, true);
  }
  assert.equal(sheets.get('All Visitors').rows.length, 6);
  assert.equal(sheets.get('Google Ads Visitors').rows.length, 6);
  assert.equal(sheets.get('Normal Visitors').rows.length, 1);
  assert.equal(sheets.get('Suspicious Visitors').rows.length, 2);
  const sameIp = '198.51.100.10';
  for (let i = 0; i < 5; i++)
    assert.equal(post({ action: 'visitorTrack', secret: properties.VISITOR_TRACKING_SECRET, visitId: randomUUID(), device_id: randomUUID(), ip: sameIp, gclid: 'ip-click-' + i }).result, 'success');
  assert.equal(sheets.get('Suspicious Visitors').rows.length, 3, 'same IP with different devices is suspicious');
  const sameDevice = randomUUID();
  for (let i = 0; i < 5; i++)
    assert.equal(post({ action: 'visitorTrack', secret: properties.VISITOR_TRACKING_SECRET, visitId: randomUUID(), device_id: sameDevice, ip: '198.51.100.' + (20 + i), gclid: 'device-click-' + i }).result, 'success');
  assert.equal(sheets.get('Suspicious Visitors').rows.length, 4, 'same device with different IPs is suspicious');
  const paidRows = sheets.get('Google Ads Visitors').rows;
  paidRows[1][0] = '2020-01-01 00:00:00';
  const staleGclidIp = '198.51.100.30';
  for (let i = 0; i < 5; i++)
    assert.equal(post({ action: 'visitorTrack', secret: properties.VISITOR_TRACKING_SECRET, visitId: randomUUID(), device_id: randomUUID(), ip: staleGclidIp, gclid: i === 0 ? paidRows[1][5] : 'window-click-' + i }).result, 'success');
  assert.equal(sheets.get('Suspicious Visitors').rows.length, 5, 'stale GCLIDs do not suppress current-window unique clicks');
  const flagged = sheets.get('Suspicious Visitors').rows[5 - 1];
  assert.match(flagged[17], /Repeated paid visits from IP|Repeated paid visits from Device ID/);
  assert.equal(flagged[18], 5);
  assert.match(flagged[19], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  const repeatDevice = randomUUID();
  for (let i = 0; i < 5; i++) post({ action: 'visitorTrack', secret: properties.VISITOR_TRACKING_SECRET, visitId: randomUUID(), device_id: repeatDevice, ip: '198.51.100.4', gclid: 'one-click' });
  assert.equal(sheets.get('Suspicious Visitors').rows.length, 5, 'one GCLID is one observed click');
  const braidDevice = randomUUID();
  for (let i = 0; i < 5; i++) post({ action: 'visitorTrack', secret: properties.VISITOR_TRACKING_SECRET, visitId: randomUUID(), device_id: braidDevice, ip: '198.51.100.5', gbraid: 'shared-braid' });
  assert.equal(sheets.get('Suspicious Visitors').rows.length, 6, 'GBRAID is not assumed unique');
  assert.equal(sheets.get('All Visitors').rows[1][14], 'https://fastpointcab.in/');
  const update = (bookingStatus) => post({ action: 'visitorStatus', secret: properties.VISITOR_TRACKING_SECRET, visitId: visits[4], device_id: device, bookingStatus });
  assert.equal(update('Booked').result, 'success');
  assert.equal(update('Abandoned').result, 'success');
  for (const name of ['All Visitors', 'Google Ads Visitors', 'Suspicious Visitors'])
    assert.equal(sheets.get(name).rows.find((row) => row[1] === visits[4])[16], 'Booked');
  sheets.get('All Visitors').rows[1][0] = '2020-01-01 00:00:00';
  context.cleanupVisitorTracking();
  assert.equal(sheets.get('All Visitors').rows.length, 30);
  assert.equal(booking.rows.length, 3);
});
