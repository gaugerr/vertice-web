import type { FinanceState } from '../../../previews/controle-financeiro/finance-domain.mjs';

// Ligação entre o Financeiro antigo (dono do store) e as telas em React: o React só lê um
// snapshot imutável e pede ações; nunca recebe o store nem as variáveis do app antigo.
export interface FinanceSnapshot {
  readonly state: Readonly<FinanceState>;
  readonly month: string;
}
export interface FinanceCommands {
  showCategory(categoryId: string): void;
  openEntry(entryId: string): void;
  openFixed(accountId: string): void;
  newEntry(): void;
  newFixed(): void;
  payFixed(accountId: string): void;
  showPending(): void;
  reviewMonth(month: string): void;
  notify(message: string): void;
  // Grava pelo único WorkspaceFinanceStore (o do app antigo): valida, versiona e sincroniza.
  commit(change: (state: FinanceState) => void, message: string): Promise<void>;
}
export interface FinanceBridge {
  subscribe(listener: () => void): () => void;
  getSnapshot(): FinanceSnapshot | null;
  publish(next: { state: FinanceState; month: string } | null): void;
  attach(next: FinanceCommands | null): void;
  commands: FinanceCommands;
  // O botão "Novo ..." da barra é do app antigo; a tela em React que o trata se inscreve aqui.
  requestNew(): void;
  onNew(listener: () => void): () => void;
}

export function createFinanceBridge(): FinanceBridge {
  let snapshot: FinanceSnapshot | null = null;
  let attached: FinanceCommands | null = null;
  const listeners = new Set<() => void>();
  const newListeners = new Set<() => void>();
  return {
    requestNew() {
      for (const listener of newListeners) listener();
    },
    onNew(listener) {
      newListeners.add(listener);
      return () => void newListeners.delete(listener);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    // Cada render do app antigo publica; só notifica (e troca o snapshot) quando algo mudou.
    publish(next) {
      if (next?.state === snapshot?.state && next?.month === snapshot?.month) return;
      snapshot = next && Object.freeze({ state: next.state, month: next.month });
      for (const listener of listeners) listener();
    },
    attach(next) {
      attached = next;
    },
    commands: {
      showCategory: (id) => attached?.showCategory(id),
      openEntry: (id) => attached?.openEntry(id),
      openFixed: (id) => attached?.openFixed(id),
      newEntry: () => attached?.newEntry(),
      newFixed: () => attached?.newFixed(),
      payFixed: (id) => attached?.payFixed(id),
      showPending: () => attached?.showPending(),
      reviewMonth: (month) => attached?.reviewMonth(month),
      notify: (message) => attached?.notify(message),
      commit: async (change, message) => {
        if (!attached) throw new Error('O Financeiro não está disponível agora.');
        await attached.commit(change, message);
      },
    },
  };
}
