import type { overviewData } from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { money } from './format';
import { GoTo } from './Panel';

// Painel "Orçamento mensal": o mesmo no Resumo e na tela Orçamento.
export function MonthlyBudget({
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
