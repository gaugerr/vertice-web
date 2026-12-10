import type { FinanceState } from '../../../previews/controle-financeiro/finance-domain.mjs';

// Ligação entre o Financeiro antigo (dono do store) e as telas em React: o React só lê um
// snapshot imutável e pede ações; nunca recebe o store nem as variáveis do app antigo.
export interface FinanceSnapshot {
  readonly state: Readonly<FinanceState>;
  readonly month: string;
}
export type CatalogKind = 'categories' | 'methods';
// Pedidos de diálogos de contas fixas, atendidos pelo React (qualquer tela os pode pedir).
export type FixedRequest =
  | { kind: 'edit'; id?: string }
  | { kind: 'pay'; id: string }
  | { kind: 'details'; id: string };
// Comandos que o app antigo atende (`attach`).
export interface LegacyCommands {
  // Um cadastro foi salvo: os selects do formulário antigo escolhem o item (como sempre fizeram).
  selectCatalog(kind: CatalogKind, id: string): void;
  showCategory(categoryId: string): void;
  openEntry(entryId: string): void;
  newEntry(): void;
  showPending(): void;
  reviewMonth(month: string): void;
  notify(message: string): void;
  // Grava pelo único WorkspaceFinanceStore (o do app antigo): valida, versiona e sincroniza.
  commit(change: (state: FinanceState) => void, message: string): Promise<void>;
}
// Comandos das telas: os do app antigo, mais os de contas fixas, que são do React.
export interface FinanceCommands extends LegacyCommands {
  openCatalog(kind: CatalogKind): void;
  // Avisa o formulário antigo e os formulários do React de que um cadastro foi salvo.
  catalogSaved(kind: CatalogKind, id: string): void;
  openFixed(accountId: string): void;
  newFixed(): void;
  payFixed(accountId: string): void;
}
export interface FinanceBridge {
  subscribe(listener: () => void): () => void;
  getSnapshot(): FinanceSnapshot | null;
  publish(next: { state: FinanceState; month: string } | null): void;
  attach(next: LegacyCommands | null): void;
  commands: FinanceCommands;
  // O botão "Novo ..." da barra é do app antigo; a tela em React que o trata se inscreve aqui.
  requestNew(): void;
  onNew(listener: () => void): () => void;
  requestFixed(request: FixedRequest): void;
  onFixed(listener: (request: FixedRequest) => void): () => void;
  requestCatalog(kind: CatalogKind): void;
  onCatalog(listener: (kind: CatalogKind) => void): () => void;
  onCatalogSaved(listener: (kind: CatalogKind, id: string) => void): () => void;
}

export function createFinanceBridge(): FinanceBridge {
  let snapshot: FinanceSnapshot | null = null;
  let attached: LegacyCommands | null = null;
  const catalogListeners = new Set<(kind: CatalogKind) => void>();
  const savedListeners = new Set<(kind: CatalogKind, id: string) => void>();
  const requestCatalog = (kind: CatalogKind) => {
    for (const listener of catalogListeners) listener(kind);
  };
  const fixedListeners = new Set<(request: FixedRequest) => void>();
  const requestFixed = (request: FixedRequest) => {
    for (const listener of fixedListeners) listener(request);
  };
  const listeners = new Set<() => void>();
  const newListeners = new Set<() => void>();
  return {
    requestCatalog,
    onCatalog(listener) {
      catalogListeners.add(listener);
      return () => void catalogListeners.delete(listener);
    },
    onCatalogSaved(listener) {
      savedListeners.add(listener);
      return () => void savedListeners.delete(listener);
    },
    requestFixed,
    onFixed(listener) {
      fixedListeners.add(listener);
      return () => void fixedListeners.delete(listener);
    },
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
      selectCatalog: (kind, id) => attached?.selectCatalog(kind, id),
      showCategory: (id) => attached?.showCategory(id),
      openEntry: (id) => attached?.openEntry(id),
      openCatalog: requestCatalog,
      catalogSaved: (kind, id) => {
        attached?.selectCatalog(kind, id);
        for (const listener of savedListeners) listener(kind, id);
      },
      openFixed: (id) => requestFixed({ kind: 'details', id }),
      newEntry: () => attached?.newEntry(),
      newFixed: () => requestFixed({ kind: 'edit' }),
      payFixed: (id) => requestFixed({ kind: 'pay', id }),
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
