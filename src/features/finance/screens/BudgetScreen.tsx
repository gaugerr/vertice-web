import { useMemo, useState } from 'react';
import {
  adjacentMonth,
  budgetsFor,
  cents,
  copyPreviousBudget,
  monthlyRows,
  overviewData,
  saveBudget,
  type FinanceCategory,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { saveMonthlyLimit } from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import {
  budgetPercent,
  budgetStatus,
} from '../../../../previews/controle-financeiro/presentation.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { FinanceDialog } from './FinanceDialog';
import { decimal, money, monthName } from './format';
import { MonthlyBudget } from './MonthlyBudget';
import { Panel } from './Panel';

type Commands = Pick<FinanceCommands, 'commit' | 'notify'>;
type Item = {
  c: FinanceCategory;
  used: number;
  limit: number | null;
  status: ReturnType<typeof budgetStatus>;
  p: number;
};
const SAVED = 'Salvo. Acompanhe a sincronização.';
// Campo vazio remove o limite; zero é válido.
const limitOf = (data: FormData) => {
  const text = String(data.get('amount') ?? '').trim();
  return text ? cents(text, { allowZero: true }) : null;
};

export function BudgetScreen({
  snapshot,
  commands,
  onNavigate,
}: {
  snapshot: FinanceSnapshot;
  commands: Commands;
  onNavigate: (view: string) => void;
}) {
  const { state, month } = snapshot;
  // Também o mês do formulário aberto: um diálogo aberto não muda de mês.
  const [editing, setEditing] = useState<'monthly' | { id: string } | null>(null);
  const data = useMemo(() => {
    const spent = new Map<string, number>();
    for (const r of monthlyRows(state, month))
      if (r.type === 'expense') spent.set(r.categoryId, (spent.get(r.categoryId) ?? 0) + r.amount);
    const limits = budgetsFor(state, month);
    const items: Item[] = state.categories
      .filter((c) => c.type === 'expense' && (c.active || spent.get(c.id) || limits[c.id] != null))
      .map((c) => {
        const used = spent.get(c.id) ?? 0;
        const limit = limits[c.id] ?? null;
        return { c, used, limit, status: budgetStatus(used, limit), p: budgetPercent(used, limit) };
      });
    return {
      items,
      limits,
      budget: overviewData(state, month).budget,
      monthlyLimit: state.monthlyLimits?.[month] ?? null,
    };
  }, [state, month]);

  async function copyPrevious() {
    const previous = adjacentMonth(month, -1);
    if (
      !window.confirm(
        `Copiar os limites de ${previous ? monthName(previous) : 'o mês anterior'} para ${monthName(month)}? Os limites deste mês serão substituídos.`,
      )
    )
      return;
    try {
      await commands.commit(
        (s) => copyPreviousBudget(s, month),
        'Limites copiados somente para este mês.',
      );
    } catch (error) {
      commands.notify(errorMessage(error));
    }
  }

  const category =
    typeof editing === 'object' && editing
      ? state.categories.find((c) => c.id === editing.id)
      : null;
  return (
    <>
      <MonthlyBudget budget={data.budget} onNavigate={onNavigate} />
      <div className="main-grid budget-grid">
        <Panel
          title="Limite total do mês"
          subtitle="Independente dos limites por categoria."
          action={
            <button type="button" className="text-button" onClick={() => setEditing('monthly')}>
              Ajustar limite mensal
            </button>
          }
        >
          {data.monthlyLimit != null ? (
            <strong className="wealth-value">{money(data.monthlyLimit)}</strong>
          ) : (
            <p className="muted">Nenhum limite total definido.</p>
          )}
        </Panel>
        <CategoryBudget
          items={data.items}
          month={month}
          onEdit={(id) => setEditing({ id })}
          onCopy={() => void copyPrevious()}
        />
      </div>
      {editing === 'monthly' && (
        <FinanceDialog
          title="Limite total do mês"
          onClose={() => setEditing(null)}
          onSave={async (form) => {
            const limit = limitOf(form);
            await commands.commit((s) => saveMonthlyLimit(s, month, limit), SAVED);
          }}
        >
          <LimitField value={data.monthlyLimit}>
            <p className="muted">
              Vazio remove o limite; zero é válido. Limites por categoria não mudam.
            </p>
          </LimitField>
        </FinanceDialog>
      )}
      {category && (
        <FinanceDialog
          title={`Limite de ${category.name}`}
          onClose={() => setEditing(null)}
          onSave={async (form) => {
            const limit = limitOf(form);
            await commands.commit((s) => saveBudget(s, month, category.id, limit), SAVED);
          }}
        >
          <LimitField value={data.limits[category.id] ?? null}>
            <p className="muted">
              O limite vale somente para {monthName(month)}. Deixe vazio para remover o limite.
            </p>
          </LimitField>
        </FinanceDialog>
      )}
    </>
  );
}

function LimitField({ value, children }: { value: number | null; children: React.ReactNode }) {
  return (
    <>
      {children}
      <label className="field-amount">
        Limite (R$)
        <input
          name="amount"
          type="text"
          inputMode="decimal"
          defaultValue={value != null ? decimal(value) : ''}
        />
      </label>
    </>
  );
}

function CategoryBudget({
  items,
  month,
  onEdit,
  onCopy,
}: {
  items: Item[];
  month: string;
  onEdit: (categoryId: string) => void;
  onCopy: () => void;
}) {
  const count = (key: string) => items.filter((i) => i.status.key === key).length;
  const none = count('none');
  const summary = `${items.length - none} com limite · ${count('near')} perto do limite · ${count('over')} acima · ${none} sem limite`;
  const withLimit = items.filter((i) => i.limit != null).sort((a, b) => b.p - a.p);
  const withoutLimit = items.filter((i) => i.limit == null);
  const idle = withLimit.filter((i) => i.used === 0);
  const unspent = withoutLimit.filter((i) => i.used === 0);
  const name = (c: FinanceCategory) => `${c.name}${!c.active ? ' (arquivada)' : ''}`;
  const limitRow = ({ c, used, limit, status, p }: Item) => (
    <div key={c.id} className={`budget-row budget-${status.key}`}>
      <div className="budget-top">
        <span className="budget-name">{name(c)}</span>
        <span className={`status-pill status-${status.key}`}>{status.label}</span>
      </div>
      <div className="track" aria-hidden="true">
        <div style={{ width: `${Math.min(100, p)}%` }} />
      </div>
      <div className="budget-foot">
        <div>
          <span>
            <strong>{money(used)}</strong> de {money(limit!)} · {p}%
          </span>
          <small>
            {used > limit! ? `Excedeu ${money(used - limit!)}` : `Restam ${money(limit! - used)}`}
          </small>
        </div>
        <button
          type="button"
          className="text-button"
          aria-label={`Editar limite de ${c.name}`}
          onClick={() => onEdit(c.id)}
        >
          Editar
        </button>
      </div>
    </div>
  );
  const withoutRow = ({ c, used }: Item) => (
    <div key={c.id} className="budget-row budget-none">
      <span className="budget-name">{name(c)}</span>
      <span className="budget-spent">{money(used)}</span>
      <button
        type="button"
        className="text-button"
        aria-label={`Definir limite de ${c.name}`}
        onClick={() => onEdit(c.id)}
      >
        Definir
      </button>
    </div>
  );
  return (
    <Panel
      title="Orçamento por categoria"
      subtitle={`${summary}. Alterações valem somente para ${monthName(month).toLowerCase()}.`}
      action={
        <button type="button" className="text-button" onClick={onCopy}>
          Copiar mês anterior
        </button>
      }
    >
      <h3 className="budget-group-title">Com limite</h3>
      {withLimit.length ? (
        <>
          {withLimit.filter((i) => i.used > 0).map(limitRow)}
          {idle.length > 0 && (
            <details className="budget-more">
              <summary>{idle.length} categoria(s) com limite sem gasto neste mês</summary>
              {idle.map(limitRow)}
            </details>
          )}
        </>
      ) : (
        <p className="muted">
          Nenhuma categoria com limite neste mês. Defina um limite abaixo para começar.
        </p>
      )}
      {withoutLimit.length > 0 && (
        <>
          <h3 className="budget-group-title">Sem limite</h3>
          {withoutLimit.filter((i) => i.used > 0).map(withoutRow)}
          {unspent.length > 0 && (
            <details className="budget-more">
              <summary>{unspent.length} categoria(s) sem gasto neste mês</summary>
              {unspent.map(withoutRow)}
            </details>
          )}
        </>
      )}
    </Panel>
  );
}
