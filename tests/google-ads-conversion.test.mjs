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
    track('booking-1');
    assert.equal(values.size, 0, 'do not mark a conversion if the tag is unavailable');

    window.gtag = (...args) => calls.push(args);
    track('booking-1');
    track('booking-1');
    assert.deepEqual(calls, [[
      'event', 'conversion', {
        send_to: 'AW-17693607921/_BuDCLCI_tEdEPGP_PRB',
        transaction_id: 'booking-1',
      },
    ]]);

    const { trackSuccessfulBookingConversion: afterReload } = await loadModule('reload');
    afterReload('booking-1');
    assert.equal(calls.length, 1, 'persisted booking ID prevents a refresh duplicate');

    afterReload('booking-2');
    assert.equal(calls.length, 2, 'a new confirmed booking has its own conversion');
    assert.equal(calls[1][2].transaction_id, 'booking-2');
  } finally {
    delete globalThis.window;
  }
});
