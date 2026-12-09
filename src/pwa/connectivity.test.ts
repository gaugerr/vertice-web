import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeConnectivity } from './connectivity';

const reply = (ok: boolean, body: string) => ({ ok, text: async () => body }) as Response;

describe('observeConnectivity', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('só considera online com a resposta esperada do online.txt', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(true, 'vertice-online-v1\n'))
      .mockResolvedValueOnce(reply(true, '<html>captive portal</html>'))
      .mockRejectedValueOnce(new Error('rede'));
    vi.stubGlobal('fetch', fetchMock);
    const onChange = vi.fn();
    const stop = observeConnectivity(onChange);
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenLastCalledWith(true);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenLastCalledWith(false);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenLastCalledWith(false);
    stop();
  });

  it('evento offline cancela a verificação em andamento e reporta offline', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener('abort', () => reject(new Error('abortado'))),
          ),
      ),
    );
    const onChange = vi.fn();
    const stop = observeConnectivity(onChange);
    window.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(false);
    stop();
  });

  it('desiste após 4 s sem resposta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener('abort', () => reject(new Error('timeout'))),
          ),
      ),
    );
    const onChange = vi.fn();
    const stop = observeConnectivity(onChange);
    await vi.advanceTimersByTimeAsync(4000);
    expect(onChange).toHaveBeenCalledWith(false);
    stop();
  });

  it('para de ouvir eventos depois do cleanup', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(true, 'vertice-online-v1'));
    vi.stubGlobal('fetch', fetchMock);
    const stop = observeConnectivity(vi.fn());
    await vi.advanceTimersByTimeAsync(0);
    stop();
    fetchMock.mockClear();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(120000);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
