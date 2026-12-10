import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  emptyState,
  saveContribution,
  saveGoal,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { today } from '../../../shared/lib/date';
import { GoalsScreen } from './GoalsScreen';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const SAVED = 'Salvo. Acompanhe a sincronização.';
// Viagem: R$ 1.000 guardados antes + 2 aportes (R$ 200 e R$ 300) = R$ 1.500 de R$ 5.000 (30%).
// Reserva: meta atingida, com texto de usuário que parece HTML.
function fixture(): FinanceState {
  const state = emptyState();
  saveGoal(state, {
    id: 'trip',
    name: 'Viagem',
    target: 500000,
    subtitle: 'Fim do ano',
    openingAmount: 100000,
  });
  saveContribution(state, 'trip', { id: 'c1', date: '2026-10-05', amount: 20000 });
  saveContribution(state, 'trip', { id: 'c2', date: '2026-11-02', amount: 30000 });
  saveGoal(state, {
    id: 'safe',
    name: 'Reserva <b>',
    target: 100000,
    subtitle: '<i>x</i>',
    openingAmount: 100000,
  });
  return state;
}
function setup(state: FinanceState = fixture()) {
  let applied: FinanceState | undefined;
  const commands = {
    commit: vi.fn(async (change: (s: FinanceState) => void) => {
      applied = structuredClone(state);
      change(applied);
    }),
    notify: vi.fn(),
  };
  let requestNew: () => void = () => {};
  const subscribeNew = vi.fn((listener: () => void) => {
    requestNew = listener;
    return () => {};
  });
  const view = render(
    <GoalsScreen
      snapshot={{ state, month: '2026-11' }}
      commands={commands}
      subscribeNew={subscribeNew}
    />,
  );
  return { ...view, commands, requestNew: () => requestNew(), applied: () => applied! };
}
const dialog = () => document.querySelector<HTMLElement>('#finance-react-dialog');
const goal = (name: string) =>
  screen.getByRole('heading', { name }).closest('article') as HTMLElement;
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('GoalsScreen: leitura', () => {
  it('mostra o progresso de cada meta e avisa quando foi atingida', () => {
    const { container } = setup();
    const trip = goal('Viagem');
    expect(trip.textContent).toMatch(/Fim do ano/);
    expect(trip.querySelector('.goal-total')!.textContent).toMatch(
      /R\$\s1\.500,00\s+de R\$\s5\.000,00/,
    );
    expect(trip.textContent).toMatch(/Faltam R\$\s3\.500,00 · 30% concluído/);
    expect((trip.querySelector('.track div') as HTMLElement).style.width).toBe('30%');
    const safe = goal('Reserva <b>');
    expect(safe.textContent).toContain('Meta atingida');
    expect((safe.querySelector('.track div') as HTMLElement).style.width).toBe('100%');
    expect(container.querySelector('.goal b, .goal i')).toBeNull();
    expect(screen.getByText(/não descontam automaticamente do saldo do mês/)).toBeTruthy();
  });

  it('sem metas, convida a criar a primeira', () => {
    setup(emptyState());
    expect(screen.getByText('Crie uma meta para começar a guardar.')).toBeTruthy();
  });
});

describe('GoalsScreen: criar e editar meta', () => {
  it('o botão "Nova meta" da barra abre o formulário e grava objetivo e já guardado em centavos', async () => {
    const { requestNew, commands, applied } = setup(emptyState());
    requestNew();
    await waitFor(() => expect(dialog()).not.toBeNull());
    expect(screen.getByRole('heading', { name: 'Nova meta' })).toBeTruthy();
    expect((screen.getByLabelText('Já guardado (R$)') as HTMLInputElement).value).toBe('0,00');
    type('Nome da meta', 'Carro');
    type('Objetivo (R$)', '12000,50');
    type('Já guardado (R$)', '1,10');
    type('Descrição (opcional)', 'Entrada');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), SAVED);
    expect(applied().goals).toEqual([
      expect.objectContaining({
        name: 'Carro',
        target: 1200050,
        subtitle: 'Entrada',
        current: 110,
        openingAmount: 110,
        contributions: [],
      }),
    ]);
  });

  it('editar preenche os valores, não pede "já guardado" e preserva o guardado e os aportes', async () => {
    const { applied } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Editar meta Viagem' }));
    expect(screen.getByRole('heading', { name: 'Editar meta' })).toBeTruthy();
    expect(screen.queryByLabelText('Já guardado (R$)')).toBeNull();
    expect((screen.getByLabelText('Objetivo (R$)') as HTMLInputElement).value).toBe('5000,00');
    type('Objetivo (R$)', '6000');
    type('Nome da meta', 'Viagem longa');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    const trip = applied().goals!.find((g) => g.id === 'trip')!;
    expect(trip).toMatchObject({
      name: 'Viagem longa',
      target: 600000,
      current: 150000,
      openingAmount: 100000,
    });
    expect(trip.contributions).toHaveLength(2);
    expect(applied().goals).toHaveLength(2);
  });

  it('valor inválido mostra o erro e não grava', async () => {
    const { requestNew, commands } = setup(emptyState());
    requestNew();
    await waitFor(() => expect(dialog()).not.toBeNull());
    type('Nome da meta', 'Carro');
    type('Objetivo (R$)', '1.000,00');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Use um valor como 120,50'),
    );
    expect(commands.commit).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('campos obrigatórios vazios: resume quais são e não grava', async () => {
    const { requestNew, commands } = setup(emptyState());
    requestNew();
    await waitFor(() => expect(dialog()).not.toBeNull());
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Confira: Nome da meta, Objetivo (R$).'),
    );
    expect(screen.getByLabelText('Nome da meta').getAttribute('aria-invalid')).toBe('true');
    // Digitar (evento input) limpa a marca de inválido.
    fireEvent.input(screen.getByLabelText('Nome da meta'), { target: { value: 'Carro' } });
    expect(screen.getByLabelText('Nome da meta').getAttribute('aria-invalid')).toBeNull();
    expect(commands.commit).not.toHaveBeenCalled();
  });

  it('falha ao gravar mantém o diálogo aberto com a mensagem', async () => {
    const { commands } = setup();
    commands.commit.mockRejectedValueOnce(
      new Error('Este registro foi alterado. Atualize a tela e revise antes de salvar.'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Editar meta Viagem' }));
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Este registro foi alterado'),
    );
    expect(dialog()).not.toBeNull();
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('Cancelar, Fechar e Esc fecham sem gravar', () => {
    const { commands } = setup();
    for (const close of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Fechar' })),
      () => fireEvent(dialog()!, new Event('cancel', { cancelable: true })),
    ]) {
      fireEvent.click(screen.getByRole('button', { name: 'Editar meta Viagem' }));
      expect(dialog()).not.toBeNull();
      close();
      expect(dialog()).toBeNull();
    }
    expect(commands.commit).not.toHaveBeenCalled();
  });
});

describe('GoalsScreen: aportes', () => {
  it('guardar abre com a data de hoje e soma o aporte em centavos exatos', async () => {
    const { applied } = setup();
    fireEvent.click(within(goal('Viagem')).getByRole('button', { name: /Guardar/ }));
    expect(screen.getByRole('heading', { name: 'Guardar para sua meta' })).toBeTruthy();
    expect(
      screen.getByText(/Viagem · este registro acompanha a meta, sem movimentar o saldo mensal/),
    ).toBeTruthy();
    expect((screen.getByLabelText('Data do aporte') as HTMLInputElement).value).toBe(today());
    type('Valor do aporte (R$)', '0,30');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    const trip = applied().goals!.find((g) => g.id === 'trip')!;
    expect(trip.current).toBe(150030);
    expect(trip.contributions).toHaveLength(3);
    expect(trip.contributions!.at(-1)).toMatchObject({ amount: 30, date: today() });
  });

  it('somar 0,10 e 0,20 dá exatamente 0,30 (sem erro de ponto flutuante)', async () => {
    const state = emptyState();
    saveGoal(state, { id: 'g', name: 'Meta', target: 100000, openingAmount: 0 });
    saveContribution(state, 'g', { id: 'a', date: '2026-11-01', amount: 10 });
    const { applied } = setup(state);
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    type('Valor do aporte (R$)', '0,20');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(applied().goals![0].current).toBe(30);
  });

  it('repetir depois de uma falha reaproveita o mesmo id: não duplica o aporte', async () => {
    const { commands } = setup();
    const ids: string[] = [];
    commands.commit.mockImplementation(async (change) => {
      const copy = structuredClone(fixture());
      change(copy);
      ids.push(copy.goals![0].contributions!.at(-1)!.id);
      if (ids.length === 1) throw new Error('Sem conexão com o armazenamento.');
    });
    fireEvent.click(within(goal('Viagem')).getByRole('button', { name: /Guardar/ }));
    type('Valor do aporte (R$)', '10');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Sem conexão'));
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('aporte de valor zero ou data vazia não grava', async () => {
    const { commands } = setup();
    fireEvent.click(within(goal('Viagem')).getByRole('button', { name: /Guardar/ }));
    type('Valor do aporte (R$)', '0');
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('valor positivo'));
    expect(commands.commit).not.toHaveBeenCalled();
  });
});

describe('GoalsScreen: histórico', () => {
  const open = () =>
    fireEvent.click(within(goal('Viagem')).getByRole('button', { name: 'Ver aportes' }));

  it('lista os aportes do mais novo ao mais antigo, com o valor guardado antes', () => {
    setup();
    open();
    expect(screen.getByRole('heading', { name: 'Aportes · Viagem' })).toBeTruthy();
    expect(screen.getByText(/Já guardado antes deste histórico: R\$\s1\.000,00\./)).toBeTruthy();
    const rows = [...document.querySelectorAll('.contribution-row')].map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/R\$\s300,00/);
    expect(rows[1]).toMatch(/R\$\s200,00/);
    expect(document.querySelector('#finance-react-dialog form')).toBeNull();
  });

  it('meta sem aportes mostra o aviso', () => {
    const state = emptyState();
    saveGoal(state, { id: 'g', name: 'Meta', target: 1000, openingAmount: 0 });
    setup(state);
    fireEvent.click(screen.getByRole('button', { name: 'Ver aportes' }));
    expect(screen.getByText('Nenhum aporte registrado neste histórico.')).toBeTruthy();
  });

  it('corrigir um aporte abre o formulário preenchido e recalcula o total', async () => {
    const { applied } = setup();
    open();
    fireEvent.click(screen.getByRole('button', { name: /Corrigir aporte de R\$\s300,00/ }));
    expect(screen.getByRole('heading', { name: 'Corrigir aporte' })).toBeTruthy();
    expect((screen.getByLabelText('Valor do aporte (R$)') as HTMLInputElement).value).toBe(
      '300,00',
    );
    expect((screen.getByLabelText('Data do aporte') as HTMLInputElement).value).toBe('2026-11-02');
    type('Valor do aporte (R$)', '350,00');
    save();
    await waitFor(() => expect(dialog()).toBeNull());
    const trip = applied().goals!.find((g) => g.id === 'trip')!;
    expect(trip.current).toBe(155000);
    expect(trip.contributions).toHaveLength(2);
    expect(trip.contributions!.find((c) => c.id === 'c2')!.amount).toBe(35000);
  });

  it('desfazer só acontece depois de confirmar e retira o valor apenas da meta', async () => {
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const { commands, applied } = setup();
    open();
    const undo = () =>
      fireEvent.click(screen.getByRole('button', { name: /Desfazer aporte de R\$\s200,00/ }));
    undo();
    expect(commands.commit).not.toHaveBeenCalled();
    undo();
    await waitFor(() => expect(commands.commit).toHaveBeenCalledOnce());
    expect(confirm).toHaveBeenLastCalledWith(
      'Desfazer este aporte? O valor será retirado apenas da meta.',
    );
    expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), 'Aporte desfeito.');
    const trip = applied().goals!.find((g) => g.id === 'trip')!;
    expect(trip.current).toBe(130000);
    expect(trip.contributions!.map((c) => c.id)).toEqual(['c2']);
    expect(document.querySelector('#finance-react-dialog')).not.toBeNull();
  });
});

describe('GoalsScreen: excluir meta', () => {
  it('só exclui depois de confirmar, e a falha vai para o aviso do app', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const { commands, applied } = setup();
    const del = () => fireEvent.click(screen.getByRole('button', { name: 'Excluir meta Viagem' }));
    del();
    expect(commands.commit).not.toHaveBeenCalled();
    del();
    await waitFor(() => expect(commands.commit).toHaveBeenCalledOnce());
    expect(confirm).toHaveBeenLastCalledWith('Excluir esta meta e seu histórico de aportes?');
    expect(commands.commit).toHaveBeenCalledWith(expect.any(Function), 'Meta excluída.');
    expect(applied().goals!.map((g) => g.id)).toEqual(['safe']);
    commands.commit.mockRejectedValueOnce(new Error('Meta não encontrada.'));
    del();
    await waitFor(() => expect(commands.notify).toHaveBeenCalledWith('Meta não encontrada.'));
  });
});
