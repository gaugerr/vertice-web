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
      showCategory: vi.fn(),
      showPending: vi.fn(),
      reviewMonth: vi.fn(),
      notify: vi.fn(),
      restore: vi.fn(async () => {}),
      previousBackup: vi.fn(async () => null),
      commit: vi.fn(async () => {}),
    };
    bridge.commands.showCategory('D01');
    bridge.attach(attached);
    bridge.commands.showCategory('D03');
    bridge.commands.reviewMonth('2026-10');
    expect(attached.showCategory).toHaveBeenCalledOnce();
    expect(attached.showCategory).toHaveBeenCalledWith('D03');
    expect(attached.reviewMonth).toHaveBeenCalledWith('2026-10');
    bridge.attach(null);
    bridge.commands.showCategory('D04');
    expect(attached.showCategory).toHaveBeenCalledOnce();
  });

  it('grava pelo store do app antigo e falha, em vez de ignorar, sem app anexado', async () => {
    const bridge = createFinanceBridge();
    const change = vi.fn();
    await expect(bridge.commands.commit(change, 'ok')).rejects.toThrow('não está disponível');
    const commit = vi.fn(async () => {});
    bridge.attach({
      restore: async () => {},
      previousBackup: async () => null,
      showCategory: vi.fn(),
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

  it('pedidos de lançamento e filtros ficam na ponte e chegam a quem está inscrito', () => {
    const bridge = createFinanceBridge();
    bridge.commands.newEntry();
    const requests: unknown[] = [];
    const off = bridge.onEntry((request) => requests.push(request));
    bridge.commands.newEntry();
    bridge.commands.openEntry('e1');
    bridge.commands.copyEntry('e2');
    off();
    bridge.commands.openEntry('e3');
    expect(requests).toEqual([
      { kind: 'new' },
      { kind: 'edit', id: 'e1' },
      { kind: 'copy', id: 'e2' },
    ]);
    const listener = vi.fn();
    const stop = bridge.subscribeFilters(listener);
    bridge.setFilters({ category: 'D01', type: 'expense' });
    // O que não é informado volta ao padrão: um atalho nunca herda a busca da vez anterior.
    expect(bridge.getFilters()).toMatchObject({
      query: '',
      category: 'D01',
      type: 'expense',
      status: 'all',
    });
    bridge.setFilters({});
    expect(bridge.getFilters().category).toBe('all');
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    bridge.setFilters({ query: 'x' });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
