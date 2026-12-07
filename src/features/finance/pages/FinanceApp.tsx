import { useEffect, useRef } from 'react';
import { useWorkspaceClient } from '../../../app/repository-context';
import '../../../../previews/controle-financeiro/styles.css';
import '../../../../previews/controle-financeiro/ui.css';
import '../../../../previews/controle-financeiro/finance.css';
import '../../../../previews/controle-financeiro/workspace.css';
// Trechos de HTML compartilhados com a preview (placeholders de previews/controle-financeiro/index.html).
import tabs from '../../../../previews/controle-financeiro/partials/finance-tabs.html?raw';
import area from '../../../../previews/controle-financeiro/partials/finance-area.html?raw';
import dialogs from '../../../../previews/controle-financeiro/partials/finance-dialogs.html?raw';
import backup from '../../../../previews/controle-financeiro/partials/finance-backup.html?raw';

const markup = { __html: `${tabs}${area}<div class="main-grid">${backup}</div>${dialogs}` };

// Ponte: monta o Financeiro da preview (JS puro, sobre o DOM) na rota, sobre o espaço da conta.
export default function FinanceApp() {
  const root = useRef<HTMLDivElement>(null);
  const client = useWorkspaceClient();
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
      else stop = off;
    });
    return () => {
      abort.abort();
      compact.removeEventListener('change', placeNewEntry);
      stop?.();
    };
  }, [client]);
  if (!client) return <p role="alert">Abra sua conta para usar o Financeiro.</p>;
  return <div ref={root} className="finance-root" dangerouslySetInnerHTML={markup} />;
}
