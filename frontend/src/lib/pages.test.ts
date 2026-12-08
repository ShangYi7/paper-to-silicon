import { afterEach, describe, expect, it, vi } from 'vitest';
import { getClient, isMockMode, mockClient } from './api';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('純示範部署', () => {
  it('示範建置拒絕以網址啟用後端', () => {
    vi.stubEnv('VITE_MOCK', '1');
    vi.stubGlobal('window', { location: { search: '?mock=0&run=private-run' } });
    expect(isMockMode()).toBe(true);
    expect(getClient()).toBe(mockClient);
  });

  it('本機開發保留資料來源切換', () => {
    vi.stubEnv('VITE_MOCK', '0');
    vi.stubGlobal('window', { location: { search: '?mock=0' } });
    expect(getClient().mode).toBe('live');
    vi.stubGlobal('window', { location: { search: '?mock=1' } });
    expect(getClient().mode).toBe('mock');
  });

  it('兩組範例從部署子路徑讀取圖片，並附有可重播至完成的資料', async () => {
    vi.stubEnv('BASE_URL', '/paper-to-silicon/');
    const { EXAMPLES } = await import('../examples');
    for (const example of Object.values(EXAMPLES)) {
      expect(example.image).toBe(`/paper-to-silicon/examples/${example.id}.webp`);
      expect(example.upload).toBe(`/paper-to-silicon/examples/${example.id}.png`);
      expect(example.events.at(-1)).toMatchObject({ type: 'done', passed: true });
      expect(example.wave.signal.length).toBeGreaterThan(0);
    }
  });

  it('板子與波形僅用本機 fixture，不呼叫 fetch', async () => {
    const fetch = vi.fn(() => { throw new Error('示範不得呼叫網路'); });
    vi.stubGlobal('fetch', fetch);
    const wave = await mockClient.vcd('mock:seq_101:1');
    const board = await mockClient.board('mock:seq_101:1', { cycles: 8, btn_events: [{ cycle: 2, btn: 0 }] });
    await mockClient.warmup('mock:seq_101:1');
    expect(wave.signal.length).toBeGreaterThan(0);
    expect(board.led).toHaveLength(8);
    expect(fetch).not.toHaveBeenCalled();
  });
});
