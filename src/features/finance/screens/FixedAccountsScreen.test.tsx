import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { emptyState } from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { FixedAccountsScreen } from './FixedAccountsScreen';
import { MONTH, TODAY, account, fixedFixture } from './fixedFixture';
import { saveFixed } from '../../../../previews/controle-financeiro/finance-domain.mjs';

afterEach(cleanup);
function setup(state = fixedFixture()) {
  const commands = { newFixed: vi.fn(), payFixed: vi.fn(), openFixed: vi.fn() };
  const view = render(
    <FixedAccountsScreen snapshot={{ state, month: MONTH }} todayIso={TODAY} commands={commands} />,
  );
  return { ...view, commands };
}
// A linha de lançamento da competência (o nome também aparece na lista de contas cadastradas).
const rowOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('article.transaction')].find((a) =>
    a.textContent!.includes(name),
  )!;
const panel = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;

describe('FixedAccountsScreen', () => {
  it('separa as competências do mês em pendentes, atrasadas e pagas', () => {
    setup();
    expect(within(panel('Pendentes')).getByText('Aluguel <b>')).toBeTruthy();
    expect(within(panel('Atrasadas')).getByText('Internet')).toBeTruthy();
    expect(within(panel('Pagas')).getByText('Luz')).toBeTruthy();
    expect(screen.getAllByText('1 competência(s) em novembro de 2026')).toHaveLength(3);
    expect(rowOf('Antiga')).toBeUndefined();
  });

  it('resume o total previsto, o pago e o que falta pagar em centavos exatos', () => {
    const { container } = setup();
    const values = [...container.querySelectorAll('.fixed-summary strong')].map((n) =>
      n.textContent!.replace(/\s/g, ' '),
    );
    expect(values).toEqual(['R$ 1.500,00', 'R$ 200,00', 'R$ 1.300,00']);
  });

  it('cada linha mostra categoria, origem, vencimento e situação; texto do usuário é só texto', () => {
    const { container } = setup();
    const rent = rowOf('Aluguel <b>');
    expect(rent.textContent).toMatch(/Moradia · Conta fixa · 20 de nov\./);
    expect(rent.textContent).toMatch(/−\s?R\$\s1\.200,00/);
    expect(within(rent).getByRole('img', { name: 'Pendente' })).toBeTruthy();
    const light = rowOf('Luz');
    expect(light.textContent).toMatch(/Pago em 10 de nov\./);
    expect(within(light).queryByRole('img', { name: 'Pendente' })).toBeNull();
    expect(container.querySelector('.transaction b')).toBeNull();
  });

  it('o menu da linha paga e oferece Detalhes; só a pendente oferece Pagar, e o menu fecha ao escolher', () => {
    const { commands } = setup();
    const light = rowOf('Luz');
    expect(within(light).queryByRole('button', { name: /Pagar/ })).toBeNull();
    const rent = rowOf('Aluguel <b>');
    const menu = rent.querySelector('details') as HTMLDetailsElement;
    menu.open = true;
    fireEvent.click(within(rent).getByRole('button', { name: /Pagar/ }));
    expect(commands.payFixed).toHaveBeenCalledWith('rent');
    expect(menu.open).toBe(false);
    fireEvent.click(within(rent).getByRole('button', { name: /Detalhes/ }));
    expect(commands.openFixed).toHaveBeenCalledWith('rent');
  });

  it('lista as contas cadastradas com vigência e abre detalhes ou uma nova conta', () => {
    const { commands } = setup();
    const registered = panel('Minhas contas cadastradas');
    const items = [...registered.querySelectorAll('.registered-account')].map((a) =>
      a.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(items).toEqual([
      'Aluguel <b>Desde 10/2026 · mensalDetalhes e histórico',
      'InternetDesde 11/2026 · mensalDetalhes e histórico',
      'LuzDesde 11/2026 · mensalDetalhes e histórico',
      'AntigaDesde 01/2026 · término 03/2026Detalhes e histórico',
    ]);
    fireEvent.click(
      within(registered.querySelectorAll('.registered-account')[3] as HTMLElement).getByRole(
        'button',
      ),
    );
    expect(commands.openFixed).toHaveBeenCalledWith('old');
    fireEvent.click(within(registered).getByRole('button', { name: /Nova conta/ }));
    expect(commands.newFixed).toHaveBeenCalledOnce();
  });

  it('sem contas, orienta o primeiro cadastro e as seções ficam vazias', () => {
    setup(emptyState());
    expect(screen.getByText(/Nenhuma conta fixa cadastrada\./)).toBeTruthy();
    expect(screen.getAllByText('Nenhuma conta nesta situação.')).toHaveLength(3);
  });

  it('uma conta que ainda não começou não aparece nas competências do mês', () => {
    const state = emptyState();
    saveFixed(
      state,
      account({ id: 'future', name: 'Futura', startMonth: '2027-01', from: '2027-01' }),
    );
    setup(state);
    expect(rowOf('Futura')).toBeUndefined();
    expect(screen.getAllByText('0 competência(s) em novembro de 2026')).toHaveLength(3);
  });
});
