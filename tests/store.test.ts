import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StoreProvider, useStore } from '../src/lib/store';
import { damagedText, RESCUE_KEY, STORAGE_KEY } from '../src/lib/storage';

// StoreProvider draws nothing of its own, so React only needs an empty container, not a whole DOM.
type Store = ReturnType<typeof useStore>;
let saved: Map<string, string>;
let full: boolean;
let roots: Root[];

beforeEach(() => {
  saved = new Map();
  full = false;
  roots = [];
  const localStorage = {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full && v.length > 1) throw new Error('QuotaExceededError');
      saved.set(k, v);
    },
    removeItem: (k: string) => void saved.delete(k),
  };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage, setInterval, clearInterval, HTMLIFrameElement: class {} }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible', nodeType: 9 }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  vi.unstubAllGlobals();
});

/** Opens the app in one more window over the same storage. */
function openWindow(): () => Store {
  let store!: Store;
  const Probe = () => ((store = useStore()), null);
  const container = Object.assign(new EventTarget(), { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: document });
  const root = createRoot(container as unknown as Element);
  roots.push(root);
  act(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
  return () => store;
}

const storageEvent = () => act(() => void window.dispatchEvent(Object.assign(new Event('storage'), { key: STORAGE_KEY })));
const comeBack = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));
const addPeriod = (w: () => Store, start: string) => act(() => void w().addPeriod({ start, kind: 'period', flow: 'medium' }));
const savedStarts = () => (JSON.parse(saved.get(STORAGE_KEY)!) as { periods: { start: string }[] }).periods.map((p) => p.start);

describe('unreadable data', () => {
  const damaged = JSON.stringify({
    version: 1,
    periods: [
      { id: 'a', start: '2025-01-01' },
      { id: 'b', start: '2025-01-29', flow: 'unknown' },
    ],
  });

  it('keeps the original after the first change, and "delete everything" removes it too', () => {
    saved.set(STORAGE_KEY, damaged);
    const app = openWindow();
    expect(app().storageStatus).toBe('corrupt');
    expect(app().damaged).toBe(damaged);

    act(() => app().updateSettings({ theme: 'dark' }));
    expect(saved.get(RESCUE_KEY)).toBe(damaged);
    expect(app().storageStatus).toBe('ok');
    expect(app().damaged).toBe(damaged);

    act(() => app().deleteEverything());
    expect(saved.has(RESCUE_KEY)).toBe(false);
    expect(app().damaged).toBeNull();
  });

  it('a second accident does not replace the first rescue', () => {
    saved.set(RESCUE_KEY, 'earlier');
    saved.set(STORAGE_KEY, damaged);
    const app = openWindow();
    act(() => app().updateSettings({ theme: 'dark' }));
    expect(saved.get(RESCUE_KEY)).toBe(`earlier\n${damaged}`);
    expect(damagedText(window.localStorage)).toBe(`earlier\n${damaged}`);
  });

  it('if the copy does not fit, the original is not overwritten', () => {
    saved.set(STORAGE_KEY, damaged);
    const app = openWindow();
    full = true;
    act(() => app().updateSettings({ theme: 'dark' }));
    expect(app().saveFailed).toBe(true);
    expect(saved.get(STORAGE_KEY)).toBe(damaged);
  });
});

describe('two windows', () => {
  it.each([
    ['the storage event', storageEvent],
    ['coming back to the foreground', comeBack],
  ])('after %s, a change here keeps what the other window logged', (_case, notice) => {
    const a = openWindow();
    const b = openWindow();
    addPeriod(a, '2025-01-01');
    notice();
    act(() => b().setFeeling('2025-01-02', 4));
    expect(savedStarts()).toEqual(['2025-01-01']);
  });

  it('reading the other window does not write it back', () => {
    const app = openWindow();
    const other = JSON.stringify({ version: 1, periods: [{ id: 'a', start: '2025-01-01' }] });
    saved.set(STORAGE_KEY, other);
    storageEvent();
    expect(app().data.periods).toHaveLength(1);
    expect(saved.get(STORAGE_KEY)).toBe(other);
  });

  it('records deleted in the other window do not come back', () => {
    const app = openWindow();
    addPeriod(app, '2025-01-01');
    saved.delete(STORAGE_KEY);
    storageEvent();
    expect(app().data.periods).toEqual([]);
  });

  it('keeps what is in memory when it could not be saved or the stored data is unreadable', () => {
    const app = openWindow();
    addPeriod(app, '2025-01-01');
    full = true;
    addPeriod(app, '2025-01-29');
    comeBack();
    expect(app().data.periods).toHaveLength(2);

    full = false;
    act(() => app().setFeeling('2025-01-02', 4));
    saved.set(STORAGE_KEY, '{not json');
    storageEvent();
    expect(app().data.periods).toHaveLength(2);
  });
});
