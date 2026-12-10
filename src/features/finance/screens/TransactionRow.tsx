import { useRef, type ReactNode } from 'react';
import type {
  FinanceRow,
  FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { isCreditMethod } from '../../../../previews/controle-financeiro/entry-form.mjs';
import { paymentStatus } from '../../../../previews/controle-financeiro/presentation.mjs';
import { dateName, money } from './format';
import { Icon, type IconName } from './Panel';

// Categorias guardam um caractere antigo; a tela mostra o ícone equivalente, sem alterar os dados.
const categoryIcons: Record<string, IconName> = {
  '↙': 'wallet',
  '⌂': 'home',
  '◈': 'category',
  '♧': 'shopping',
  '♡': 'people',
  '↗': 'card',
  '◎': 'target',
};

// Linha de lançamento (como no app antigo). `actions` traz os itens do menu "Mais ações"; o menu fecha ao
// escolher um item.
export function TransactionRow({
  row: e,
  state,
  actions,
  grouped = false,
}: {
  row: FinanceRow;
  state: FinanceState;
  actions?: ReactNode;
  // Dentro de um grupo por dia, a data já está no cabeçalho.
  grouped?: boolean;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const category = state.categories.find((c) => c.id === e.categoryId);
  const status = paymentStatus({
    type: e.type,
    paid: Boolean(e.paid),
    partial: Boolean(!e.paid && e.paidAmount),
    credit: isCreditMethod(state.methods.find((m) => m.id === e.paymentMethodId)),
  });
  const stateIcon: IconName =
    ({ paid: 'check', received: 'check', credit: 'card' } as const)[
      status.key as 'paid' | 'received' | 'credit'
    ] ?? 'clock';
  const attention = !['paid', 'received', 'credit'].includes(status.key);
  const when = e.paymentDate
    ? `${e.paid ? 'Pago' : 'Último pagamento'} em ${dateName(e.paymentDate)}`
    : dateName(e.date);
  return (
    <article className="transaction">
      <span className={`txn-icon ${e.type === 'income' ? 'income' : ''}`} aria-hidden="true">
        <Icon name={categoryIcons[category?.icon ?? ''] ?? 'category'} />
      </span>
      <div className="txn-info">
        <strong>
          {e.name}
          {e.seriesId ? ` · ${e.seriesIndex}/${e.seriesCount}` : ''}
        </strong>
        <small>
          {category?.name}
          {category && !category.active ? ' · arquivada' : ''}
          {e.source === 'fixed' ? ' · Conta fixa' : ''}
          {grouped ? '' : ` · ${when}`}
        </small>
        {e.observation ? <p className="record-note">{e.observation}</p> : null}
      </div>
      <div className="txn-side">
        <div className={`txn-amount ${e.type === 'income' ? 'green' : ''}`}>
          {e.type === 'income' ? '+' : '−'} {money(e.amount)}
        </div>
        {attention && (
          <span
            className={`txn-state txn-state-${status.key}`}
            role="img"
            aria-label={status.label}
            title={status.label}
          >
            <Icon name={stateIcon} />
          </span>
        )}
        {!e.paid && e.paidAmount ? (
          <span className="partial-detail">
            pago {money(e.paidAmount)} · resta {money(e.remainingAmount ?? 0)}
          </span>
        ) : null}
      </div>
      {actions && (
        <div className="txn-actions">
          <details className="row-menu" ref={menu}>
            <summary aria-label={`Mais ações de ${e.name}`}>
              <Icon name="more" />
            </summary>
            <div
              className="row-menu-items"
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button') && menu.current)
                  menu.current.open = false;
              }}
            >
              {actions}
            </div>
          </details>
        </div>
      )}
    </article>
  );
}
