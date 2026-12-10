import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FinanceShell, type ShellProps } from './FinanceShell';

afterEach(cleanup);
const base = (extra: Partial<ShellProps> = {}) => {
  const props: ShellProps = {
    view: 'overview',
    month: '2026-12',
    loading: false,
    loadError: '',
    compact: false,
    onView: vi.fn(),
    onMonth: vi.fn(),
    onNew: vi.fn(),
    onDownloadPreserved: vi.fn(),
    children: <p>conteúdo</p>,
    ...extra,
  };
  return { props, ...render(<FinanceShell {...props} />) };
};
const el = (c: ParentNode, sel: string) => c.querySelector<HTMLElement>(sel)!;

describe('FinanceShell', () => {
  it('marca a aba do grupo da tela e mostra título, mês e conteúdo', () => {
    const { container } = base({ view: 'goals' });
    expect(el(container, '#finance-tabs [data-view="planning"]').getAttribute('aria-current')).toBe(
      'page',
    );
    expect(el(container, '#finance-tabs [data-view="overview"]').hasAttribute('aria-current')).toBe(
      false,
    );
    expect(el(container, '#page-title').textContent).toBe('Planejamento');
    expect(el(container, '#month').textContent).toBe('Dezembro de 2026');
    expect(el(container, '#finance-react-screen').textContent).toBe('conteúdo');
    // Metas não tem seletor de mês.
    expect(el(container, '.toolbar').hidden).toBe(true);
  });

  it('abas de planejamento só aparecem no grupo e a ativa fica pressionada', () => {
    const { container, props } = base({ view: 'fixed' });
    expect(el(container, '#planning-tabs').hidden).toBe(false);
    expect(screen.getByRole('button', { name: 'Contas fixas' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Metas' }));
    expect(props.onView).toHaveBeenCalledWith('goals');
    cleanup();
    expect(el(base({ view: 'overview' }).container, '#planning-tabs').hidden).toBe(true);
  });

  it('o botão "Novo ..." muda de rótulo por tela e some em Contas', () => {
    for (const [view, label] of [
      ['overview', 'Novo lançamento'],
      ['fixed', 'Nova conta fixa'],
      ['goals', 'Nova meta'],
    ] as const) {
      const { container, props, unmount } = base({ view });
      const button = el(container, '#new-entry');
      expect(button.getAttribute('aria-label')).toBe(label);
      fireEvent.click(button);
      expect(props.onNew).toHaveBeenCalledOnce();
      unmount();
    }
    expect(el(base({ view: 'wallets' }).container, '#new-entry').hidden).toBe(true);
  });

  it('no celular o botão fica na barra inferior; no resto, no título', () => {
    const wide = base({ compact: false });
    expect(wide.container.querySelector('.nav-new-slot #new-entry')).toBeNull();
    expect(wide.container.querySelector('.page-heading #new-entry')).not.toBeNull();
    cleanup();
    const narrow = base({ compact: true });
    expect(narrow.container.querySelector('.nav-new-slot #new-entry')).not.toBeNull();
    expect(narrow.container.querySelector('.page-heading #new-entry')).toBeNull();
  });

  it('troca de mês e de aba pelos botões', () => {
    const { props } = base();
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }));
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(props.onMonth).toHaveBeenNthCalledWith(1, -1);
    expect(props.onMonth).toHaveBeenNthCalledWith(2, 1);
    fireEvent.click(screen.getByRole('button', { name: /Lançamentos/ }));
    expect(props.onView).toHaveBeenCalledWith('transactions');
  });

  it('carregando: esqueleto, barra em carga, sem conteúdo e botão sem ação', () => {
    const { container, props } = base({ loading: true });
    expect(el(container, '#finance-tabs').classList.contains('loading')).toBe(true);
    expect(container.querySelector('.skeleton-screen')).not.toBeNull();
    expect(el(container, '#content').hidden).toBe(false);
    expect(el(container, '#finance-react-screen').hidden).toBe(true);
    expect(el(container, '#finance-react-screen').textContent).toBe('');
    fireEvent.click(el(container, '#new-entry'));
    expect(props.onNew).not.toHaveBeenCalled();
  });

  it('erro de leitura: mostra a mensagem, desabilita o botão e oferece recuperar', () => {
    const { container, props } = base({ loadError: 'Leitura falhou.' });
    expect(el(container, '#content').textContent).toContain('Leitura falhou.');
    expect(el(container, '#finance-react-screen').hidden).toBe(true);
    expect(el(container, '#new-entry').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Baixar dados preservados' }));
    expect(props.onDownloadPreserved).toHaveBeenCalledOnce();
  });
});
