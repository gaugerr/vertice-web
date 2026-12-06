// Inicialização da preview: abre o espaço, ativa a interface do espaço e monta o Financeiro.
import { openPreviewWorkspace, WorkspaceFinanceStore } from './workspaces.js';
import './workspace-ui.mjs';
import { mountFinance } from './app.js';
await mountFinance({ open: openPreviewWorkspace, FinanceStore: WorkspaceFinanceStore });
