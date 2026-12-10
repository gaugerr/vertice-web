import { useState } from 'react';
import {
  cents,
  type FinanceState,
  type FinanceWallet,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveMove,
  saveWallet,
  walletBalance,
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { Field } from './Field';
import { FinanceDialog } from './FinanceDialog';
import { dateName, decimal, money } from './format';
import { Icon, Panel } from './Panel';

type Commands = Pick<FinanceCommands, 'commit' | 'notify'>;
type Dialog = { kind: 'wallet'; id?: string } | { kind: 'transfer' };
const SAVED = 'Salvo. Acompanhe a sincronização.';
const text = (data: FormData, name: string) => String(data.get(name) ?? '');
// O saldo inicial pode ser negativo (conta no vermelho): "-" na frente do valor. Nunca grava -0.
const signedCents = (input: string) => {
  const raw = input.trim();
  const value = cents(raw.replace(/^-/, ''), { allowZero: true });
  return raw.startsWith('-') && value ? -value : value;
};

export function WalletsScreen({
  snapshot,
  todayIso,
  commands,
}: {
  snapshot: FinanceSnapshot;
  todayIso: string;
  commands: Commands;
}) {
  const { state } = snapshot;
  const wallets = state.wallets ?? [];
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  // Falhas de ações fora de diálogo (arquivar, desfazer) aparecem no aviso do app, como antes.
  async function act(change: (s: FinanceState) => void, done: string) {
    try {
      await commands.commit(change, done);
    } catch (error) {
      commands.notify(errorMessage(error));
    }
  }
  const moves = [...(state.moves ?? [])].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
  const editing =
    dialog?.kind === 'wallet' && dialog.id ? wallets.find((w) => w.id === dialog.id) : undefined;
  return (
    <>
      <div className="workspace-buttons">
        <button type="button" className="primary" onClick={() => setDialog({ kind: 'wallet' })}>
          <Icon name="plus" /> Nova conta
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() =>
            wallets.filter((w) => w.active).length < 2
              ? commands.notify('Cadastre duas contas ativas para transferir.')
              : setDialog({ kind: 'transfer' })
          }
        >
          Transferir
        </button>
      </div>
      {wallets.map((w) => (
        <Panel key={w.id} title={w.name} subtitle={w.active ? 'Conta ativa' : 'Arquivada'}>
          <strong className="wealth-value">{money(walletBalance(state, w.id, todayIso))}</strong>
          <small>
            Saldo atual: inicial de {dateName(w.openingDate)} mais os movimentos vinculados até
            hoje.
          </small>
          <div className="workspace-buttons">
            <button
              type="button"
              className="text-button"
              onClick={() => setDialog({ kind: 'wallet', id: w.id })}
            >
              Editar
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() =>
                void act((s) => {
                  const wallet = s.wallets?.find((x) => x.id === w.id);
                  if (wallet) wallet.active = !wallet.active;
                }, 'Conta atualizada. O histórico foi preservado.')
              }
            >
              {w.active ? 'Arquivar' : 'Reativar'}
            </button>
          </div>
        </Panel>
      ))}
      {!wallets.length && (
        <div className="empty">
          Cadastre sua primeira conta para acompanhar o saldo. Não há dados bancários automáticos.
        </div>
      )}
      <Panel title="Transferências" subtitle="Estes movimentos não criam receitas ou despesas.">
        {moves.length ? (
          moves.map((m) => (
            <div className="old-pending-row" key={m.id}>
              <div>
                <strong>Transferência</strong>
                <small>
                  {dateName(m.date)} · {money(m.amount)}
                </small>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (!window.confirm('Desfazer este movimento? Os saldos serão recalculados.'))
                    return;
                  void act((s) => {
                    s.moves = (s.moves ?? []).filter((x) => x.id !== m.id);
                  }, 'Movimento desfeito.');
                }}
              >
                Desfazer
              </button>
            </div>
          ))
        ) : (
          <div className="empty">Nenhum movimento registrado.</div>
        )}
      </Panel>
      {dialog?.kind === 'wallet' && (
        <WalletDialog
          wallet={editing}
          todayIso={todayIso}
          onClose={close}
          onSave={(wallet) => commands.commit((s) => saveWallet(s, wallet), SAVED)}
        />
      )}
      {dialog?.kind === 'transfer' && (
        <TransferDialog
          wallets={wallets}
          todayIso={todayIso}
          onClose={close}
          onSave={(move) => commands.commit((s) => saveMove(s, move), SAVED)}
        />
      )}
    </>
  );
}

function WalletDialog({
  wallet: w,
  todayIso,
  onClose,
  onSave,
}: {
  wallet?: FinanceWallet;
  todayIso: string;
  onClose: () => void;
  onSave: (wallet: FinanceWallet) => Promise<void>;
}) {
  // O id nasce com o diálogo: tentar de novo depois de uma falha não duplica a conta.
  const [id] = useState(() => w?.id ?? crypto.randomUUID());
  return (
    <FinanceDialog
      title={w ? 'Editar conta' : 'Nova conta'}
      onClose={onClose}
      onSave={(data) =>
        onSave({
          id,
          name: text(data, 'name'),
          openingBalance: signedCents(text(data, 'amount')),
          openingDate: text(data, 'date'),
          active: w?.active ?? true,
        })
      }
    >
      <Field label="Nome" name="name" value={w?.name} required maxLength={80} />
      <Field
        label="Saldo inicial (R$)"
        name="amount"
        value={decimal(w?.openingBalance ?? 0)}
        required
        inputMode="decimal"
      />
      <Field
        label="Data do saldo inicial"
        name="date"
        type="date"
        value={w?.openingDate ?? todayIso}
        required
      />
      <p className="muted">
        Informe o saldo antes dos movimentos dessa data. Esse valor não é uma receita. Saldos
        consideram somente movimentos vinculados à conta.
      </p>
    </FinanceDialog>
  );
}

function TransferDialog({
  wallets,
  todayIso,
  onClose,
  onSave,
}: {
  wallets: FinanceWallet[];
  todayIso: string;
  onClose: () => void;
  onSave: (move: {
    id: string;
    kind: string;
    fromWalletId: string;
    toWalletId: string;
    amount: number;
    date: string;
  }) => Promise<void>;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const select = (label: string, name: string) => (
    <label>
      {label}
      <select name={name} required defaultValue="">
        <option value="">Sem conta vinculada</option>
        {wallets
          .filter((w) => w.active)
          .map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
      </select>
    </label>
  );
  return (
    <FinanceDialog
      title="Transferir entre contas"
      onClose={onClose}
      onSave={(data) =>
        onSave({
          id,
          kind: 'transfer',
          fromWalletId: text(data, 'fromWalletId'),
          toWalletId: text(data, 'toWalletId'),
          amount: cents(text(data, 'amount')),
          date: text(data, 'date'),
        })
      }
    >
      {select('De', 'fromWalletId')}
      {select('Para', 'toWalletId')}
      <Field label="Valor (R$)" name="amount" required inputMode="decimal" />
      <Field label="Data" name="date" type="date" value={todayIso} required />
      <p className="muted">Transferências movimentam os saldos; não são receitas nem despesas.</p>
    </FinanceDialog>
  );
}
