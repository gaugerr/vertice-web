import type { ReactNode } from 'react';
import {
  financeGroup,
  planningViews,
} from '../../../../previews/controle-financeiro/finance-navigation.mjs';
import { Icon, Panel } from '../screens/Panel';
import { monthName } from '../screens/format';

// Casca do Financeiro (abas, título, mês e botão "Novo ..."). Mantém os ids e as classes que o CSS usa.
const screens: Record<string, [string, string]> = {
  overview: ['Resumo', ''],
  more: ['Mais', ''],
  wallets: ['Contas e saldos', 'Saldos manuais calculados apenas com os movimentos vinculados.'],
  transactions: ['Lançamentos', ''],
  fixed: ['Planejamento', ''],
  budget: ['Planejamento', ''],
  goals: ['Planejamento', ''],
  analysis: ['Análises', 'Como o mês se move, por categoria e pelo comparativo com o anterior.'],
  wealth: ['Patrimônio', 'Investimentos e metas, sem estimar seu patrimônio total.'],
};
const newLabel = (view: string) =>
  view === 'fixed' ? 'Nova conta fixa' : view === 'goals' ? 'Nova meta' : 'Novo lançamento';
const tabs = [
  ['overview', 'home', 'Resumo'],
  ['transactions', 'arrows', 'Lançamentos'],
  ['planning', 'planning', 'Planejamento'],
] as const;
const planning = [
  ['budget', 'Orçamentos'],
  ['fixed', 'Contas fixas'],
  ['goals', 'Metas'],
] as const;

export interface ShellProps {
  view: string;
  month: string;
  // Enquanto os dados não chegam: esqueleto, abas e botão sem ícones e sem ação.
  loading: boolean;
  loadError: string;
  // No celular o botão "Novo ..." fica na barra inferior.
  compact: boolean;
  onView(view: string): void;
  onMonth(delta: number): void;
  onNew(): void;
  onDownloadPreserved(): void;
  children: ReactNode;
}

function Skeleton() {
  const row = (a: string, b: string) => (
    <div className="sk-row">
      <span className="sk sk-icon"></span>
      <div className="sk-lines">
        <span className={`sk sk-line ${a}`}></span>
        <span className={`sk sk-line ${b}`}></span>
      </div>
      <span className="sk sk-value"></span>
    </div>
  );
  return (
    <div className="skeleton-screen" role="status" aria-label="Carregando seus dados">
      <div className="skeleton-panel">
        <span className="sk sk-title"></span>
        <div className="sk-metrics">
          <span className="sk sk-metric"></span>
          <span className="sk sk-metric"></span>
          <span className="sk sk-metric"></span>
        </div>
      </div>
      <div className="skeleton-panel">
        <span className="sk sk-title short"></span>
        {row('w60', 'w40')}
        {row('w50', 'w30')}
        {row('w70', 'w40')}
      </div>
    </div>
  );
}

export function FinanceShell({
  view,
  month,
  loading,
  loadError,
  compact,
  onView,
  onMonth,
  onNew,
  onDownloadPreserved,
  children,
}: ShellProps) {
  const [title, subtitle] = loading
    ? ['Resumo', 'Um olhar simples para o que entra, o que sai e o que vem pela frente.']
    : (screens[view] ?? screens.overview);
  const group = financeGroup(view);
  const isPlanning = planningViews.includes(view);
  const label = newLabel(view);
  const newEntry = (
    <button
      className="primary"
      id="new-entry"
      type="button"
      hidden={view === 'wallets'}
      disabled={Boolean(loadError)}
      aria-label={loading ? undefined : label}
      onClick={loading ? undefined : onNew}
    >
      {loading ? (
        <>
          <span data-icon="plus"></span> Novo lançamento
        </>
      ) : (
        <>
          <Icon name="plus" />
          <span className="btn-label">{label}</span>
        </>
      )}
    </button>
  );
  return (
    <>
      <nav
        id="finance-tabs"
        className={`section-nav${loading ? ' loading' : ''}`}
        aria-label="Seções do financeiro"
      >
        {tabs.slice(0, 2).map(([id, icon, text]) => (
          <TabButton key={id} {...{ id, icon, text, group, loading, onView }} />
        ))}
        <span className="nav-new-slot">{compact && newEntry}</span>
        <TabButton
          id="planning"
          icon="planning"
          text="Planejamento"
          {...{ group, loading, onView }}
        />
      </nav>
      <section id="finance-area" data-view={loading ? undefined : view}>
        <div className="page-heading">
          <div>
            <h1 id="page-title">{title}</h1>
            <p id="page-subtitle" hidden={!subtitle}>
              {subtitle}
            </p>
          </div>
          {!compact && newEntry}
        </div>
        <div className="toolbar" hidden={['goals', 'wallets'].includes(view)}>
          <div className="month-control">
            <button
              type="button"
              id="prev-month"
              aria-label="Mês anterior"
              onClick={() => onMonth(-1)}
            >
              <span>{!loading && <Icon name="left" />}</span>
            </button>
            <span id="month">{!loading && monthName(month)}</span>
            <button
              type="button"
              id="next-month"
              aria-label="Próximo mês"
              onClick={() => onMonth(1)}
            >
              <span>{!loading && <Icon name="right" />}</span>
            </button>
          </div>
        </div>
        <nav
          id="planning-tabs"
          className="planning-tabs"
          aria-label="Planejamento"
          hidden={!isPlanning}
        >
          {planning.map(([id, text]) => (
            <button
              key={id}
              type="button"
              data-view={id}
              className={view === id ? 'active' : undefined}
              aria-pressed={!loading && view === id}
              onClick={() => onView(id)}
            >
              {text}
            </button>
          ))}
        </nav>
        <div id="content" aria-live="polite" hidden={!loading && !loadError}>
          {loadError ? (
            <Panel
              title="Seus dados foram preservados"
              subtitle="O financeiro está indisponível até a leitura ou gravação ser restabelecida."
            >
              <p className="error">{loadError}</p>
              <div className="recovery-actions">
                <button type="button" className="secondary" onClick={onDownloadPreserved}>
                  Baixar dados preservados
                </button>
                <button type="button" className="primary" onClick={() => window.location.reload()}>
                  Tentar novamente
                </button>
              </div>
              <p className="muted">
                Não limpe os dados do site. As listas de compras continuam separadas.
              </p>
            </Panel>
          ) : (
            loading && <Skeleton />
          )}
        </div>
        <div id="finance-react-screen" hidden={loading || Boolean(loadError)}>
          {!loading && !loadError && children}
        </div>
        <footer>vértice.</footer>
      </section>
    </>
  );
}

function TabButton({
  id,
  icon,
  text,
  group,
  loading,
  onView,
}: {
  id: string;
  icon: 'home' | 'arrows' | 'planning';
  text: string;
  group: string;
  loading: boolean;
  onView(view: string): void;
}) {
  const active = !loading && group === id;
  return (
    <button
      type="button"
      data-view={id}
      className={active ? 'active' : undefined}
      aria-current={active ? 'page' : undefined}
      onClick={() => onView(id)}
    >
      <span data-icon={loading ? icon : undefined}>{!loading && <Icon name={icon} />}</span>
      <small>{text}</small>
    </button>
  );
}
