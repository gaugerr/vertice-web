import { describe, expect, it, vi } from 'vitest';
import type { FinanceState } from '../../../previews/controle-financeiro/finance-domain.mjs';
import { createFinanceBridge } from './bridge';

const state = (revision: number) =>
  ({ revision, categories: [], methods: [], entries: [] }) as FinanceState;

describe('createFinanceBridge', () => {
  it('só notifica e troca o snapshot quando estado ou mês mudam', () => {
    const bridge = createFinanceBridge();
    const listener = vi.fn();
    bridge.subscribe(listener);
    const a = state(1);
    bridge.publish({ state: a, month: '2026-11' });
    const first = bridge.getSnapshot();
    bridge.publish({ state: a, month: '2026-11' });
    expect(bridge.getSnapshot()).toBe(first);
    expect(listener).toHaveBeenCalledTimes(1);
    bridge.publish({ state: a, month: '2026-12' });
    bridge.publish({ state: state(2), month: '2026-12' });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('entrega o snapshot congelado e o limpa com null', () => {
    const bridge = createFinanceBridge();
    bridge.publish({ state: state(1), month: '2026-11' });
    expect(Object.isFrozen(bridge.getSnapshot())).toBe(true);
    bridge.publish(null);
    expect(bridge.getSnapshot()).toBeNull();
  });

  it('para de notificar depois de cancelar a assinatura', () => {
    const bridge = createFinanceBridge();
    const listener = vi.fn();
    bridge.subscribe(listener)();
    bridge.publish({ state: state(1), month: '2026-11' });
    expect(listener).not.toHaveBeenCalled();
  });

  it('encaminha os comandos ao app antigo e ignora-os depois de desanexar', () => {
    const bridge = createFinanceBridge();
    const attached = {
      selectCatalog: vi.fn(),
      showCategory: vi.fn(),
      openEntry: vi.fn(),
      newEntry: vi.fn(),
      showPending: vi.fn(),
      reviewMonth: vi.fn(),
      notify: vi.fn(),
      commit: vi.fn(async () => {}),
    };
    bridge.commands.showCategory('D01');
    bridge.attach(attached);
    bridge.commands.showCategory('D03');
    bridge.commands.openEntry('e1');
    bridge.commands.newEntry();
    bridge.commands.reviewMonth('2026-10');
    expect(attached.showCategory).toHaveBeenCalledOnce();
    expect(attached.showCategory).toHaveBeenCalledWith('D03');
    expect(attached.openEntry).toHaveBeenCalledWith('e1');
    expect(attached.newEntry).toHaveBeenCalledOnce();
    expect(attached.reviewMonth).toHaveBeenCalledWith('2026-10');
    bridge.attach(null);
    bridge.commands.openEntry('e2');
    expect(attached.openEntry).toHaveBeenCalledOnce();
  });

  it('grava pelo store do app antigo e falha, em vez de ignorar, sem app anexado', async () => {
    const bridge = createFinanceBridge();
    const change = vi.fn();
    await expect(bridge.commands.commit(change, 'ok')).rejects.toThrow('não está disponível');
    const commit = vi.fn(async () => {});
    bridge.attach({
      selectCatalog: vi.fn(),
      showCategory: vi.fn(),
      openEntry: vi.fn(),
      newEntry: vi.fn(),
      showPending: vi.fn(),
      reviewMonth: vi.fn(),
      notify: vi.fn(),
      commit,
    });
    await bridge.commands.commit(change, 'Salvo.');
    expect(commit).toHaveBeenCalledWith(change, 'Salvo.');
  });

  it('pedidos de contas fixas vão ao React (não ao app antigo) e só chegam a quem está inscrito', () => {
    const bridge = createFinanceBridge();
    bridge.commands.payFixed('sem-ouvinte');
    const requests: unknown[] = [];
    const off = bridge.onFixed((request) => requests.push(request));
    bridge.commands.newFixed();
    bridge.commands.openFixed('f1');
    bridge.commands.payFixed('f2');
    bridge.requestFixed({ kind: 'edit', id: 'f3' });
    off();
    bridge.commands.newFixed();
    expect(requests).toEqual([
      { kind: 'edit' },
      { kind: 'details', id: 'f1' },
      { kind: 'pay', id: 'f2' },
      { kind: 'edit', id: 'f3' },
    ]);
  });
});
