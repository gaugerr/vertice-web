import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  adjustFixed,
  cents,
  deleteFixedAccount,
  endFixed,
  fixedRows,
  payFixed,
  saveFixed,
  skipFixed,
  undoFixed,
  type FinanceState,
  type FixedAccount,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import { today } from '../../../shared/lib/date';
import type { CatalogKind, FinanceBridge } from '../bridge';
import { Field } from './Field';
import { FinanceDialog } from './FinanceDialog';
import { dateName, decimal, money, monthName } from './format';
import { Icon } from './Panel';

type Bridge = Pick<FinanceBridge, 'onFixed' | 'onCatalogSaved' | 'commands'>;
type Open = { month: string } & (
  | { kind: 'edit'; id?: string }
  | { kind: 'pay'; id: string; partial: boolean }
  | { kind: 'details'; id: string }
  | { kind: 'adjust'; id: string }
  | { kind: 'end'; id: string }
);
const SAVED = 'Salvo. Acompanhe a sincronização.';
const text = (data: FormData, name: string) => String(data.get(name) ?? '');
const versionAt = (a: FixedAccount, month: string) =>
  a.versions.filter((v) => v.from <= month).at(-1) ?? a.versions[0];

// Diálogos das contas fixas. Ficam sempre montados: qualquer tela (Resumo, Análises, Lançamentos, Contas fixas)
// os abre pela ponte, com o mês que estava na tela no momento do pedido.
export function FixedDialogs({
  snapshot,
  bridge,
}: {
  snapshot: { state: FinanceState; month: string };
  bridge: Bridge;
}) {
  const { state } = snapshot;
  const { commit, notify } = bridge.commands;
  const [open, setOpen] = useState<Open | null>(null);
  const latest = useRef(snapshot);
  useEffect(() => {
    latest.current = snapshot;
  });
  useEffect(
    () =>
      bridge.onFixed((request) => {
        const { state: current, month } = latest.current;
        if (request.kind === 'edit') return setOpen({ kind: 'edit', id: request.id, month });
        const exists =
          request.kind === 'details'
            ? current.fixedAccounts?.some((a) => a.id === request.id)
            : fixedRows(current, month).some((r) => r.accountId === request.id);
        if (!exists)
          return notify(
            request.kind === 'details' ? 'Conta não encontrada.' : 'Competência não encontrada.',
          );
        setOpen(
          request.kind === 'pay'
            ? { kind: 'pay', id: request.id, partial: false, month }
            : { kind: 'details', id: request.id, month },
        );
      }),
    [bridge, notify],
  );
  const close = () => setOpen(null);
  if (!open) return null;
  const account =
    'id' in open && open.id ? state.fixedAccounts?.find((a) => a.id === open.id) : undefined;
  const row =
    'id' in open && open.id
      ? fixedRows(state, open.month).find((r) => r.accountId === open.id)
      : undefined;
  const save = (change: (s: FinanceState) => void) => commit(change, SAVED);

  if (open.kind === 'edit') {
    const month = open.month;
    return (
      <FixedForm
        account={account}
        state={state}
        month={month}
        bridge={bridge}
        onClose={close}
        onSave={(values) => save((s) => saveFixed(s, values))}
      />
    );
  }
  if (open.kind === 'details' && account)
    return (
      <Details
        account={account}
        state={state}
        month={open.month}
        onClose={close}
        onAction={(action) => {
          const { id } = account;
          const month = open.month;
          close();
          const ask = async (question: string, change: (s: FinanceState) => void, done: string) => {
            if (!window.confirm(question)) return;
            try {
              await commit(change, done);
            } catch (error) {
              notify(errorMessage(error));
            }
          };
          if (action === 'edit') setOpen({ kind: 'edit', id, month });
          else if (action === 'adjust') setOpen({ kind: 'adjust', id, month });
          else if (action === 'end') setOpen({ kind: 'end', id, month });
          else if (action === 'undo')
            void ask(
              `Desfazer os pagamentos de ${monthName(month)}? A conta volta a ficar pendente.`,
              (s) => undoFixed(s, id, month),
              'Pagamento desfeito.',
            );
          else if (action === 'skip')
            void ask(
              `Excluir a cobrança de ${monthName(month)}? Os outros meses continuam.`,
              (s) => skipFixed(s, id, month),
              'Cobrança deste mês excluída.',
            );
          else
            void ask(
              'Excluir esta conta? Ela some de todos os meses. Essa ação não pode ser desfeita.',
              (s) => deleteFixedAccount(s, id),
              'Conta excluída.',
            );
        }}
      />
    );
  if (open.kind === 'adjust' && row)
    return (
      <FinanceDialog
        title="Ajustar só este mês"
        submitLabel="Salvar ajuste"
        onClose={close}
        onSave={async (data) => {
          const amount = cents(text(data, 'amount'));
          const note = text(data, 'observation');
          await save((s) => adjustFixed(s, row.accountId!, open.month, amount, note));
        }}
      >
        <p className="muted">
          {row.name} em {monthName(open.month)}. Os outros meses não mudam.
        </p>
        <Field
          label="Valor deste mês (R$)"
          name="amount"
          value={decimal(row.amount)}
          required
          inputMode="decimal"
        />
        <Note />
      </FinanceDialog>
    );
  if (open.kind === 'end' && account)
    return (
      <FinanceDialog
        title="Encerrar recorrência"
        onClose={close}
        onSave={(data) => save((s) => endFixed(s, account.id, text(data, 'endMonth')))}
      >
        <p className="muted">
          Sem pendências após o último mês. Pagamentos anteriores são mantidos.
        </p>
        <Field
          label="Último mês da conta"
          name="endMonth"
          type="month"
          value={account.endMonth || open.month}
          required
        />
      </FinanceDialog>
    );
  if (open.kind === 'pay' && row)
    return (
      <Payment
        key={open.partial ? 'parcial' : 'rapido'}
        row={row}
        state={state}
        partial={open.partial}
        onPartial={() => setOpen({ ...open, partial: true })}
        onClose={close}
        onSave={(data) => {
          const values = {
            date: text(data, 'date'),
            amount: cents(text(data, 'amount')),
            observation: text(data, 'observation'),
            settle: data.has('settle'),
            walletId: text(data, 'walletId') || null,
          };
          return save((s) => payFixed(s, row.accountId!, open.month, values));
        }}
      />
    );
  return null;
}

function Note({ value = '' }: { value?: string }) {
  return (
    <label>
      Observação <span className="muted">(opcional)</span>
      <textarea name="observation" rows={2} maxLength={1000} defaultValue={value} />
    </label>
  );
}

function CatalogSelect({
  label,
  name,
  kind,
  state,
  current,
  type,
  bridge,
}: {
  label: string;
  name: string;
  kind: CatalogKind;
  state: FinanceState;
  current: string;
  type?: string;
  bridge: Bridge;
}) {
  const list = (kind === 'categories' ? state.categories : state.methods).filter(
    (c) => (c.active || c.id === current) && (!type || ('type' in c && c.type === type)),
  );
  const title = kind === 'categories' ? 'Editar categorias' : 'Editar formas de pagamento';
  const select = useRef<HTMLSelectElement>(null);
  // Um cadastro salvo por cima do formulário fica escolhido ao voltar (como no formulário de lançamento).
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(
    () => bridge.onCatalogSaved((savedKind, id) => savedKind === kind && setSaved(id)),
    [bridge, kind],
  );
  useEffect(() => {
    // As opções vêm do estado: o cadastro novo só existe no select depois de o estado chegar.
    if (saved && select.current && [...select.current.options].some((o) => o.value === saved)) {
      select.current.value = saved;
      setSaved(null);
    }
  }, [saved, state]);
  return (
    <div className="catalog-field">
      <label>
        {label}
        <select ref={select} name={name} required defaultValue={current}>
          <option value="">Selecione…</option>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {!c.active ? ' (arquivada)' : ''}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="text-button manage-link"
        aria-label={title}
        title={title}
        onClick={() => bridge.commands.openCatalog(kind)}
      >
        <Icon name="edit" />
        Editar
      </button>
    </div>
  );
}

function FixedForm({
  account: a,
  state,
  month,
  bridge,
  onClose,
  onSave,
}: {
  account?: FixedAccount;
  state: FinanceState;
  month: string;
  bridge: Bridge;
  onClose: () => void;
  onSave: (values: Record<string, unknown>) => Promise<void>;
}) {
  const v = a ? versionAt(a, month) : null;
  const from = a ? (month < a.startMonth ? a.startMonth : month) : month;
  // O id nasce com o diálogo: tentar de novo depois de uma falha não duplica a conta.
  const [id] = useState(() => a?.id ?? crypto.randomUUID());
  return (
    <FinanceDialog
      title={a ? 'Editar conta / reajustar' : 'Nova conta fixa'}
      onClose={onClose}
      onSave={(data) =>
        onSave({
          id,
          name: text(data, 'name'),
          amount: cents(text(data, 'amount')),
          startMonth: text(data, 'startMonth'),
          endMonth: text(data, 'endMonth') || null,
          from: text(data, 'from') || text(data, 'startMonth'),
          dueDay: Number(text(data, 'dueDay')),
          categoryId: text(data, 'categoryId'),
          paymentMethodId: text(data, 'paymentMethodId') || null,
          observation: text(data, 'observation'),
        })
      }
    >
      <Field label="Nome da conta" name="name" value={a?.name} required maxLength={80} />
      <fieldset className="form-section">
        <legend>Valor e vencimento</legend>
        <div className="form-grid">
          <Field
            label="Valor mensal (R$)"
            name="amount"
            value={v ? decimal(v.amount) : ''}
            required
            inputMode="decimal"
          />
          <Field
            label="Dia do vencimento"
            name="dueDay"
            type="number"
            value={String(v?.dueDay || 5)}
            required
            min={1}
            max={31}
          />
        </div>
      </fieldset>
      <fieldset className="form-section">
        <legend>Categoria e pagamento</legend>
        <CatalogSelect
          label="Categoria"
          name="categoryId"
          kind="categories"
          state={state}
          current={v?.categoryId ?? ''}
          type="expense"
          bridge={bridge}
        />
        <CatalogSelect
          label="Forma de pagamento"
          name="paymentMethodId"
          kind="methods"
          state={state}
          current={v?.paymentMethodId ?? ''}
          bridge={bridge}
        />
      </fieldset>
      <fieldset className="form-section">
        <legend>Período</legend>
        <div className="form-grid">
          <Field
            label="Mês de início"
            name="startMonth"
            type="month"
            value={a?.startMonth ?? month}
            required
            readOnly={Boolean(a)}
          />
          <Field
            label="Término (opcional)"
            name="endMonth"
            type="month"
            value={a?.endMonth ?? ''}
          />
        </div>
        {a ? (
          <>
            <Field
              label="Aplicar alterações a partir de"
              name="from"
              type="month"
              value={from}
              required
            />
            <p className="muted">
              Altera competências em aberto. Pagamentos já registrados não mudam.
            </p>
          </>
        ) : (
          <p className="muted">
            Vale a partir do mês de início. Dia 31 em mês curto usa o último dia.
          </p>
        )}
      </fieldset>
      <Note value={a?.observation} />
    </FinanceDialog>
  );
}

function Payment({
  row,
  state,
  partial,
  onPartial,
  onClose,
  onSave,
}: {
  row: ReturnType<typeof fixedRows>[number];
  state: FinanceState;
  partial: boolean;
  onPartial: () => void;
  onClose: () => void;
  onSave: (data: FormData) => Promise<void>;
}) {
  const [date] = useState(today);
  const remaining = row.remainingAmount ?? row.amount;
  const wallets = state.wallets ?? [];
  const wallet: ReactNode = wallets.length ? (
    <label>
      Debitar da conta
      <select name="walletId" defaultValue="">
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
  ) : null;
  if (!partial)
    // Pagamento rápido: quita o restante hoje com um toque; valor parcial abre o formulário completo.
    return (
      <FinanceDialog
        title={row.name}
        submitLabel={`Pagar ${money(remaining)}`}
        onClose={onClose}
        onSave={onSave}
      >
        <p className="muted">
          Vence {dateName(row.date)} · restante {money(remaining)}
        </p>
        <input type="hidden" name="amount" value={decimal(remaining)} />
        <input type="hidden" name="date" value={date} />
        {wallet}
        <button type="button" className="text-button" onClick={onPartial}>
          Pagar outro valor
        </button>
      </FinanceDialog>
    );
  return (
    <FinanceDialog title={row.name} onClose={onClose} onSave={onSave}>
      <p className="muted">Restante {money(remaining)}</p>
      <div className="form-grid">
        <Field
          label="Valor pago (R$)"
          name="amount"
          value={decimal(remaining)}
          required
          inputMode="decimal"
        />
        <Field label="Data real do pagamento" name="date" type="date" value={date} required />
      </div>
      {wallet}
      <label className="check-label">
        <input name="settle" type="checkbox" /> Dispensar a diferença restante
      </label>
      <p className="muted">Marque só se o restante não será pago.</p>
      <Note value={row.observation} />
    </FinanceDialog>
  );
}

type Action = 'edit' | 'adjust' | 'undo' | 'skip' | 'end' | 'delete';
function Details({
  account: a,
  state,
  month,
  onClose,
  onAction,
}: {
  account: FixedAccount;
  state: FinanceState;
  month: string;
  onClose: () => void;
  onAction: (action: Action) => void;
}) {
  const payments = Object.entries(state.occurrences ?? {})
    .filter(([key, r]) => key.startsWith(a.id + ':') && r.payment)
    .sort(([x], [y]) => y.localeCompare(x));
  const current = fixedRows(state, month).find((r) => r.accountId === a.id);
  const canSkip = Boolean(current && !current.paid && !current.paidAmount);
  const category = (id: string) => state.categories.find((c) => c.id === id)?.name ?? '';
  const method = (id: string | null) =>
    state.methods.find((m) => m.id === id)?.name || 'Não informado';
  const action = (label: string, name: Action, className = 'secondary') => (
    <button type="button" className={className} onClick={() => onAction(name)}>
      {label}
    </button>
  );
  return (
    <FinanceDialog title={a.name} onClose={onClose}>
      <p className="muted">
        Mensal desde {a.startMonth}
        {a.endMonth ? ` · encerrada após ${a.endMonth}` : ''}
      </p>
      <div className="detail-actions">
        {action('Editar', 'edit')}
        {canSkip && action('Ajustar só este mês', 'adjust')}
        {current?.paidAmount ? action('Desfazer pagamento', 'undo') : null}
        {canSkip && action('Excluir este mês', 'skip')}
        {!a.endMonth && action('Encerrar recorrência', 'end')}
        {payments.length === 0 && action('Excluir conta', 'delete', 'secondary danger-action')}
      </div>
      <h3>Valores por vigência</h3>
      <div className="version-history">
        {a.versions.map((v) => (
          <p key={v.from}>
            <strong>{v.from}</strong> · {money(v.amount)} · dia {v.dueDay}
            <small>
              {category(v.categoryId)} · {method(v.paymentMethodId)}
            </small>
          </p>
        ))}
      </div>
      <h3>Pagamentos registrados</h3>
      {payments.length ? (
        payments.map(([key, r]) => (
          <p className="payment-history" key={key}>
            <strong>Competência {key.slice(key.lastIndexOf(':') + 1)}</strong>
            <br />
            {money(r.payment!.amount)} · total pago · último registro em {dateName(r.payment!.date)}
            {r.payment!.history?.map((h, i) => (
              <small key={i}>
                {dateName(h.date)} · {money(h.amount)}
                {h.observation ? ` · ${h.observation}` : ''}
              </small>
            ))}
            <small>
              {category(r.payment!.snapshot.categoryId)} ·{' '}
              {method(r.payment!.snapshot.paymentMethodId)}
            </small>
          </p>
        ))
      ) : (
        <div className="empty">Nenhum pagamento registrado.</div>
      )}
    </FinanceDialog>
  );
}
