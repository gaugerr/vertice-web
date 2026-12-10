import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Navigate, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useWorkspaceClient } from '../../../app/repository-context';
import {
  financeRoute,
  financeView,
  planningViews,
} from '../../../../previews/controle-financeiro/finance-navigation.mjs';
import { validMonth } from '../../../../previews/controle-financeiro/finance-domain.mjs';
import '../../../../previews/controle-financeiro/styles.css';
import '../../../../previews/controle-financeiro/ui.css';
import '../../../../previews/controle-financeiro/finance.css';
import '../../../../previews/controle-financeiro/workspace.css';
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
import { FinanceShell } from './FinanceShell';

const moreViews = [
  ['analysis', 'Análises'],
  ['wealth', 'Patrimônio'],
  ['wallets', 'Contas'],
] as const;
const pathOf = (view: string) =>
  view === 'overview' ? '/financeiro' : `/financeiro/${financeRoute(view)}`;
const compactQuery = '(max-width: 640px)';
const subscribeCompact = (listener: () => void) => {
  const media = matchMedia(compactQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
};
const isCompact = () => matchMedia(compactQuery).matches;
const nextMonth = (month: string, delta: number) => {
  const d = new Date(`${month}-15T12:00:00`);
  d.setMonth(d.getMonth() + delta);
  const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return validMonth(next) ? next : month;
};
function downloadJson(name: string, raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Cada espaço (cliente) começa do zero, como numa montagem nova: mês atual, aba "Orçamentos" e um novo
// controlador. A chave remonta o Financeiro quando o cliente muda sem desmontar a rota.
const clientIds = new WeakMap<object, number>();
let lastClientId = 0;
const clientKey = (client: object | null) => {
  if (!client) return 0;
  if (!clientIds.has(client)) clientIds.set(client, ++lastClientId);
  return clientIds.get(client);
};
export default function FinanceApp() {
  return <FinanceSpace key={clientKey(useWorkspaceClient())} />;
}

// Financeiro na rota: o `FinanceController` é dono do único store do espaço; a ponte entrega às telas
// um snapshot somente leitura e os comandos de gravação.
function FinanceSpace() {
  const client = useWorkspaceClient();
  const navigate = useNavigate();
  const route = useParams()['*'];
  const [params, setParams] = useSearchParams();
  const catalog = params.get('cadastro');
  const view: string | null = route ? financeView(route) : 'overview';
  const [bridge] = useState(createFinanceBridge);
  const snapshot = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const compact = useSyncExternalStore(subscribeCompact, isCompact);
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [controller, setController] = useState<FinanceController | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState({ text: '', visible: false });
  const subscribeState = useCallback(
    (listener: () => void) => controller?.subscribe(listener) ?? (() => {}),
    [controller],
  );
  const state = useSyncExternalStore(subscribeState, () => controller?.state);
  const goTo = (next: string) => {
    navigate(pathOf(next));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // Os comandos registrados na ponte vivem mais que um render: leem sempre o `goTo` atual.
  const goRef = useRef(goTo);
  useEffect(() => {
    goRef.current = goTo;
  });
  // "Planejamento" volta à última aba de planejamento visitada.
  const planningRef = useRef('budget');
  useEffect(() => {
    if (view && planningViews.includes(view)) planningRef.current = view;
  }, [view]);

  useEffect(() => {
    if (!client) return;
    const abort = new AbortController();
    let created: FinanceController | undefined;
    void Promise.all([
      import('../controller'),
      // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
      import('../../../../shared/workspaces/core.mjs'),
    ]).then(async ([{ FinanceController }, { WorkspaceFinanceStore }]) => {
      // Um controlador (e um store) por montagem: o cleanup o descarta, inclusive no StrictMode.
      if (abort.signal.aborted) return;
      created = new FinanceController({
        client: client as unknown as FinanceClient,
        FinanceStore: WorkspaceFinanceStore,
        // Qualquer diálogo das telas só existe dentro de `.finance-root` enquanto está aberto.
        hasOpenDialog: () => Boolean(document.querySelector('.finance-root dialog[open]')),
      });
      await created.load();
      if (abort.signal.aborted) return;
      setLoadError(created.loadError);
      setController(created);
    });
    return () => {
      abort.abort();
      created?.dispose();
      setController(null);
      setLoadError(null);
    };
  }, [client]);

  useEffect(() => {
    if (!controller) return;
    const stopToast = controller.subscribeToast((message) =>
      setToast((t) =>
        message === null ? { ...t, visible: false } : { text: message, visible: true },
      ),
    );
    // Atalhos de outras telas: abrem Lançamentos já filtrados.
    const openTransactions = (filters: { category?: string; status?: string }) => {
      bridge.setFilters({ ...filters, type: 'expense' });
      goRef.current('transactions');
    };
    bridge.attach({
      showCategory: (id) => openTransactions({ category: id }),
      showPending: () => openTransactions({ status: 'pending' }),
      reviewMonth: (next) => {
        setMonth(next);
        openTransactions({ status: 'pending' });
      },
      notify: (message) => controller.toast(message),
      restore: (imported) => controller.restore(imported),
      previousBackup: () => controller.previousBackup(),
      commit: (change, message) => controller.transact(change, message),
    });
    return () => {
      stopToast();
      bridge.attach(null);
    };
  }, [controller, bridge]);

  useEffect(() => {
    bridge.publish(controller && state && !loadError ? { state, month } : null);
  }, [bridge, controller, state, month, loadError]);
  useEffect(() => () => bridge.publish(null), [bridge]);

  // Menus de linha (`details`): fecham ao clicar fora e com Esc, devolvendo o foco ao botão.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      document.querySelectorAll<HTMLDetailsElement>('.row-menu[open]').forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const menu = document.querySelector<HTMLDetailsElement>('.row-menu[open]');
      if (!menu) return;
      menu.open = false;
      menu.querySelector('summary')?.focus();
      event.preventDefault();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // `?cadastro=categories|methods` (vindo da gaveta) abre o cadastro quando o Financeiro estiver pronto.
  useEffect(() => {
    if (!snapshot || (catalog !== 'categories' && catalog !== 'methods')) return;
    bridge.commands.openCatalog(catalog);
    setParams({}, { replace: true });
  }, [catalog, snapshot, bridge, setParams]);

  const downloadPreserved = async () => {
    try {
      if (!controller) throw Error('Entre no espaço para recuperar seus registros.');
      downloadJson(
        'vertice-recuperacao-do-espaco.json',
        JSON.stringify(await controller.recovery(), null, 2),
      );
    } catch (error) {
      controller?.toast(error instanceof Error ? error.message : String(error));
    }
  };

  if (!client) return <p role="alert">Abra sua conta para usar o Financeiro.</p>;
  if (!view) return <Navigate to="/financeiro" replace />;
  const screen =
    snapshot &&
    (view === 'overview' ? (
      <OverviewScreen
        snapshot={snapshot}
        todayIso={today()}
        commands={bridge.commands}
        onNavigate={goTo}
      />
    ) : view === 'budget' ? (
      <BudgetScreen snapshot={snapshot} commands={bridge.commands} onNavigate={goTo} />
    ) : view === 'fixed' ? (
      <FixedAccountsScreen snapshot={snapshot} todayIso={today()} commands={bridge.commands} />
    ) : view === 'goals' ? (
      <GoalsScreen snapshot={snapshot} commands={bridge.commands} subscribeNew={bridge.onNew} />
    ) : view === 'wallets' ? (
      <WalletsScreen snapshot={snapshot} todayIso={today()} commands={bridge.commands} />
    ) : view === 'transactions' ? (
      <TransactionsScreen snapshot={snapshot} todayIso={today()} bridge={bridge} />
    ) : view === 'analysis' ? (
      <AnalysisScreen snapshot={snapshot} todayIso={today()} commands={bridge.commands} />
    ) : view === 'wealth' ? (
      <WealthScreen snapshot={snapshot} todayIso={today()} onNavigate={goTo} />
    ) : null);
  return (
    <>
      <AreaSwitch area="finance" />
      <div className="finance-root">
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
        <div>
          <FinanceShell
            view={view}
            month={month}
            // Só sai do esqueleto quando há dados publicados (ou um erro a mostrar).
            loading={loadError === null || (loadError === '' && !snapshot)}
            loadError={loadError ?? ''}
            compact={compact}
            onView={(next) => goTo(next === 'planning' ? planningRef.current : next)}
            onMonth={(delta) => setMonth((m) => nextMonth(m, delta))}
            onNew={() =>
              view === 'fixed'
                ? bridge.requestFixed({ kind: 'edit' })
                : view === 'goals'
                  ? bridge.requestNew()
                  : bridge.requestEntry({ kind: 'new' })
            }
            onDownloadPreserved={() => void downloadPreserved()}
          >
            {screen}
          </FinanceShell>
        </div>
        <div className="main-grid">
          <FinanceBackup snapshot={snapshot} commands={bridge.commands} todayIso={today()} />
        </div>
        <div>
          <div className={`toast${toast.visible ? ' visible' : ''}`} id="toast" role="status">
            {toast.text}
          </div>
        </div>
        {/* Diálogos: sempre montados, para qualquer tela os abrir pela ponte. */}
        {snapshot && <FixedDialogs snapshot={snapshot} bridge={bridge} />}
        {snapshot && <EntryDialog snapshot={snapshot} bridge={bridge} />}
        {snapshot && <CatalogDialog state={snapshot.state} bridge={bridge} />}
      </div>
    </>
  );
}
