import { useMemo } from 'react';
import {
  monthlyRows,
  overdueRows,
  overviewData,
  summaryTotals,
  type FinanceRow,
  type FinanceState,
  type OverdueRow,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { isCreditMethod } from '../../../../previews/controle-financeiro/entry-form.mjs';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { dateName, money, monthName } from './format';
import { GoTo, Icon, Panel } from './Panel';

type Commands = Pick<
  FinanceCommands,
  'newEntry' | 'newFixed' | 'payFixed' | 'openEntry' | 'showPending' | 'reviewMonth'
>;

export function OverviewScreen({
  snapshot,
  todayIso,
  commands,
  onNavigate,
}: {
  snapshot: FinanceSnapshot;
  todayIso: string;
  commands: Commands;
  onNavigate: (view: string) => void;
}) {
  const { state, month } = snapshot;
  const data = useMemo(
    () => ({
      rows: monthlyRows(state, month),
      totals: summaryTotals(state, month),
      budget: overviewData(state, month).budget,
      overdue: overdueRows(state, month, todayIso),
    }),
    [state, month, todayIso],
  );
  if (!state.entries.length && !state.fixedAccounts?.length && !state.goals?.length)
    return <Welcome commands={commands} onNavigate={onNavigate} />;
  const hasLate = data.rows.some((r) => r.type === 'expense' && !r.paid && r.date < todayIso);
  return (
    <>
      <Balance totals={data.totals} />
      <Budget budget={data.budget} onNavigate={onNavigate} />
      <Panel
        title="Contas próximas do vencimento"
        action={<GoTo label="Ver todas" onClick={() => onNavigate('transactions')} />}
      >
        <Bills rows={data.rows} state={state} todayIso={todayIso} commands={commands} />
        {hasLate && (
          <button type="button" className="text-button" onClick={commands.showPending}>
            Ver contas pendentes e atrasadas
          </button>
        )}
        {data.overdue.length > 0 && (
          <details className="summary-old-pending">
            <summary>Pendências de meses anteriores</summary>
            <OldPending list={data.overdue} commands={commands} />
          </details>
        )}
      </Panel>
      <Recent
        rows={data.rows}
        state={state}
        month={month}
        commands={commands}
        onNavigate={onNavigate}
      />
    </>
  );
}

function Welcome({
  commands,
  onNavigate,
}: {
  commands: Commands;
  onNavigate: (v: string) => void;
}) {
  return (
    <section className="panel welcome-panel" aria-labelledby="welcome-title">
      <h2 id="welcome-title">Vamos começar</h2>
      <ol className="welcome-steps">
        <li>
          <div>
            <strong>Registre uma receita ou despesa</strong>
          </div>
          <button type="button" className="primary" onClick={commands.newEntry}>
            <Icon name="plus" /> Novo lançamento
          </button>
        </li>
        <li>
          <div>
            <strong>Defina limites por categoria</strong>
            <small>Acompanhe quanto ainda pode gastar.</small>
          </div>
          <button type="button" className="secondary" onClick={() => onNavigate('budget')}>
            Planejar
          </button>
        </li>
        <li>
          <div>
            <strong>Cadastre contas que se repetem</strong>
            <small>Aluguel, internet ou assinaturas.</small>
          </div>
          <button type="button" className="secondary" onClick={commands.newFixed}>
            Nova conta fixa
          </button>
        </li>
      </ol>
    </section>
  );
}

function Balance({ totals }: { totals: ReturnType<typeof summaryTotals> }) {
  const spent =
    totals.income > 0 ? Math.round((totals.operatingExpense / totals.income) * 100) : null;
  return (
    <section className="overview-balance" aria-label="Saldos e movimentação mensal">
      <div className="monthly-result">
        <span>Sobrou no mês</span>
        <strong className={totals.remainingAfterSaving < 0 ? 'pink' : 'green'}>
          {money(totals.remainingAfterSaving)}
        </strong>
      </div>
      <div className="overview-flow">
        <p>
          <span>Entrou</span>
          <strong className="green">{money(totals.income)}</strong>
        </p>
        <p>
          <span>Saiu</span>
          <strong className="pink">{money(totals.operatingExpense)}</strong>
        </p>
      </div>
      <div className="spend-meter">
        {spent === null ? (
          <p className="spend-text">Sem receitas no mês</p>
        ) : (
          <>
            <div className="spend-track" role="img" aria-label={`Gasto de ${spent}% do que entrou`}>
              <div
                className={`spend-fill${spent > 100 ? ' over' : ''}`}
                style={{ width: `${Math.min(100, spent)}%` }}
              />
            </div>
            <p className="spend-text">Você gastou {spent}% do que entrou</p>
          </>
        )}
      </div>
      <p className="saved-line">
        <span>Guardado</span>
        <strong className="purple">{money(totals.invested)}</strong>
      </p>
    </section>
  );
}

function Budget({
  budget: b,
  onNavigate,
}: {
  budget: ReturnType<typeof overviewData>['budget'];
  onNavigate: (view: string) => void;
}) {
  const percent = b.limit ? Math.min(100, Math.round((b.used / b.limit) * 100)) : b.used ? 100 : 0;
  return (
    <section className="panel summary-budget" aria-label="Orçamento mensal">
      <div className="recent-heading">
        <h2>Orçamento mensal</h2>
        <GoTo label={b.defined ? 'Ajustar' : 'Definir'} onClick={() => onNavigate('budget')} />
      </div>
      {b.defined ? (
        <>
          <div className="budget-line">
            <span>
              {money(b.used)} de {money(b.limit)}
            </span>
            <strong className={b.remaining < 0 ? 'pink' : 'green'}>
              {b.remaining < 0 ? 'Excedeu' : 'Restam'} {money(Math.abs(b.remaining))}
            </strong>
          </div>
          <div
            className="track"
            role="progressbar"
            aria-label="Uso do orçamento"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              style={{
                width: `${percent}%`,
                background: `var(--${b.remaining < 0 ? 'pink' : 'purple'})`,
              }}
            />
          </div>
          <small>
            {b.scope === 'global' ? 'Limite total do mês' : 'Soma dos limites por categoria'} ·
            despesas pagas e previstas.
            {b.outside ? ` ${money(b.outside)} em categorias sem limite, fora desta barra.` : ''}
          </small>
        </>
      ) : (
        <p className="muted">
          Defina limites por categoria para acompanhar quanto ainda pode gastar.
        </p>
      )}
    </section>
  );
}

function Bills({
  rows,
  state,
  todayIso,
  commands,
}: {
  rows: FinanceRow[];
  state: FinanceState;
  todayIso: string;
  commands: Commands;
}) {
  const pending = rows
    .filter((r) => r.type === 'expense' && !r.paid && r.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);
  if (!pending.length) return <div className="empty">Nenhuma conta a vencer neste mês.</div>;
  return (
    <>
      {pending.map((r) => (
        <div className="bill" key={r.id}>
          <div className="bill-date">
            {r.date.slice(-2)}
            <small>{r.source === 'fixed' ? 'FIXA' : 'AVULSA'}</small>
          </div>
          <div className="bill-info">
            {r.name}
            <small>
              {state.methods.find((m) => m.id === r.paymentMethodId)?.name || 'Não informado'}
            </small>
          </div>
          <div className="bill-value">
            {money(r.remainingAmount ?? r.amount)}
            {r.source === 'fixed' && r.accountId ? (
              <button type="button" onClick={() => commands.payFixed(r.accountId!)}>
                Pagar competência
              </button>
            ) : (
              <button type="button" onClick={() => commands.openEntry(r.id)}>
                Editar pagamento
              </button>
            )}
          </div>
        </div>
      ))}
    </>
  );
}

function OldPending({ list, commands }: { list: OverdueRow[]; commands: Commands }) {
  return (
    <Panel
      title="Pendências anteriores"
      subtitle={`${list.length} conta(s) · ${money(list.reduce((n, r) => n + r.remainingAmount, 0))} em aberto`}
    >
      <p className="muted">Não entram no resultado deste mês.</p>
      <details className="old-pending">
        <summary>Ver pendências</summary>
        {list.map((r) => (
          <div className="old-pending-row" key={r.id + r.month}>
            <div>
              <strong>{r.name}</strong>
              <small>
                {monthName(r.month)} · {money(r.remainingAmount)} a pagar
              </small>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => commands.reviewMonth(r.month)}
            >
              Abrir mês
            </button>
          </div>
        ))}
      </details>
    </Panel>
  );
}

function Recent({
  rows,
  state,
  month,
  commands,
  onNavigate,
}: {
  rows: FinanceRow[];
  state: FinanceState;
  month: string;
  commands: Commands;
  onNavigate: (view: string) => void;
}) {
  const recent = rows.slice(0, 5);
  const status = (r: FinanceRow) => {
    if (r.paid) {
      const credit =
        r.type === 'expense' &&
        isCreditMethod(state.methods.find((m) => m.id === r.paymentMethodId));
      return credit ? ' · No crédito' : '';
    }
    return r.paidAmount ? ` · Parcial: pago ${money(r.paidAmount)}` : ' · Pendente';
  };
  return (
    <section className="recent-transactions" aria-labelledby="recent-title">
      <div className="recent-heading">
        <h2 id="recent-title">Últimos lançamentos</h2>
        <GoTo label="Ver todos" onClick={() => onNavigate('transactions')} />
      </div>
      {recent.length ? (
        <ul>
          {recent.map((r) => (
            <li key={r.id}>
              <div>
                <strong>
                  {r.name}
                  {r.seriesId ? ` · ${r.seriesIndex}/${r.seriesCount}` : ''}
                </strong>
                <small>
                  {dateName(r.date)}
                  {status(r)}
                </small>
              </div>
              <span className={r.type === 'income' ? 'green' : 'pink'}>
                {r.type === 'income' ? '+' : '−'} {money(r.amount)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <p>Nenhum lançamento em {monthName(month).toLowerCase()}.</p>
          <button type="button" className="text-button" onClick={commands.newEntry}>
            <Icon name="plus" /> Novo lançamento
          </button>
        </div>
      )}
    </section>
  );
}
