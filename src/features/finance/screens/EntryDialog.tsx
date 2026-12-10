import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  paidCopy,
  seriesPreview,
  seriesSummary,
  isCreditMethod,
} from '../../../../previews/controle-financeiro/entry-form.mjs';
import {
  cents,
  type FinanceEntry,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import {
  saveLedgerEntry,
  stopSeries,
} from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { today } from '../../../shared/lib/date';
import { errorMessage } from '../../../shared/lib/errors';
import type { CatalogKind, EntryRequest, FinanceBridge } from '../bridge';
import { FinanceDialog } from './FinanceDialog';
import { decimal, money } from './format';
import { Icon } from './Panel';

type Bridge = Pick<FinanceBridge, 'onEntry' | 'onCatalogSaved' | 'commands'>;
type Snapshot = { state: FinanceState; month: string };
type Type = 'expense' | 'income';

// Categoria, forma e conta do último lançamento do tipo que ainda esteja ativo: sem histórico, nada é escolhido.
function entryDefaults(state: FinanceState, type: Type) {
  const previous = state.entries
    .filter(
      (e) =>
        e.type === type &&
        state.categories.some((c) => c.id === e.categoryId && c.active) &&
        state.methods.some((m) => m.id === e.paymentMethodId && m.active),
    )
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return {
    categoryId: previous?.categoryId ?? '',
    paymentMethodId: previous?.paymentMethodId ?? '',
    walletId:
      previous?.walletId && state.wallets?.some((w) => w.id === previous.walletId && w.active)
        ? previous.walletId
        : '',
  };
}

// Formulário de lançamento. Fica sempre montado: qualquer tela (Resumo, Análises, Lançamentos) o abre pela ponte.
export function EntryDialog({ snapshot, bridge }: { snapshot: Snapshot; bridge: Bridge }) {
  const [open, setOpen] = useState<{ request: EntryRequest; key: number } | null>(null);
  const latest = useRef(snapshot);
  useEffect(() => {
    latest.current = snapshot;
  });
  const { notify } = bridge.commands;
  useEffect(
    () =>
      bridge.onEntry((request) => {
        if (
          request.kind !== 'new' &&
          !latest.current.state.entries.some((e) => e.id === request.id)
        )
          return notify('Lançamento não encontrado.');
        setOpen((current) => ({ request, key: (current?.key ?? 0) + 1 }));
      }),
    [bridge, notify],
  );
  if (!open) return null;
  return (
    <EntryForm
      key={open.key}
      request={open.request}
      snapshot={snapshot}
      bridge={bridge}
      onClose={() => setOpen(null)}
    />
  );
}

function CatalogSelect({
  label,
  name,
  kind,
  state,
  value,
  onChange,
  type,
  required,
  bridge,
}: {
  label: string;
  name: string;
  kind: CatalogKind;
  state: FinanceState;
  value: string;
  onChange: (id: string) => void;
  type?: Type;
  required: boolean;
  bridge: Bridge;
}) {
  const list = (kind === 'categories' ? state.categories : state.methods).filter(
    (c) => (c.active || c.id === value) && (!type || ('type' in c && c.type === type)),
  );
  const title = kind === 'categories' ? 'Editar categorias' : 'Editar formas de pagamento';
  // Um cadastro salvo por cima do formulário fica escolhido ao voltar.
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(
    () => bridge.onCatalogSaved((savedKind, id) => savedKind === kind && setSaved(id)),
    [bridge, kind],
  );
  useEffect(() => {
    // As opções vêm do estado: o cadastro novo só existe na lista depois de o estado chegar.
    if (saved && list.some((c) => c.id === saved)) {
      onChange(saved);
      setSaved(null);
    }
  }, [saved, list, onChange]);
  return (
    <div className="catalog-field" id={name === 'categoryId' ? 'entry-category' : 'entry-method'}>
      <label>
        {label}
        <select
          name={name}
          required={required}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{required ? 'Selecione…' : 'Não informado'}</option>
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

function EntryForm({
  request,
  snapshot,
  bridge,
  onClose,
}: {
  request: EntryRequest;
  snapshot: Snapshot;
  bridge: Bridge;
  onClose: () => void;
}) {
  const { state } = snapshot;
  const { commands } = bridge;
  const copy = request.kind === 'copy';
  const original =
    request.kind === 'new' ? undefined : state.entries.find((e) => e.id === request.id);
  const source: FinanceEntry | undefined = copy ? undefined : original;
  const isNew = !source;
  // O id nasce com o diálogo: tentar de novo depois de uma falha não duplica o lançamento.
  const [id] = useState(() => source?.id ?? crypto.randomUUID());
  const [type, setType] = useState<Type>(original?.type ?? 'expense');
  const [start] = useState(() =>
    original
      ? {
          categoryId: original.categoryId,
          paymentMethodId: original.paymentMethodId ?? '',
          walletId: original.walletId ?? '',
        }
      : entryDefaults(state, 'expense'),
  );
  const [name, setName] = useState(original?.name ?? '');
  const [amount, setAmount] = useState(original ? decimal(original.amount) : '');
  const [date, setDate] = useState(original?.date ?? today());
  const [categoryId, setCategoryId] = useState(start.categoryId);
  const [methodId, setMethodId] = useState(start.paymentMethodId);
  const [walletId, setWalletId] = useState(start.walletId);
  const [paid, setPaid] = useState(!copy && (!original || original.paid));
  const [mode, setMode] = useState('single');
  const [count, setCount] = useState('2');
  const amountField = useRef<HTMLInputElement>(null);
  useEffect(() => amountField.current?.focus(), []);
  // Lançamento antigo sem forma de pagamento continua podendo ser salvo assim.
  const allowUnknown = Boolean(source && source.paymentMethodId === null);
  const credit = isCreditMethod(state.methods.find((m) => m.id === methodId));
  const hint = paidCopy({ type, isCredit: credit, paid });
  const names = [...new Set(state.entries.filter((r) => r.type === type).map((r) => r.name))];
  let value = NaN;
  try {
    value = cents(amount);
  } catch {
    /* A prévia só aparece com um valor válido. */
  }
  const preview = seriesPreview({ amount: value, date, mode, count: Number(count) });

  function changeType(next: Type) {
    setType(next);
    if (isNew) {
      const defaults = entryDefaults(state, next);
      setCategoryId(defaults.categoryId);
      setMethodId(defaults.paymentMethodId);
    } else if (!state.categories.some((c) => c.id === categoryId && c.type === next))
      setCategoryId('');
  }
  // Repetir um nome já usado sugere a categoria do último (só em lançamento novo).
  function suggestCategory() {
    if (!isNew) return;
    const key = name.trim().toLocaleLowerCase('pt-BR');
    const previous = state.entries.find(
      (r) => r.type === type && r.name.trim().toLocaleLowerCase('pt-BR') === key,
    );
    if (previous && state.categories.some((c) => c.id === previous.categoryId && c.active))
      setCategoryId(previous.categoryId);
  }
  async function stop() {
    if (
      !source ||
      !confirm(
        'Excluir esta e as próximas parcelas/repetições em aberto? Valores já pagos serão preservados.',
      )
    )
      return;
    try {
      await commands.commit(
        (s) => void stopSeries(s, source.id),
        'Série encerrada; pagamentos preservados.',
      );
      onClose();
    } catch (error) {
      commands.notify(errorMessage(error));
    }
  }
  const details: ReactNode = source?.seriesId ? (
    <>
      <p className="muted">Altera só esta parcela. Pagamentos anteriores são preservados.</p>
      <button type="button" className="text-button danger-action" onClick={() => void stop()}>
        Encerrar parcelas/repetições em aberto
      </button>
    </>
  ) : (
    !source && (
      <>
        <label>
          Frequência
          <select name="seriesMode" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="single">Uma vez</option>
            <option value="installments">Parcelar o valor total</option>
            <option value="repeat">Repetir valor mensalmente</option>
          </select>
        </label>
        <div className="series-config" hidden={mode === 'single'}>
          <label>
            Número de parcelas ou meses
            <input
              name="seriesCount"
              type="number"
              inputMode="numeric"
              min={2}
              max={120}
              value={count}
              disabled={mode === 'single'}
              onChange={(event) => setCount(event.target.value)}
            />
          </label>
          <p className="series-preview" id="series-preview" aria-live="polite">
            {preview
              ? seriesSummary(preview, mode)
              : 'Informe valor, data e de 2 a 120 parcelas ou meses.'}
          </p>
          <p className="muted">
            Parcelas dividem o total. Repetições usam o mesmo valor todo mês; só a primeira pode já
            estar paga.
          </p>
        </div>
      </>
    )
  );
  return (
    <FinanceDialog
      id="entry-dialog"
      kind="entry"
      title={copy ? 'Copiar lançamento' : source ? 'Editar lançamento' : 'Novo lançamento'}
      onClose={onClose}
      onSave={async (data) => {
        const text = (key: string) => String(data.get(key) ?? '');
        const total = cents(text('amount'));
        const entryType = text('type') as Type;
        await commands.commit(
          (s) =>
            saveLedgerEntry(
              s,
              {
                id,
                name: text('name'),
                amount: total,
                date: text('date'),
                categoryId: text('categoryId'),
                paymentMethodId: text('paymentMethodId') || null,
                type: entryType,
                paid: data.has('paid'),
                observation: text('observation'),
                ...(source?.seriesId
                  ? {
                      seriesId: source.seriesId,
                      seriesKind: source.seriesKind,
                      seriesIndex: source.seriesIndex,
                      seriesCount: source.seriesCount,
                    }
                  : {}),
                ...(text('walletId') ? { walletId: text('walletId') } : {}),
              },
              {
                mode: (text('seriesMode') || 'single') as 'single' | 'installments' | 'repeat',
                count: Number(text('seriesCount') || 1),
              },
            ),
          `${entryType === 'income' ? 'Receita' : 'Despesa'} de ${money(total)} ${source ? 'atualizada' : 'registrada'}. Acompanhe a sincronização.`,
        );
      }}
    >
      <fieldset className="type-switch">
        <legend>Tipo</legend>
        {(
          [
            ['expense', 'Despesa'],
            ['income', 'Receita'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            <input
              type="radio"
              name="type"
              value={key}
              checked={type === key}
              onChange={() => changeType(key)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <label className="field-amount">
        Valor
        <span className="money-input">
          <span aria-hidden="true">R$</span>
          <input
            ref={amountField}
            name="amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            enterKeyHint="next"
            required
            placeholder="0,00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </span>
      </label>
      <label className="field-name">
        Descrição
        <input
          name="name"
          type="text"
          required
          maxLength={80}
          list="entry-names"
          autoComplete="off"
          enterKeyHint="next"
          placeholder="Ex.: mercado, salário"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={suggestCategory}
        />
      </label>
      <datalist id="entry-names">
        {names.slice(0, 50).map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <CatalogSelect
        label="Categoria"
        name="categoryId"
        kind="categories"
        state={state}
        value={categoryId}
        onChange={setCategoryId}
        type={type}
        required
        bridge={bridge}
      />
      <CatalogSelect
        label={type === 'income' ? 'Forma de recebimento' : 'Forma de pagamento'}
        name="paymentMethodId"
        kind="methods"
        state={state}
        value={methodId}
        onChange={setMethodId}
        required={!allowUnknown}
        bridge={bridge}
      />
      <label className="field-date">
        Data
        <input
          name="date"
          type="date"
          required
          enterKeyHint="next"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </label>
      <div className="paid-field">
        <label className="check-label">
          <input
            name="paid"
            type="checkbox"
            checked={paid}
            onChange={(event) => setPaid(event.target.checked)}
          />{' '}
          <span id="paid-label">{hint.label}</span>
        </label>
        <p className="field-hint" id="paid-hint">
          {hint.hint}
        </p>
      </div>
      <details className="entry-details" open={source?.seriesId ? true : undefined}>
        <summary>Parcelar, repetir e mais opções</summary>
        <label>
          Conta
          <select
            name="walletId"
            value={walletId}
            onChange={(event) => setWalletId(event.target.value)}
          >
            <option value="">Sem conta vinculada</option>
            {(state.wallets ?? [])
              .filter((w) => w.active || w.id === walletId)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.active ? '' : ' (arquivada)'}
                </option>
              ))}
          </select>
        </label>
        {details}
        <label>
          Observação <span className="muted">(opcional)</span>
          <textarea
            name="observation"
            rows={2}
            maxLength={1000}
            enterKeyHint="done"
            defaultValue={original?.observation ?? ''}
          />
        </label>
      </details>
    </FinanceDialog>
  );
}
