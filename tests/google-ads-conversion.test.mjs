import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../services/googleAdsConversion.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const loadModule = (instance) => import(`data:text/javascript,${encodeURIComponent(compiled)}#${instance}`);

test('booking conversion waits for the existing tag and fires once per booking ID across reloads', async () => {
  const values = new Map();
  const calls = [];
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };

  try {
    const { trackSuccessfulBookingConversion: track } = await loadModule('initial');
    await track('booking-1', { phone: '9488834020' });
    assert.equal(values.size, 0, 'do not mark a conversion if the tag is unavailable');

    window.gtag = (...args) => calls.push(args);
    await track('booking-1', { phone: '9488834020' });
    await track('booking-1', { phone: '9488834020' });
    assert.deepEqual(calls, [[
      'set', 'user_data', { phone_number: '37e285210943c2501648da3e92c0e63130f7bf39bba5a068c2c77d545aa7ac00' },
    ], [
      'event', 'conversion', {
        send_to: 'AW-17693607921/_BuDCLCI_tEdEPGP_PRB',
        transaction_id: 'booking-1',
      },
    ]]);

    const { trackSuccessfulBookingConversion: afterReload } = await loadModule('reload');
    await afterReload('booking-1', { phone: '9488834020' });
    assert.equal(calls.length, 2, 'persisted booking ID prevents a refresh duplicate');

    await afterReload('booking-2', { phone: '9488834020' });
    assert.equal(calls.length, 4, 'a new confirmed booking has its own conversion');
    assert.equal(calls[3][2].transaction_id, 'booking-2');
  } finally {
    delete globalThis.window;
  }
});
