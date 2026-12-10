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
// Pedidos do formulário de lançamento, atendidos pelo React (qualquer tela os pode pedir).
export type EntryRequest = { kind: 'new' } | { kind: 'edit' | 'copy'; id: string };
// Filtros da lista de Lançamentos. Vivem na ponte (e não na tela) para que os atalhos de outras telas
// os definam antes de a lista abrir e para que sobrevivam à troca de tela, como no app antigo.
export interface TransactionFilters {
  query: string;
  category: string;
  method: string;
  status: string;
  source: string;
  type: string;
}
export const noFilters: TransactionFilters = {
  query: '',
  category: 'all',
  method: 'all',
  status: 'all',
  source: 'all',
  type: 'all',
};
// Comandos que o app antigo atende (`attach`).
export interface LegacyCommands {
  showCategory(categoryId: string): void;
  showPending(): void;
  reviewMonth(month: string): void;
  notify(message: string): void;
  // Restaura um backup já validado pelo único store (guarda a cópia anterior e confere a revisão).
  restore(imported: FinanceState): Promise<void>;
  // Estado guardado antes da última restauração, ou null.
  previousBackup(): Promise<FinanceState | null>;
  // Grava pelo único WorkspaceFinanceStore (o do app antigo): valida, versiona e sincroniza.
  commit(change: (state: FinanceState) => void, message: string): Promise<void>;
}
// Comandos das telas: os do app antigo, mais os de contas fixas, que são do React.
export interface FinanceCommands extends LegacyCommands {
  openEntry(entryId: string): void;
  copyEntry(entryId: string): void;
  newEntry(): void;
  openCatalog(kind: CatalogKind): void;
  // Avisa os formulários do React de que um cadastro foi salvo.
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
  getFilters(): TransactionFilters;
  // Substitui os filtros (o que não for informado volta ao padrão "todos").
  setFilters(next: Partial<TransactionFilters>): void;
  subscribeFilters(listener: () => void): () => void;
  // O botão "Novo ..." da barra é do app antigo; a tela em React que o trata se inscreve aqui.
  requestNew(): void;
  onNew(listener: () => void): () => void;
  requestEntry(request: EntryRequest): void;
  onEntry(listener: (request: EntryRequest) => void): () => void;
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
  const entryListeners = new Set<(request: EntryRequest) => void>();
  const requestEntry = (request: EntryRequest) => {
    for (const listener of entryListeners) listener(request);
  };
  let filters = noFilters;
  const filterListeners = new Set<() => void>();
  const fixedListeners = new Set<(request: FixedRequest) => void>();
  const requestFixed = (request: FixedRequest) => {
    for (const listener of fixedListeners) listener(request);
  };
  const listeners = new Set<() => void>();
  const newListeners = new Set<() => void>();
  return {
    requestEntry,
    onEntry(listener) {
      entryListeners.add(listener);
      return () => void entryListeners.delete(listener);
    },
    getFilters: () => filters,
    setFilters(next) {
      filters = { ...noFilters, ...next };
      for (const listener of filterListeners) listener();
    },
    subscribeFilters(listener) {
      filterListeners.add(listener);
      return () => void filterListeners.delete(listener);
    },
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
      showCategory: (id) => attached?.showCategory(id),
      openEntry: (id) => requestEntry({ kind: 'edit', id }),
      copyEntry: (id) => requestEntry({ kind: 'copy', id }),
      openCatalog: requestCatalog,
      catalogSaved: (kind, id) => {
        for (const listener of savedListeners) listener(kind, id);
      },
      openFixed: (id) => requestFixed({ kind: 'details', id }),
      newEntry: () => requestEntry({ kind: 'new' }),
      newFixed: () => requestFixed({ kind: 'edit' }),
      payFixed: (id) => requestFixed({ kind: 'pay', id }),
      showPending: () => attached?.showPending(),
      reviewMonth: (month) => attached?.reviewMonth(month),
      notify: (message) => attached?.notify(message),
      restore: async (imported) => {
        if (!attached) throw new Error('O Financeiro não está disponível agora.');
        await attached.restore(imported);
      },
      previousBackup: async () => (await attached?.previousBackup()) ?? null,
      commit: async (change, message) => {
        if (!attached) throw new Error('O Financeiro não está disponível agora.');
        await attached.commit(change, message);
      },
    },
  };
}
