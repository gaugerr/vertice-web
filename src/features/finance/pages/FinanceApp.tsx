import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useWorkspaceClient } from '../../../app/repository-context';
import {
  financeRoute,
  financeView,
  // @ts-expect-error Módulo da preview em JavaScript, sem declaração de tipos.
} from '../../../../previews/controle-financeiro/finance-navigation.mjs';
import '../../../../previews/controle-financeiro/styles.css';
import '../../../../previews/controle-financeiro/ui.css';
import '../../../../previews/controle-financeiro/finance.css';
import '../../../../previews/controle-financeiro/workspace.css';
// Trechos de HTML do Financeiro (a preview que os compartilhava foi removida).
import tabs from '../../../../previews/controle-financeiro/partials/finance-tabs.html?raw';
import area from '../../../../previews/controle-financeiro/partials/finance-area.html?raw';
import dialogs from '../../../../previews/controle-financeiro/partials/finance-dialogs.html?raw';
import backup from '../../../../previews/controle-financeiro/partials/finance-backup.html?raw';
import { AreaSwitch } from '../components/FinanceEntry';

const moreViews = [
  ['analysis', 'Análises'],
  ['wealth', 'Patrimônio'],
  ['wallets', 'Contas'],
] as const;
const pathOf = (view: string) =>
  view === 'overview' ? '/financeiro' : `/financeiro/${financeRoute(view)}`;
const markup = { __html: `${tabs}${area}<div class="main-grid">${backup}</div>${dialogs}` };

// Ponte: monta o Financeiro da preview (JS puro, sobre o DOM) na rota, sobre o espaço da conta.
export default function FinanceApp() {
  const root = useRef<HTMLDivElement>(null);
  const client = useWorkspaceClient();
  const navigate = useNavigate();
  const route = useParams()['*'];
  const [params, setParams] = useSearchParams();
  const catalog = params.get('cadastro');
  const view: string | null = route ? financeView(route) : 'overview';
  // A rota manda na tela do Financeiro; as telas escolhidas dentro dele voltam para a rota.
  const viewRef = useRef(view);
  const mounted = useRef(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    viewRef.current = view;
    if (view && mounted.current)
      window.dispatchEvent(new CustomEvent('vertice:finance-navigate', { detail: { view } }));
  }, [view]);
  useEffect(() => {
    const onView = (event: Event) => {
      const next = (event as CustomEvent<{ view: string }>).detail.view;
      // Antes de a montagem terminar, o Financeiro ainda anuncia a tela inicial.
      if (!mounted.current || next === viewRef.current) return;
      viewRef.current = next;
      navigate(pathOf(next));
    };
    window.addEventListener('vertice:finance-view', onView);
    return () => window.removeEventListener('vertice:finance-view', onView);
  }, [navigate]);
  useEffect(() => {
    if (!client || !root.current) return;
    for (const el of root.current.querySelectorAll('#finance-tabs, #finance-area'))
      el.removeAttribute('hidden');
    // Mesma regra da casca da preview: no celular o botão fica na barra inferior.
    const compact = matchMedia('(max-width: 640px)');
    const placeNewEntry = () =>
      root.current
        ?.querySelector(
          compact.matches ? '#finance-tabs .nav-new-slot' : '#finance-area .page-heading',
        )
        ?.append(root.current.querySelector('#new-entry')!);
    placeNewEntry();
    compact.addEventListener('change', placeNewEntry);
    const abort = new AbortController();
    let stop: (() => void) | undefined;
    void Promise.all([
      // @ts-expect-error Módulo da preview em JavaScript, sem declaração de tipos.
      import('../../../../previews/controle-financeiro/app.js'),
      // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
      import('../../../../shared/workspaces/core.mjs'),
    ]).then(async ([{ mountFinance }, { WorkspaceFinanceStore }]) => {
      const off = await mountFinance({
        open: async () => client,
        FinanceStore: WorkspaceFinanceStore,
        signal: abort.signal,
      });
      if (abort.signal.aborted) off?.();
      else {
        stop = off;
        mounted.current = true;
        setReady(true);
        if (viewRef.current && viewRef.current !== 'overview')
          window.dispatchEvent(
            new CustomEvent('vertice:finance-navigate', { detail: { view: viewRef.current } }),
          );
      }
    });
    return () => {
      mounted.current = false;
      setReady(false);
      abort.abort();
      compact.removeEventListener('change', placeNewEntry);
      stop?.();
    };
  }, [client]);
  // `?cadastro=categories|methods` (vindo da gaveta) abre o cadastro quando o Financeiro estiver pronto.
  useEffect(() => {
    if (!catalog || !ready) return;
    root.current?.querySelector<HTMLElement>(`[data-catalog="${CSS.escape(catalog)}"]`)?.click();
    setParams({}, { replace: true });
  }, [catalog, ready, setParams]);
  if (!client) return <p role="alert">Abra sua conta para usar o Financeiro.</p>;
  if (!view) return <Navigate to="/financeiro" replace />;
  return (
    <>
      <AreaSwitch area="finance" />
      <div ref={root} className="finance-root">
        <nav className="finance-more" aria-label="Mais do Financeiro">
          {moreViews.map(([id, label]) => (
            <NavLink key={id} to={pathOf(id)} className="text-button">
              {label}
            </NavLink>
          ))}
          <button type="button" className="text-button" data-catalog="categories">
            Categorias
          </button>
          <button type="button" className="text-button" data-catalog="methods">
            Formas de pagamento
          </button>
        </nav>
        <div dangerouslySetInnerHTML={markup} />
      </div>
    </>
  );
}
