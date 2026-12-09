import { useMemo } from 'react';
import {
  compareMonths,
  monthlyRows,
  monthProjection,
  overviewData,
  recentMonths,
  savingsMessage,
  summaryTotals,
  type FinanceRow,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { compactMoney, money, monthName, shortMonth } from './format';
import { Panel } from './Panel';

const paidValue = (r: FinanceRow) => r.paidAmount ?? (r.paid ? r.amount : 0);
const Empty = ({ children }: { children: string }) => <div className="empty">{children}</div>;
const NO_PAID_EXPENSE = 'Nenhuma despesa paga neste mês.';

export function AnalysisScreen({
  snapshot,
  todayIso,
  commands,
}: {
  snapshot: FinanceSnapshot;
  todayIso: string;
  commands: Pick<FinanceCommands, 'showCategory' | 'openEntry' | 'openFixed'>;
}) {
  const { state, month } = snapshot;
  const data = useMemo(() => {
    const rows = monthlyRows(state, month);
    return {
      rows,
      totals: summaryTotals(state, month),
      projection: monthProjection(state, month, todayIso),
      months: recentMonths(state, todayIso, 6),
      categories: overviewData(state, month).categories,
      comparison: compareMonths(state, month),
    };
  }, [state, month, todayIso]);
  const { totals, projection, months, categories, comparison } = data;
  const expenses = data.rows.filter((r) => r.type === 'expense');
  return (
    <>
      {projection && (
        <Panel
          title="Fechamento previsto"
          subtitle="Contas previstas do mês, mais a média diária de gasto pago até hoje."
        >
          <p>
            <strong className={projection.projected < 0 ? 'pink' : 'green'}>
              {money(projection.projected)}
            </strong>{' '}
            sobra estimada no fim do mês
          </p>
          <p className="muted">
            Média de {money(projection.dailySpend)} por dia nos {projection.daysPassed} dias
            passados. Restam {projection.daysInMonth - projection.daysPassed} dias.
          </p>
        </Panel>
      )}
      <Panel title="Guardado no mês" subtitle="Lançamentos da categoria Reserva e Investimentos.">
        <p>
          <strong className="green">{money(totals.invested)}</strong>
        </p>
        <p className="muted">{savingsMessage(totals)}</p>
      </Panel>
      <RecentMonths months={months} />
      <CategorySpending categories={categories} onSelect={commands.showCategory} />
      <SourceSplit expenses={expenses} />
      <TopExpenses expenses={expenses} commands={commands} />
      <MonthComparison
        comparison={comparison}
        current={totals}
        prior={comparison.previous ? summaryTotals(state, comparison.previous) : null}
      />
    </>
  );
}

function RecentMonths({ months }: { months: ReturnType<typeof recentMonths> }) {
  const income = months.reduce((n, m) => n + m.income, 0);
  const invested = months.reduce((n, m) => n + m.invested, 0);
  const share = income > 0 ? Math.round((invested / income) * 100) : null;
  const top = Math.max(1, ...months.map((m) => m.invested));
  return (
    <Panel
      title="Últimos 6 meses"
      subtitle="Valor guardado em cada mês. Em rosa, meses com saldo negativo."
    >
      {share === null ? (
        <p className="muted">Sem receitas pagas nos últimos 6 meses.</p>
      ) : (
        <p>
          Você guardou <strong className="green">{share}%</strong> do que recebeu nesses meses.
        </p>
      )}
      <ul className="month-bars">
        {months.map((m) => {
          if (!m.hasData)
            return (
              <li
                key={m.month}
                className="month-bar"
                aria-label={`${monthName(m.month)}: sem dados`}
              >
                <span className="bar-track" />
                <small>{shortMonth(m.month)}</small>
                <em className="muted">—</em>
              </li>
            );
          const negative = m.balance < 0;
          return (
            <li
              key={m.month}
              className={`month-bar${negative ? ' negative' : ''}`}
              aria-label={`${monthName(m.month)}: guardado ${money(m.invested)}, ${negative ? 'saldo negativo de ' + money(-m.balance) : 'sobrou ' + money(m.balance)}`}
            >
              <span className="bar-track">
                <i style={{ height: `${Math.round((m.invested / top) * 100)}%` }} />
              </span>
              <small>{shortMonth(m.month)}</small>
              <strong>{compactMoney(m.invested)}</strong>
              {negative && (
                <em className="pink" aria-hidden="true">
                  ▼
                </em>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function CategorySpending({
  categories,
  onSelect,
}: {
  categories: ReturnType<typeof overviewData>['categories'];
  onSelect: (categoryId: string) => void;
}) {
  const total = categories.reduce((sum, c) => sum + c.value, 0);
  // Rosca em SVG: cada categoria é um círculo de raio 60 com traço parcial (perímetro ≈ 377).
  const perimeter = 2 * Math.PI * 60;
  let offset = 0;
  const slices = categories.map((c) => {
    const length = (c.value / total) * perimeter;
    const slice = { id: c.id, color: c.color, length, offset };
    offset += length;
    return slice;
  });
  return (
    <Panel
      title="Gastos por categoria"
      subtitle="Despesas pagas no mês. Toque para ver os lançamentos."
    >
      {categories.length ? (
        <>
          <svg
            className="category-donut"
            viewBox="0 0 160 160"
            role="img"
            aria-label="Distribuição das despesas pagas por categoria"
          >
            <g transform="rotate(-90 80 80)">
              {slices.map((s) => (
                <circle
                  key={s.id}
                  r="60"
                  cx="80"
                  cy="80"
                  fill="none"
                  stroke={s.color}
                  strokeWidth="28"
                  strokeDasharray={`${s.length} ${perimeter - s.length}`}
                  strokeDashoffset={-s.offset}
                />
              ))}
            </g>
            <text x="80" y="76" textAnchor="middle" fill="#9e91ae" fontSize="11">
              Total pago
            </text>
            <text x="80" y="94" textAnchor="middle" fill="#eee6f9" fontSize="12">
              {money(total)}
            </text>
          </svg>
          <div className="category-ranking">
            {categories.map((c) => (
              <button key={c.id} type="button" onClick={() => onSelect(c.id)}>
                <span>
                  <i className="category-swatch" style={{ background: c.color }} />
                  {c.name}
                </span>
                <strong>{money(c.value)}</strong>
              </button>
            ))}
          </div>
        </>
      ) : (
        <Empty>{NO_PAID_EXPENSE}</Empty>
      )}
    </Panel>
  );
}

function SourceSplit({ expenses }: { expenses: FinanceRow[] }) {
  const sum = (source: FinanceRow['source']) =>
    expenses.filter((r) => r.source === source).reduce((n, r) => n + paidValue(r), 0);
  const fixed = sum('fixed');
  const entry = sum('entry');
  const total = fixed + entry;
  const share = total ? Math.round((fixed / total) * 100) : 0;
  return (
    <Panel title="Fixas x avulsas" subtitle="Despesas pagas no mês.">
      {total ? (
        <>
          <div
            className="source-split"
            role="img"
            aria-label={`Contas fixas ${share}%, avulsas ${100 - share}%`}
          >
            <i style={{ width: `${share}%` }} />
          </div>
          <div className="source-legend">
            <span>
              <i className="source-fixed" />
              Contas fixas
            </span>
            <strong>
              {money(fixed)} · {share}%
            </strong>
          </div>
          <div className="source-legend">
            <span>
              <i className="source-entry" />
              Avulsos
            </span>
            <strong>
              {money(entry)} · {100 - share}%
            </strong>
          </div>
        </>
      ) : (
        <Empty>{NO_PAID_EXPENSE}</Empty>
      )}
    </Panel>
  );
}

function TopExpenses({
  expenses,
  commands,
}: {
  expenses: FinanceRow[];
  commands: Pick<FinanceCommands, 'openEntry' | 'openFixed'>;
}) {
  const top = expenses
    .filter((r) => paidValue(r) > 0)
    .sort((a, b) => paidValue(b) - paidValue(a) || a.id.localeCompare(b.id))
    .slice(0, 5);
  return (
    <Panel title="Maiores gastos do mês" subtitle="Despesas pagas, da maior para a menor.">
      {top.length ? (
        <ul className="top-expenses">
          {top.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() =>
                  r.source === 'fixed' && r.accountId
                    ? commands.openFixed(r.accountId)
                    : commands.openEntry(r.id)
                }
              >
                <span>{r.name}</span>
                <strong>{money(paidValue(r))}</strong>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{NO_PAID_EXPENSE}</Empty>
      )}
    </Panel>
  );
}

type Totals = ReturnType<typeof summaryTotals>;
function MonthComparison({
  comparison,
  current,
  prior,
}: {
  comparison: ReturnType<typeof compareMonths>;
  current: Totals;
  prior: Totals | null;
}) {
  if (!comparison.previous || !prior) return null;
  const title = 'Comparar com o mês anterior';
  const subtitle = monthName(comparison.previous);
  if (!comparison.hasPrior)
    return (
      <Panel title={title} subtitle={subtitle}>
        <p className="muted">Ainda não há lançamentos no mês anterior para comparar.</p>
      </Panel>
    );
  const line = (label: string, now: number, before: number) => (
    <div className="comparison-row">
      <span>{label}</span>
      <strong>{money(now)}</strong>
      <small>
        {now === before
          ? 'Sem mudança'
          : `${money(Math.abs(now - before))} ${now > before ? 'a mais' : 'a menos'}`}{' '}
        · antes {money(before)}
      </small>
    </div>
  );
  return (
    <Panel title={title} subtitle={subtitle}>
      <div className="month-comparison">
        {line('Entradas recebidas', current.income, prior.income)}
        {line('Despesas pagas', current.operatingExpense, prior.operatingExpense)}
        {line('Guardado', current.invested, prior.invested)}
        {line('Resultado do mês', current.resultBeforeSaving, prior.resultBeforeSaving)}
        {current.invested || prior.invested
          ? line('Restante após guardar', current.remainingAfterSaving, prior.remainingAfterSaving)
          : null}
      </div>
      <p className="muted">
        Valores confirmados por competência. O mês em andamento pode estar incompleto.
      </p>
    </Panel>
  );
}
