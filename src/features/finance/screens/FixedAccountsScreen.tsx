import { useMemo } from 'react';
import { fixedRows } from '../../../../previews/controle-financeiro/finance-domain.mjs';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { money, monthName } from './format';
import { Icon, Panel } from './Panel';
import { TransactionRow } from './TransactionRow';

type Commands = Pick<FinanceCommands, 'newFixed' | 'payFixed' | 'openFixed'>;
const sum = (values: (number | null | undefined)[]) =>
  values.reduce<number>((n, v) => n + (v ?? 0), 0);
const monthLabel = (month: string) => month.split('-').reverse().join('/');

export function FixedAccountsScreen({
  snapshot,
  todayIso,
  commands,
}: {
  snapshot: FinanceSnapshot;
  todayIso: string;
  commands: Commands;
}) {
  const { state, month } = snapshot;
  const list = useMemo(() => fixedRows(state, month), [state, month]);
  const pending = list.filter((r) => !r.paid);
  const sections = [
    ['Pendentes', pending.filter((r) => r.date >= todayIso)],
    ['Atrasadas', pending.filter((r) => r.date < todayIso)],
    ['Pagas', list.filter((r) => r.paid)],
  ] as const;
  const accounts = state.fixedAccounts ?? [];
  return (
    <>
      <div className="fixed-summary">
        <article>
          <small>Total previsto</small>
          <strong>{money(sum(list.map((r) => r.amount)))}</strong>
        </article>
        <article>
          <small>Pago</small>
          <strong className="green">{money(sum(list.map((r) => r.paidAmount)))}</strong>
        </article>
        <article>
          <small>A pagar</small>
          <strong className="pink">{money(sum(list.map((r) => r.remainingAmount)))}</strong>
        </article>
      </div>
      <div className="main-grid">
        <div>
          {sections.map(([title, rows]) => (
            <Panel
              key={title}
              title={title}
              subtitle={`${rows.length} competência(s) em ${monthName(month).toLowerCase()}`}
            >
              {rows.length ? (
                rows.map((r) => (
                  <TransactionRow
                    key={r.id}
                    row={r}
                    state={state}
                    actions={
                      <>
                        {!r.paid && r.accountId && (
                          <button type="button" onClick={() => commands.payFixed(r.accountId!)}>
                            <Icon name="check" />
                            Pagar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => r.accountId && commands.openFixed(r.accountId)}
                        >
                          <Icon name="search" />
                          Detalhes
                        </button>
                      </>
                    }
                  />
                ))
              ) : (
                <div className="empty">Nenhuma conta nesta situação.</div>
              )}
            </Panel>
          ))}
        </div>
        <Panel
          title="Minhas contas cadastradas"
          subtitle="Gerencie vigências sem apagar o histórico."
          action={
            <button type="button" className="text-button" onClick={commands.newFixed}>
              <Icon name="plus" /> Nova conta
            </button>
          }
        >
          {accounts.length ? (
            accounts.map((a) => (
              <article className="registered-account" key={a.id}>
                <strong>{a.name}</strong>
                <small>
                  Desde {monthLabel(a.startMonth)}{' '}
                  {a.endMonth ? `· término ${monthLabel(a.endMonth)}` : '· mensal'}
                </small>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => commands.openFixed(a.id)}
                >
                  Detalhes e histórico <Icon name="right" />
                </button>
              </article>
            ))
          ) : (
            <div className="empty">
              Nenhuma conta fixa cadastrada.
              <br />
              Comece por aluguel, internet ou uma assinatura.
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
