import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../../shared/workspaces/demo.mjs';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { WorkspaceFinanceStore } from '../../../shared/workspaces/core.mjs';
import { openAccountWorkspace, type AccountWorkspace } from '../../access/workspace';
import { saveLedgerEntry } from '../../../previews/controle-financeiro/finance-ledger.mjs';
import {
  saveBudget,
  type FinanceState,
} from '../../../previews/controle-financeiro/finance-domain.mjs';
import { CHANGED_MESSAGE, FinanceController, TOAST_MS, type FinanceClient } from './controller';

const month = '2026-12';
const budgets = (s: FinanceState) =>
  Object.values((s.monthlyBudgets as Record<string, Record<string, number>>)?.[month] ?? {});
let workspace: AccountWorkspace | undefined;
let stores = 0;
let dialogOpen = false;
class CountedStore extends WorkspaceFinanceStore {
  constructor(client: FinanceClient) {
    super(client);
    stores += 1;
  }
}
type Writer = { commitFinance(change: (s: FinanceState) => void): Promise<unknown> };
async function setup() {
  const actor = DEMO_ACTORS[0];
  workspace = await openAccountWorkspace(
    { uid: actor.uid, email: actor.email },
    new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
  );
  const client = workspace.client as unknown as FinanceClient & Writer;
  const controller = new FinanceController({
    client,
    FinanceStore: CountedStore as never,
    hasOpenDialog: () => dialogOpen,
  });
  return { client, controller };
}
beforeEach(() => {
  localStorage.clear();
  stores = 0;
  dialogOpen = false;
});
afterEach(() => {
  workspace?.close();
  vi.useRealTimers();
});

describe('FinanceController', () => {
  it('cria um único store e carrega o estado', async () => {
    const { controller } = await setup();
    expect(stores).toBe(1);
    await controller.load();
    expect(controller.state?.revision).toBeTypeOf('number');
    expect(controller.loadError).toBe('');
    expect(stores).toBe(1);
  });

  it('erro de carregamento: guarda a mensagem, sem estado, e usa o texto padrão se vier vazio', async () => {
    const { client } = await setup();
    const failing = (message: string) =>
      new FinanceController({
        client,
        FinanceStore: class {
          load = () => Promise.reject(new Error(message));
        } as never,
        hasOpenDialog: () => false,
      });
    const a = failing('Leitura falhou.');
    await a.load();
    expect(a.state).toBeUndefined();
    expect(a.loadError).toBe('Leitura falhou.');
    const b = failing('');
    await b.load();
    expect(b.loadError).toMatch(/Nada foi apagado/);
  });

  it('transact: grava, publica uma vez, avisa e persiste em centavos', async () => {
    const { client, controller } = await setup();
    await controller.load();
    const changed = vi.fn();
    const toasts: (string | null)[] = [];
    controller.subscribe(changed);
    controller.subscribeToast((m) => toasts.push(m));
    await controller.transact((s) => saveBudget(s, month, 'D01', 12345), 'Gravado.');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(toasts).toEqual(['Gravado.']);
    expect(budgets(controller.state!)).toEqual([12345]);
    expect(budgets(await client.finance())).toEqual([12345]);
  });

  it('o aviso some depois do tempo e não sobra temporizador após dispose', async () => {
    const { controller } = await setup();
    await controller.load();
    vi.useFakeTimers();
    const toasts: (string | null)[] = [];
    controller.subscribeToast((m) => toasts.push(m));
    controller.toast('Oi');
    vi.advanceTimersByTime(TOAST_MS);
    expect(toasts).toEqual(['Oi', null]);
    controller.toast('De novo');
    controller.dispose();
    vi.advanceTimersByTime(TOAST_MS);
    expect(toasts).toEqual(['Oi', null, 'De novo']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gravação que termina depois do dispose não publica nem avisa', async () => {
    const { controller } = await setup();
    await controller.load();
    const changed = vi.fn();
    const toasts: (string | null)[] = [];
    controller.subscribe(changed);
    controller.subscribeToast((m) => toasts.push(m));
    const pending = controller.transact((s) => saveBudget(s, month, 'D01', 100), 'Gravado.');
    controller.dispose();
    await pending;
    expect(changed).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it('alteração externa sem diálogo aberto recarrega e publica', async () => {
    const { client, controller } = await setup();
    await controller.load();
    const changed = vi.fn();
    controller.subscribe(changed);
    await client.commitFinance((s) => saveBudget(s, month, 'D01', 500));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(budgets(controller.state!)).toEqual([500]);
  });

  it('com qualquer diálogo aberto, a alteração externa só avisa e o salvar acusa conflito', async () => {
    const { client, controller } = await setup();
    await controller.load();
    await controller.transact((s) => saveBudget(s, month, 'D01', 1000));
    const before = controller.state!.revision;
    const changed = vi.fn();
    const toasts: (string | null)[] = [];
    controller.subscribe(changed);
    controller.subscribeToast((m) => toasts.push(m));
    dialogOpen = true;
    await client.commitFinance((s) => saveBudget(s, month, 'D01', 500));
    await vi.waitFor(() => expect(toasts).toContain(CHANGED_MESSAGE));
    expect(changed).not.toHaveBeenCalled();
    expect(controller.state!.revision).toBe(before);
    await expect(
      controller.transact((s) => saveBudget(s, month, 'D01', 700), 'x'),
    ).rejects.toThrow();
    expect(budgets(await client.finance())).toEqual([500]);
  });

  it('restore: guarda a cópia anterior, publica e previousBackup a devolve', async () => {
    const { client, controller } = await setup();
    await controller.load();
    expect(await controller.previousBackup()).toBeNull();
    await controller.transact((s) => saveBudget(s, month, 'D01', 111));
    const backup = structuredClone(controller.state!);
    await controller.transact((s) => saveBudget(s, month, 'D01', 222));
    const changed = vi.fn();
    controller.subscribe(changed);
    await controller.restore(backup);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(budgets(controller.state!)).toEqual([111]);
    const kept = (await controller.previousBackup())!;
    expect(budgets(kept)).toEqual([222]);
    expect(budgets(await client.finance())).toEqual([111]);
  });

  it('restore recusado por tamanho preserva a cópia anterior de uma restauração anterior', async () => {
    const { controller } = await setup();
    await controller.load();
    const first = structuredClone(controller.state!);
    await controller.transact((s) => saveBudget(s, month, 'D01', 222));
    await controller.restore(first);
    const kept = (await controller.previousBackup())!;
    expect(budgets(kept)).toEqual([222]);
    // O eco do servidor também sobe a revision: espera assentar, como nos outros testes.
    await new Promise((r) => setTimeout(r, 50));
    await controller.load();
    // 2.600 lançamentos pagos viram mais de 5.000 linhas: o cliente recusa antes de gravar.
    const big = structuredClone(first);
    for (let i = 0; i < 2600; i++)
      saveLedgerEntry(big, {
        id: `e${i}`,
        name: `Gasto ${i}`,
        type: 'expense',
        date: '2026-12-10',
        amount: 100,
        categoryId: 'D01',
        paymentMethodId: 'P2',
        paid: true,
        observation: '',
      });
    await expect(controller.restore(big)).rejects.toMatchObject({ code: 'too_large' });
    expect(budgets((await controller.previousBackup())!)).toEqual([222]);
    expect(budgets(controller.state!)).toEqual(budgets(first));
  });

  it('restore inválido rejeita sem alterar o estado', async () => {
    const { controller } = await setup();
    await controller.load();
    const before = controller.state;
    await expect(controller.restore({} as FinanceState)).rejects.toThrow();
    expect(controller.state).toBe(before);
  });

  it('dispose: para de ouvir o espaço, descarta ouvintes e load tardio não assina', async () => {
    const { client, controller } = await setup();
    await controller.load();
    const changed = vi.fn();
    controller.subscribe(changed);
    controller.dispose();
    await client.commitFinance((s) => saveBudget(s, month, 'D01', 9));
    await new Promise((r) => setTimeout(r, 30));
    expect(changed).not.toHaveBeenCalled();
    // load iniciado e descartado antes de terminar: não deixa ouvinte para trás.
    const late = new FinanceController({
      client,
      FinanceStore: CountedStore as never,
      hasOpenDialog: () => false,
    });
    const onChange = vi.spyOn(client, 'onChange');
    const loading = late.load();
    late.dispose();
    await loading;
    expect(onChange).not.toHaveBeenCalled();
  });

  it('recovery vem do cliente do espaço', async () => {
    const { client, controller } = await setup();
    const spy = vi.spyOn(client, 'recovery').mockResolvedValue({ ok: 1 });
    expect(await controller.recovery()).toEqual({ ok: 1 });
    expect(spy).toHaveBeenCalledOnce();
  });
});
