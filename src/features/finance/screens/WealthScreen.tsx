import { useMemo } from 'react';
import {
  investedTotal,
  summaryTotals,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import type { FinanceSnapshot } from '../bridge';
import { money } from './format';
import { GoTo, Panel } from './Panel';

export function WealthScreen({
  snapshot,
  todayIso,
  onNavigate,
}: {
  snapshot: FinanceSnapshot;
  todayIso: string;
  onNavigate: (view: string) => void;
}) {
  const { state, month } = snapshot;
  const { invested, accumulated } = useMemo(
    () => ({
      invested: summaryTotals(state, month).invested,
      accumulated: investedTotal(state, todayIso),
    }),
    [state, month, todayIso],
  );
  return (
    <>
      <Panel
        title="Investimentos registrados"
        subtitle="Valor pago no mês em Reserva e Investimentos. Não representa patrimônio acumulado."
      >
        <strong className="wealth-value purple">{money(invested)}</strong>
      </Panel>
      <Panel
        title="Aportes acumulados (sem resgates)"
        subtitle="Soma dos pagamentos em Reserva e Investimentos até este mês. Resgates ainda não são descontados."
      >
        <strong className="wealth-value purple">{money(accumulated)}</strong>
      </Panel>
      <Panel
        title="Metas e valores guardados"
        subtitle="Acompanhe quanto já foi guardado em cada meta."
        action={<GoTo label="Ver metas" onClick={() => onNavigate('goals')} />}
      />
    </>
  );
}
