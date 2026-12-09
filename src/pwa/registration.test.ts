import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hasUnsavedChanges = vi.fn(() => false);
const waitForWrites = vi.fn(async () => {});
const updateSW = vi.fn(async () => {});
let swOptions: Record<string, (...args: unknown[]) => void> = {};

vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: typeof swOptions) => {
    swOptions = options;
    return updateSW;
  },
}));
vi.mock('../shared/lib/drafts', () => ({ hasUnsavedChanges }));
vi.mock('../data/database/writes', () => ({ waitForWrites }));
vi.mock('./connectivity', () => ({ observeConnectivity: vi.fn() }));

async function load() {
  vi.resetModules();
  const mod = await import('./registration');
  mod.initializePwa();
  return mod;
}

describe('registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hasUnsavedChanges.mockReturnValue(false);
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { addEventListener: vi.fn(), ready: new Promise(() => {}) },
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('guarda o prompt de instalação e o libera após instalar', async () => {
    const { getPwaState, installApp } = await load();
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: vi.fn(async () => {}),
      userChoice: Promise.resolve({ outcome: 'accepted' as const }),
    });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(getPwaState().installReady).toBe(true);
    await installApp();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(getPwaState().installReady).toBe(false);
  });

  it('não atualiza se o usuário recusar descartar rascunho não salvo', async () => {
    vi.stubEnv('PROD', true);
    const { applyUpdate } = await load();
    hasUnsavedChanges.mockReturnValue(true);
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await applyUpdate();
    expect(waitForWrites).not.toHaveBeenCalled();
    expect(updateSW).not.toHaveBeenCalled();
  });

  it('aguarda as gravações pendentes antes de atualizar', async () => {
    vi.stubEnv('PROD', true);
    const { applyUpdate } = await load();
    const order: string[] = [];
    waitForWrites.mockImplementationOnce(async () => void order.push('writes'));
    updateSW.mockImplementationOnce(async () => void order.push('update'));
    await applyUpdate();
    expect(order).toEqual(['writes', 'update']);
  });

  it('sinaliza atualização disponível e falha de registro só em produção', async () => {
    vi.stubEnv('PROD', true);
    const { getPwaState } = await load();
    swOptions.onNeedRefresh();
    expect(getPwaState().updateReady).toBe(true);
    swOptions.onRegisterError();
    expect(getPwaState().failed).toBe(true);
  });

  it('não registra service worker fora de produção', async () => {
    vi.stubEnv('PROD', false);
    swOptions = {};
    await load();
    expect(swOptions).toEqual({});
  });
});
