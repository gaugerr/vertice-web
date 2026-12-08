import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Sheet } from 'lucide-react';
import { useAccountScope, useWorkspace } from '../../../app/repository-context';
import { hasVisitedFinance } from '../visit';

// Com espaços, a tela inicial troca de área por um switch; o guia de planilhas fica no menu.
function AreaSwitch() {
  const navigate = useNavigate();
  return (
    <div className="filter-bar" role="group" aria-label="Área do aplicativo">
      <button type="button" aria-pressed="true">
        Compras
      </button>
      <button type="button" aria-pressed="false" onClick={() => navigate('/financeiro')}>
        Financeiro
      </button>
    </div>
  );
}

export function FinanceEntry() {
  const scope = useAccountScope();
  const workspace = useWorkspace();
  if (workspace) return <AreaSwitch />;
  const compact = hasVisitedFinance(scope);
  return (
    <section
      className={`finance-entry ${compact ? 'is-compact' : ''}`}
      aria-labelledby="finance-entry-title"
    >
      <span className="finance-icon">
        <Sheet size={26} aria-hidden="true" />
      </span>
      <div className="finance-entry-copy">
        <h2 id="finance-entry-title">Vértice Financeiro</h2>
        <p>
          {compact ? 'Suas planilhas sempre à mão.' : 'Suas planilhas e instruções em um só lugar.'}
        </p>
        {!compact && (
          <p className="finance-formats-label">
            Google Planilhas <span aria-hidden="true">·</span> Excel
          </p>
        )}
      </div>
      <Link to="/financeiro" className={`button button-${compact ? 'secondary' : 'primary'}`}>
        Acessar planilhas <ArrowRight size={17} aria-hidden="true" />
      </Link>
    </section>
  );
}
