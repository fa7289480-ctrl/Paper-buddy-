import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEEDED_PAPERS } from '../data/educationData.ts';
import { savePaper } from './paperStorage.ts';

test('paper save reports localStorage write failures', () => {
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: () => '[]',
        setItem: () => {
          throw new Error('storage quota exceeded');
        },
      },
    },
  });

  try {
    const paper = SEEDED_PAPERS[0];
    assert.ok(paper);
    assert.throws(() => savePaper(paper), /Could not save paper/);
  } finally {
    if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
