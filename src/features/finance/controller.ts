import type { FinanceState } from '../../../previews/controle-financeiro/finance-domain.mjs';

// Dono do único WorkspaceFinanceStore do Financeiro montado: carrega, grava, restaura e
// reage às mudanças do espaço. Não toca no DOM; o shell (app.js) só assina `subscribe` e `subscribeToast`.
export const TOAST_MS = 3800;
export const CHANGED_MESSAGE = 'O financeiro mudou. Revise antes de salvar.';

export interface FinanceClient {
  finance(): Promise<FinanceState>;
  recovery(): Promise<unknown>;
  db: { workspaceMeta: { get(key: string): Promise<{ value: unknown } | undefined> } };
  onChange(listener: () => void): (() => void) | undefined;
}
export interface FinanceStoreLike {
  load(): Promise<FinanceState>;
  commit(change: (state: FinanceState) => void): Promise<FinanceState>;
  restore(imported: FinanceState): Promise<FinanceState>;
}
export interface FinanceControllerOptions {
  client: FinanceClient;
  FinanceStore: new (client: FinanceClient) => FinanceStoreLike;
  // Há um diálogo aberto? Com um aberto, a tela não recarrega por baixo do formulário.
  hasOpenDialog: () => boolean;
}

const messageOf = (error: unknown, fallback = '') =>
  (error instanceof Error && error.message) || fallback;

export class FinanceController {
  readonly client: FinanceClient;
  // Uma instância por controlador: o controlador é criado e descartado junto com a montagem.
  private readonly store: FinanceStoreLike;
  private readonly hasOpenDialog: () => boolean;
  private readonly listeners = new Set<() => void>();
  private readonly toastListeners = new Set<(message: string | null) => void>();
  private stopWatching: (() => void) | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  state: FinanceState | undefined;
  loadError = '';

  constructor({ client, FinanceStore, hasOpenDialog }: FinanceControllerOptions) {
    this.client = client;
    this.store = new FinanceStore(client);
    this.hasOpenDialog = hasOpenDialog;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  subscribeToast(listener: (message: string | null) => void) {
    this.toastListeners.add(listener);
    return () => void this.toastListeners.delete(listener);
  }
  private emit() {
    for (const listener of [...this.listeners]) listener();
  }

  toast(message: string) {
    if (this.disposed) return;
    for (const listener of [...this.toastListeners]) listener(message);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      for (const listener of [...this.toastListeners]) listener(null);
    }, TOAST_MS);
  }

  // Lê o estado e passa a acompanhar as mudanças do espaço (mesmo se a leitura falhar).
  async load() {
    try {
      this.state = await this.store.load();
    } catch (error) {
      this.loadError = messageOf(
        error,
        'O armazenamento do navegador está indisponível. Nada foi apagado.',
      );
    }
    if (this.disposed) return;
    this.stopWatching = this.client.onChange(() => void this.onWorkspaceChange());
  }

  private async onWorkspaceChange() {
    try {
      const next = await this.client.finance();
      if (this.disposed || next.revision === this.state?.revision) return;
      if (this.hasOpenDialog()) return this.toast(CHANGED_MESSAGE);
      this.state = await this.store.load();
      if (!this.disposed) this.emit();
    } catch (error) {
      this.toast(messageOf(error));
    }
  }

  async transact(change: (state: FinanceState) => void, message?: string) {
    this.state = await this.store.commit(change);
    // A gravação pode terminar depois de a tela sair (as telas em React também gravam por aqui).
    if (this.disposed) return;
    this.emit();
    if (message) this.toast(message);
  }

  async restore(imported: FinanceState) {
    this.state = await this.store.restore(imported);
    if (!this.disposed) this.emit();
  }

  async previousBackup() {
    return ((await this.client.db.workspaceMeta.get('finance-before-restore'))?.value ??
      null) as FinanceState | null;
  }

  recovery() {
    return this.client.recovery();
  }

  dispose() {
    this.disposed = true;
    this.stopWatching?.();
    this.stopWatching = undefined;
    clearTimeout(this.toastTimer);
    this.listeners.clear();
    this.toastListeners.clear();
  }
}
