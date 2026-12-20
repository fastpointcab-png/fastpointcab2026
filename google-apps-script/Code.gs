// FastPointCab: replace the existing Apps Script with this complete file.
// Before deploying, set BOOKING_SHEET_NAME and VISITOR_TRACKING_SECRET in Script Properties.
var VISITOR_TABS = ['All Visitors', 'Google Ads Visitors', 'Normal Visitors', 'Suspicious Visitors'];
var VISITOR_HEADERS = [
  'Visit Date & Time (IST)', 'Visit ID', 'IP Address', 'Device ID', 'Traffic Source',
  'GCLID', 'GBRAID', 'WBRAID', 'Campaign ID', 'Ad Group ID', 'Matched Keyword',
  'Device Type', 'Browser', 'Operating System', 'Landing Page', 'Referrer', 'Booking Status'
];
var SUSPICIOUS_HEADERS = VISITOR_HEADERS.concat(['Suspicious Reason', 'Repeat Visit Count', 'Flagged Date & Time']);
var PAID_WINDOW_MS = 10 * 60 * 1000;
var PAID_THRESHOLD = 5; // Change this to configure suspicious-repeat detection.
var RETENTION_DAYS = 30;
var CACHE_SECONDS = 6 * 60 * 60;

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (error) { return json_({ result: 'error', error: 'Timeout' }); }
  try {
    if (!e || !e.postData || !e.postData.contents) throw new Error('Invalid request');
    var data = JSON.parse(e.postData.contents);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid request');
    if (data.action === 'visitorTrack' || data.action === 'visitorStatus') {
      if (e.postData.contents.length > 8192) throw new Error('Invalid visitor request size');
      var expectedSecret = PropertiesService.getScriptProperties().getProperty('VISITOR_TRACKING_SECRET');
      if (!expectedSecret || !data.secret || data.secret !== expectedSecret)
        return json_({ result: 'error', error: 'Unauthorized' });
      return data.action === 'visitorTrack' ? trackVisitor_(data) : updateVisitorStatus_(data);
    }
    if (data.action) throw new Error('Unknown action');
    return saveBooking_(data);
  } catch (error) {
    return json_({ result: 'error', error: String(error) });
  } finally { lock.releaseLock(); }
}

// The original booking layout and success response are intentionally preserved.
function saveBooking_(data) {
  var sheet = bookingSheet_();
  // An exit can send the same keepalive request more than once. Only abandoned
  // leads are deduplicated here; the caller skips Brevo for duplicate:true.
  if (data.isLead === true && typeof data.leadId === 'string' && data.leadId) {
    var lastBookingRow = sheet.getLastRow();
    if (lastBookingRow >= 2) {
      var existingLead = sheet.getRange(2, 2, lastBookingRow - 1, 1)
        .createTextFinder(data.leadId).matchEntireCell(true).findNext();
      if (existingLead) return json_({ result: 'success', duplicate: true });
    }
  }
  var lastColumn = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, Math.max(lastColumn, 1)).getValues()[0];
  var deviceIdColumn = headers.indexOf('device_id') + 1;
  if (deviceIdColumn === 0) {
    deviceIdColumn = sheet.getLastColumn() + 1;
    sheet.getRange(1, deviceIdColumn).setValue('device_id');
  }
  var fingerprintColumn = headers.indexOf('browser_fingerprint') + 1;
  if (fingerprintColumn === 0) {
    fingerprintColumn = sheet.getLastColumn() + 1;
    sheet.getRange(1, fingerprintColumn).setValue('browser_fingerprint');
  }
  var row = [
    data.timestamp || new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata'
    }).format(new Date()),
    data.leadId || 'N/A', data.type || 'Booking', data.phone || '',
    data.pickup || data.name || '', data.drop || '', data.date || '', data.time || '',
    data.vehicleType || '', data.estimatedFare || '', data.distance || ''
  ];
  while (row.length < Math.max(deviceIdColumn, fingerprintColumn)) row.push('');
  row[deviceIdColumn - 1] = data.device_id == null ? '' : data.device_id;
  row[fingerprintColumn - 1] = data.browser_fingerprint == null ? '' : data.browser_fingerprint;
  sheet.appendRow(row);
  return json_({ result: 'success' });
}

function bookingSheet_() {
  var name = PropertiesService.getScriptProperties().getProperty('BOOKING_SHEET_NAME');
  if (!name || VISITOR_TABS.indexOf(name) !== -1) throw new Error('Set BOOKING_SHEET_NAME to the existing booking tab name');
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('Existing booking tab not found: ' + name);
  return sheet;
}

function setupVisitorTracking() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    bookingSheet_(); // Verify explicit booking target before creating anything.
    var secret = PropertiesService.getScriptProperties().getProperty('VISITOR_TRACKING_SECRET');
    if (!secret || secret.length < 32) throw new Error('Set a random VISITOR_TRACKING_SECRET of at least 32 characters');
    var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    VISITOR_TABS.forEach(function(name) {
      var sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
      var headings = name === 'Suspicious Visitors' ? SUSPICIOUS_HEADERS : VISITOR_HEADERS;
      formatVisitorSheet_(sheet, headings);
    });
    var installed = ScriptApp.getProjectTriggers().some(function(trigger) {
      return trigger.getHandlerFunction() === 'cleanupVisitorTracking';
    });
    if (!installed) ScriptApp.newTrigger('cleanupVisitorTracking').timeBased().everyDays(1).atHour(3).inTimezone('Asia/Kolkata').create();
    return 'Visitor sheets and daily cleanup trigger are ready.';
  } finally { lock.releaseLock(); }
}

function formatVisitorSheet_(sheet, headings) {
  if (sheet.getMaxColumns() < headings.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), headings.length - sheet.getMaxColumns());
  var existing = sheet.getRange(1, 1, 1, headings.length).getValues()[0];
  if (existing.some(function(v, i) { return v !== '' && v !== headings[i]; }))
    throw new Error('Existing visitor headings differ in ' + sheet.getName() + '; inspect before changing');
  sheet.getRange(1, 1, 1, headings.length).setValues([headings]);
  if (sheet.getBandings().length === 0)
    sheet.getRange(1, 1, sheet.getMaxRows(), headings.length).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false);
  sheet.getRange(1, 1, 1, headings.length).setBackground('#424242').setFontColor('#ffffff').setFontWeight('bold');
  sheet.setFrozenRows(1);
  if (!sheet.getFilter()) sheet.getRange(1, 1, sheet.getMaxRows(), headings.length).createFilter();
  for (var col = 1; col <= headings.length; col++) {
    var width = col === 1 || col === 19 ? 165 : col === 15 || col === 16 ? 290 : col === 18 ? 280 : col === 2 ? 300 : 145;
    sheet.setColumnWidth(col, width);
  }
  [2, 3, 4, 6, 7, 8, 9, 10, 11].forEach(function(col) {
    sheet.getRange(2, col, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
  });
  sheet.getRange(2, 1, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
  if (headings.length === SUSPICIOUS_HEADERS.length)
    sheet.getRange(2, 20, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
}

function safe_(value, max) {
  var text = typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max) : '';
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}
function uuid_(value) { return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
function ipv4_(value) {
  var parts = value.split('.');
  return parts.length === 4 && parts.every(function(part) { return /^\d{1,3}$/.test(part) && Number(part) <= 255; });
}
function validIp_(value) {
  if (typeof value !== 'string' || value.length > 45) return false;
  if (ipv4_(value)) return true;
  if (value.indexOf('.') !== -1) {
    var mapped = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value);
    if (!mapped || !ipv4_(mapped[2])) return false;
    value = mapped[1] + '0:0';
  }
  if (!/^[0-9a-f:.]+$/i.test(value) || value.indexOf(':') === -1 || value.indexOf(':::') !== -1) return false;
  var halves = value.split('::');
  if (halves.length > 2) return false;
  var parts = value.replace('::', ':').split(':').filter(Boolean);
  if (!parts.every(function(part) { return /^[0-9a-f]{1,4}$/i.test(part); })) return false;
  return halves.length === 2 ? parts.length < 8 : parts.length === 8;
}
function url_(value) {
  var raw = safe_(value, 800);
  var match = /^https?:\/\/([^\s/?#@]+)(\/[^?#]*)?/i.exec(raw);
  return match ? (match[0].slice(0, 500)) : '';
}
function ist_(date) { return Utilities.formatDate(date, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss'); }
function millis_(value) {
  if (value instanceof Date) return value.getTime();
  var match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/.exec(String(value));
  return match ? new Date(match[1] + 'T' + match[2] + '+05:30').getTime() : NaN;
}
function key_(prefix, value) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value);
  return prefix + Utilities.base64EncodeWebSafe(bytes).slice(0, 42);
}
function findId_(sheet, id) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var found = sheet.getRange(2, 2, last - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  return found ? found.getRow() : 0;
}
function sheet_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('Run setupVisitorTracking first: ' + name);
  return sheet;
}
function click_(value) {
  return typeof value === 'string' && value.length <= 150 && !/^\{[^}]+\}$/.test(value) ? safe_(value, 150) : '';
}
function source_(data, referrer) {
  var src = safe_(data.utm_source, 60).toLowerCase();
  var medium = safe_(data.utm_medium, 60).toLowerCase();
  var host = (referrer.match(/^https?:\/\/([^/]+)/i) || [,''])[1].toLowerCase();
  if (click_(data.gclid) || click_(data.gbraid) || click_(data.wbraid) || (/^google$/.test(src) && /^(cpc|ppc|paidsearch|paid_search)$/.test(medium))) return 'Google Ads';
  if (/^(whatsapp|wa)$/.test(src) || /(^|\.)whatsapp\.com$|^wa\.me$/.test(host)) return 'WhatsApp';
  if (/^(facebook|fb)$/.test(src) || /(^|\.)facebook\.com$|^fb\.com$/.test(host)) return 'Facebook';
  if (/^(instagram|ig)$/.test(src) || /(^|\.)instagram\.com$/.test(host)) return 'Instagram';
  if (/^bing$/.test(src) || /(^|\.)bing\.com$/.test(host)) return 'Bing';
  if ((src === 'google' && (!medium || medium === 'organic')) || (!src && /(^|\.)google\.[a-z.]+$/.test(host))) return 'Google Organic';
  return src || host ? 'Other Referral' : 'Direct / Unknown';
}
function agent_(raw) {
  var ua = safe_(raw, 500);
  var device = /ipad|tablet|kindle|silk|android(?!.*mobile)/i.test(ua) ? 'Tablet' : /mobi|iphone|android/i.test(ua) ? 'Mobile' : 'Desktop';
  var browser = /edg\//i.test(ua) ? 'Edge' : /opr\/|opera/i.test(ua) ? 'Opera' : /firefox\/|fxios\//i.test(ua) ? 'Firefox' : /chrome\/|crios\//i.test(ua) ? 'Chrome' : /safari\//i.test(ua) ? 'Safari' : 'Other';
  var os = /android/i.test(ua) ? 'Android' : /iphone|ipad|ipod/i.test(ua) ? 'iOS' : /windows/i.test(ua) ? 'Windows' : /mac os|macintosh/i.test(ua) ? 'macOS' : /linux/i.test(ua) ? 'Linux' : 'Other';
  return [device, browser, os];
}
function cacheCount_(ip) {
  var cache = CacheService.getScriptCache();
  var key = key_('rate:', ip);
  var count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), 600);
  return count;
}
function trackVisitor_(data) {
  if (!uuid_(data.visitId) || !uuid_(data.device_id) || !validIp_(data.ip))
    return json_({ result: 'error', error: 'Invalid visit, device or IP' });
  var all = sheet_('All Visitors');
  var cache = CacheService.getScriptCache();
  var visitKey = key_('visit:', data.visitId);
  if (cache.get(visitKey) || findId_(all, data.visitId)) {
    cache.put(visitKey, '1', CACHE_SECONDS);
    return json_({ result: 'success', duplicate: true });
  }
  if (cacheCount_(data.ip) > 120) return json_({ result: 'error', error: 'Rate limited' });
  var referrer = url_(data.referrer);
  var source = source_(data, referrer);
  var ua = agent_(data.userAgent);
  var campaign = /^\d{1,30}$/.test(data.campaignid || '') ? data.campaignid : '';
  var adgroup = /^\d{1,30}$/.test(data.adgroupid || '') ? data.adgroupid : '';
  var pending = cache.get(visitKey + ':status');
  var status = pending === 'Booked' || pending === 'Abandoned' ? pending : 'Not Booked';
  var row = [ist_(new Date()), data.visitId.toLowerCase(), data.ip, data.device_id.toLowerCase(), source,
    click_(data.gclid), click_(data.gbraid), click_(data.wbraid),
    campaign, adgroup, /^\{[^}]+\}$/.test(data.keyword || '') ? '' : safe_(data.keyword, 150), ua[0], ua[1], ua[2],
    url_(data.landingPage), referrer, status];
  all.appendRow(row);
  sheet_(source === 'Google Ads' ? 'Google Ads Visitors' : 'Normal Visitors').appendRow(row);
  cache.put(visitKey, '1', CACHE_SECONDS);
  if (source === 'Google Ads') checkSuspicious_(row);
  return json_({ result: 'success' });
}
function paidRowsInWindow_(sheet, now) {
  var last = sheet.getLastRow(), out = [], end = last;
  while (end >= 2) {
    var start = Math.max(2, end - 249);
    var batch = sheet.getRange(start, 1, end - start + 1, 17).getValues();
    for (var i = batch.length - 1; i >= 0; i--) {
      batch[i]._row = start + i;
      var timestamp = millis_(batch[i][0]);
      if (isFinite(timestamp) && timestamp < now - PAID_WINDOW_MS) return out;
      if (isFinite(timestamp) && timestamp <= now) out.push(batch[i]);
    }
    end = start - 1;
  }
  return out;
}
function checkSuspicious_(row) {
  var now = Date.now();
  var paidSheet = sheet_('Google Ads Visitors');
  var rows = paidRowsInWindow_(paidSheet, now);
  var firstGclidRows = {};
  var ipVisits = {}, deviceVisits = {};
  rows.forEach(function(candidate) {
    var id = String(candidate[1]);
    var gclid = String(candidate[5]);
    if (candidate[2] !== row[2] && candidate[3] !== row[3]) return;
    // Only the first retained row for a GCLID counts as an observed click.
    // GBRAID and WBRAID are not treated as unique click identifiers.
    if (gclid) {
      if (!Object.prototype.hasOwnProperty.call(firstGclidRows, gclid)) {
        var found = paidSheet.getRange(2, 6, paidSheet.getLastRow() - 1, 1)
          .createTextFinder(gclid).matchEntireCell(true).findNext();
        firstGclidRows[gclid] = found ? found.getRow() : 0;
      }
      if (firstGclidRows[gclid] !== candidate._row) return;
    }
    if (candidate[2] === row[2]) ipVisits[id] = true;
    if (candidate[3] === row[3]) deviceVisits[id] = true;
  });
  var ipCount = Object.keys(ipVisits).length, deviceCount = Object.keys(deviceVisits).length;
  if (ipCount < PAID_THRESHOLD && deviceCount < PAID_THRESHOLD) return;
  var suspicious = sheet_('Suspicious Visitors');
  var flagged = paidRowsInWindow_(suspicious, now);
  if (flagged.some(function(item) { return item[2] === row[2] || item[3] === row[3]; })) return;
  var reason = (ipCount >= PAID_THRESHOLD ? 'Repeated paid visits from IP' : '') +
    (ipCount >= PAID_THRESHOLD && deviceCount >= PAID_THRESHOLD ? '; ' : '') +
    (deviceCount >= PAID_THRESHOLD ? 'Repeated paid visits from Device ID' : '');
  suspicious.appendRow(row.concat([reason, Math.max(ipCount, deviceCount), ist_(new Date())]));
}
function updateVisitorStatus_(data) {
  if (!uuid_(data.visitId) || !uuid_(data.device_id) || (data.bookingStatus !== 'Booked' && data.bookingStatus !== 'Abandoned'))
    return json_({ result: 'error', error: 'Invalid visitor status request' });
  var all = sheet_('All Visitors');
  var allRow = findId_(all, data.visitId);
  if (!allRow) {
    var pendingKey = key_('visit:', data.visitId) + ':status';
    var cache = CacheService.getScriptCache();
    if (data.bookingStatus === 'Booked' || cache.get(pendingKey) !== 'Booked') cache.put(pendingKey, data.bookingStatus, CACHE_SECONDS);
    return json_({ result: 'success', pending: true });
  }
  if (all.getRange(allRow, 4).getValue() !== data.device_id.toLowerCase())
    return json_({ result: 'error', error: 'Device mismatch' });
  VISITOR_TABS.forEach(function(name) {
    var sheet = sheet_(name);
    var row = name === 'All Visitors' ? allRow : findId_(sheet, data.visitId);
    if (!row) return;
    var oldStatus = sheet.getRange(row, 17).getValue();
    if (oldStatus !== 'Booked' && oldStatus !== data.bookingStatus) sheet.getRange(row, 17).setValue(data.bookingStatus);
  });
  return json_({ result: 'success' });
}

function cleanupVisitorTracking() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    VISITOR_TABS.forEach(function(name) {
      var sheet = sheet_(name), last = sheet.getLastRow();
      if (last < 2) return;
      var dates = sheet.getRange(2, 1, last - 1, 1).getValues();
      var ranges = [], start = -1;
      for (var i = 0; i < dates.length; i++) {
        var old = isFinite(millis_(dates[i][0])) && millis_(dates[i][0]) < cutoff;
        if (old && start < 0) start = i + 2;
        if (!old && start >= 0) { ranges.push([start, i + 2 - start]); start = -1; }
      }
      if (start >= 0) ranges.push([start, last + 1 - start]);
      for (var j = ranges.length - 1; j >= 0; j--) sheet.deleteRows(ranges[j][0], ranges[j][1]);
    });
  } finally { lock.releaseLock(); }
}
