import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEEDED_PAPERS } from '../data/educationData.ts';
import { loadSavedPapers, savePaper } from './paperStorage.ts';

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

  test('saved papers are isolated by owner id', () => {
    const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => store.set(key, value),
        },
      },
    });

    try {
      const paper = SEEDED_PAPERS[0];
      assert.ok(paper);
      savePaper({ ...paper, title: 'User A Paper' }, 'usr_a');
      savePaper({ ...paper, title: 'User B Paper' }, 'usr_b');

      assert.equal(loadSavedPapers('usr_a')[0]?.title, 'User A Paper');
      assert.equal(loadSavedPapers('usr_b')[0]?.title, 'User B Paper');
    } finally {
      if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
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
