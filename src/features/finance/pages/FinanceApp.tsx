import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useWorkspaceClient } from '../../../app/repository-context';
import {
  financeRoute,
  financeView,
} from '../../../../previews/controle-financeiro/finance-navigation.mjs';
import '../../../../previews/controle-financeiro/styles.css';
import '../../../../previews/controle-financeiro/ui.css';
import '../../../../previews/controle-financeiro/finance.css';
import '../../../../previews/controle-financeiro/workspace.css';
// Trechos de HTML do Financeiro (a preview que os compartilhava foi removida).
import tabs from '../../../../previews/controle-financeiro/partials/finance-tabs.html?raw';
import area from '../../../../previews/controle-financeiro/partials/finance-area.html?raw';
import dialogs from '../../../../previews/controle-financeiro/partials/finance-dialogs.html?raw';
import { today } from '../../../shared/lib/date';
import { AreaSwitch } from '../components/FinanceEntry';
import { createFinanceBridge } from '../bridge';
import type { FinanceClient, FinanceController } from '../controller';
import { AnalysisScreen } from '../screens/AnalysisScreen';
import { BudgetScreen } from '../screens/BudgetScreen';
import { CatalogDialog } from '../screens/CatalogDialog';
import { EntryDialog } from '../screens/EntryDialog';
import { FinanceBackup } from '../screens/FinanceBackup';
import { FixedAccountsScreen } from '../screens/FixedAccountsScreen';
import { FixedDialogs } from '../screens/FixedDialogs';
import { GoalsScreen } from '../screens/GoalsScreen';
import { OverviewScreen } from '../screens/OverviewScreen';
import { TransactionsScreen } from '../screens/TransactionsScreen';
import { WalletsScreen } from '../screens/WalletsScreen';
import { WealthScreen } from '../screens/WealthScreen';

const moreViews = [
  ['analysis', 'Análises'],
  ['wealth', 'Patrimônio'],
  ['wallets', 'Contas'],
] as const;
const pathOf = (view: string) =>
  view === 'overview' ? '/financeiro' : `/financeiro/${financeRoute(view)}`;
const top = { __html: `${tabs}${area}` };
const bottom = { __html: dialogs };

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
  // O app antigo é dono do store: o React só lê o snapshot publicado e pede ações.
  const [bridge] = useState(createFinanceBridge);
  const snapshot = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const goTo = (next: string) => {
    navigate(pathOf(next));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const [screen, setScreen] = useState<Element | null>(null);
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
    setScreen(root.current.querySelector('#finance-react-screen'));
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
    let controller: FinanceController | undefined;
    void Promise.all([
      // @ts-expect-error Módulo da preview em JavaScript, sem declaração de tipos.
      import('../../../../previews/controle-financeiro/app.js'),
      // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
      import('../../../../shared/workspaces/core.mjs'),
      import('../controller'),
    ]).then(async ([{ mountFinance }, { WorkspaceFinanceStore }, controllerModule]) => {
      // Um controlador (e um store) por montagem: o cleanup o descarta, inclusive no StrictMode.
      if (abort.signal.aborted) return;
      controller = new controllerModule.FinanceController({
        client: client as unknown as FinanceClient,
        FinanceStore: WorkspaceFinanceStore,
        // Qualquer diálogo das telas só existe dentro de `.finance-root` enquanto está aberto.
        hasOpenDialog: () => Boolean(document.querySelector('.finance-root dialog[open]')),
      });
      const off = await mountFinance({ controller, signal: abort.signal, bridge });
      if (abort.signal.aborted) off?.();
      else {
        stop = off;
        mounted.current = true;
        if (viewRef.current && viewRef.current !== 'overview')
          window.dispatchEvent(
            new CustomEvent('vertice:finance-navigate', { detail: { view: viewRef.current } }),
          );
      }
    });
    return () => {
      mounted.current = false;
      setScreen(null);
      abort.abort();
      compact.removeEventListener('change', placeNewEntry);
      stop?.();
      controller?.dispose();
    };
  }, [client, bridge]);
  // `?cadastro=categories|methods` (vindo da gaveta) abre o cadastro quando o Financeiro estiver pronto.
  useEffect(() => {
    if (!snapshot || (catalog !== 'categories' && catalog !== 'methods')) return;
    bridge.commands.openCatalog(catalog);
    setParams({}, { replace: true });
  }, [catalog, snapshot, bridge, setParams]);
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
          <button
            type="button"
            className="text-button"
            disabled={!snapshot}
            onClick={() => bridge.commands.openCatalog('categories')}
          >
            Categorias
          </button>
          <button
            type="button"
            className="text-button"
            disabled={!snapshot}
            onClick={() => bridge.commands.openCatalog('methods')}
          >
            Formas de pagamento
          </button>
        </nav>
        <div dangerouslySetInnerHTML={top} />
        <div className="main-grid">
          <FinanceBackup snapshot={snapshot} commands={bridge.commands} todayIso={today()} />
        </div>
        <div dangerouslySetInnerHTML={bottom} />
        {/* Diálogos das contas fixas: sempre montados, para qualquer tela os abrir pela ponte. */}
        {snapshot && <FixedDialogs snapshot={snapshot} bridge={bridge} />}
        {snapshot && <EntryDialog snapshot={snapshot} bridge={bridge} />}
        {snapshot && <CatalogDialog state={snapshot.state} bridge={bridge} />}
        {screen &&
          snapshot &&
          createPortal(
            view === 'overview' ? (
              <OverviewScreen
                snapshot={snapshot}
                todayIso={today()}
                commands={bridge.commands}
                onNavigate={goTo}
              />
            ) : view === 'budget' ? (
              <BudgetScreen snapshot={snapshot} commands={bridge.commands} onNavigate={goTo} />
            ) : view === 'fixed' ? (
              <FixedAccountsScreen
                snapshot={snapshot}
                todayIso={today()}
                commands={bridge.commands}
              />
            ) : view === 'goals' ? (
              <GoalsScreen
                snapshot={snapshot}
                commands={bridge.commands}
                subscribeNew={bridge.onNew}
              />
            ) : view === 'wallets' ? (
              <WalletsScreen snapshot={snapshot} todayIso={today()} commands={bridge.commands} />
            ) : view === 'transactions' ? (
              <TransactionsScreen snapshot={snapshot} todayIso={today()} bridge={bridge} />
            ) : view === 'analysis' ? (
              <AnalysisScreen snapshot={snapshot} todayIso={today()} commands={bridge.commands} />
            ) : view === 'wealth' ? (
              <WealthScreen snapshot={snapshot} todayIso={today()} onNavigate={goTo} />
            ) : null,
            screen,
          )}
      </div>
    </>
  );
}
