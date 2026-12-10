import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  saveCatalog,
  toggleCatalog,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import type { CatalogKind, FinanceBridge } from '../bridge';
import { FinanceDialog } from './FinanceDialog';

type Bridge = Pick<FinanceBridge, 'onCatalog' | 'commands'>;
type Filter = 'active' | 'archived';
const TITLES: Record<CatalogKind, string> = {
  categories: 'Categorias financeiras',
  methods: 'Formas de pagamento',
};

// Cadastro de categorias e formas de pagamento. Fica sempre montado: abre pelo menu "Mais", pela gaveta
// (`?cadastro=`), pelo formulário antigo de lançamento e pelo formulário de conta fixa, por cima do que
// estiver aberto.
export function CatalogDialog({ state, bridge }: { state: FinanceState; bridge: Bridge }) {
  const [open, setOpen] = useState<{ kind: CatalogKind; underlying: boolean } | null>(null);
  useEffect(
    () =>
      bridge.onCatalog((kind) =>
        setOpen({
          kind,
          // Com outro formulário aberto por baixo, o cadastro avisa que se volta a ele ao fechar.
          underlying: Boolean(
            document.querySelector('#finance-react-dialog, #entry-dialog, #financial-dialog[open]'),
          ),
        }),
      ),
    [bridge],
  );
  if (!open) return null;
  return (
    <Catalog
      kind={open.kind}
      underlying={open.underlying}
      state={state}
      commands={bridge.commands}
      onClose={() => setOpen(null)}
    />
  );
}

function Catalog({
  kind,
  underlying,
  state,
  commands,
  onClose,
}: {
  kind: CatalogKind;
  underlying: boolean;
  state: FinanceState;
  commands: Bridge['commands'];
  onClose: () => void;
}) {
  const all = state[kind] as { id: string; name: string; active?: boolean; type?: string }[];
  const active = all.filter((c) => c.active);
  const archived = all.filter((c) => !c.active);
  const [filter, setFilter] = useState<Filter>('active');
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState('expense');
  const [error, setError] = useState('');
  // O id do próximo cadastro nasce com o formulário: tentar de novo depois de uma falha não duplica.
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  const nameInput = useRef<HTMLInputElement>(null);
  const shown = filter === 'archived' ? archived : active;

  const reset = () => {
    setEditing(null);
    setName('');
    setType('expense');
    setDraftId(crypto.randomUUID());
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = editing ?? draftId;
    try {
      await commands.commit((s) => saveCatalog(s, kind, { id, name, type }), 'Cadastro salvo.');
      reset();
      setError('');
      commands.catalogSaved(kind, id);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  async function toggle(id: string) {
    try {
      await commands.commit(
        (s) => toggleCatalog(s, kind, id),
        'Cadastro atualizado; o histórico foi preservado.',
      );
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  return (
    <FinanceDialog id="catalog-dialog" title={TITLES[kind]} onClose={onClose}>
      <p className="muted">
        Renomear mantém os vínculos. Arquivar oculta a opção nos novos registros e preserva o
        histórico.
      </p>
      {underlying && (
        <p className="muted" id="catalog-return">
          Ao fechar, você volta ao lançamento com os dados preenchidos.
        </p>
      )}
      <form id="catalog-form" onSubmit={(event) => void submit(event)}>
        <label>
          Nome
          <input
            ref={nameInput}
            id="catalog-name"
            maxLength={50}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {kind === 'categories' && (
          <label id="catalog-type-label">
            Tipo
            <select
              id="catalog-type"
              value={type}
              disabled={editing !== null}
              onChange={(event) => setType(event.target.value)}
            >
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
          </label>
        )}
        <p className="error" id="catalog-error" role="alert">
          {error}
        </p>
        <div className="dialog-actions">
          <button type="button" className="secondary" id="catalog-new" onClick={reset}>
            Novo cadastro
          </button>
          <button type="submit" className="primary">
            Salvar cadastro
          </button>
        </div>
      </form>
      <div className="catalog-tabs" id="catalog-tabs" role="group" aria-label="Filtrar cadastros">
        <button
          type="button"
          className="catalog-tab"
          aria-pressed={filter === 'active'}
          onClick={() => setFilter('active')}
        >
          Ativas <span>({active.length})</span>
        </button>
        <button
          type="button"
          className="catalog-tab"
          aria-pressed={filter === 'archived'}
          onClick={() => setFilter('archived')}
        >
          Arquivadas <span>({archived.length})</span>
        </button>
      </div>
      <div id="catalog-list" className="catalog-list">
        {shown.length ? (
          shown.map((c) => (
            <div className="catalog-row" key={c.id}>
              <div>
                <strong>{c.name}</strong>
                <small>
                  {kind === 'categories' ? `${c.type === 'income' ? 'Receita' : 'Despesa'} · ` : ''}
                  {c.active ? 'Ativa' : 'Arquivada'}
                </small>
              </div>
              <div className="catalog-actions">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setEditing(c.id);
                    setName(c.name);
                    if (kind === 'categories') setType(c.type ?? 'expense');
                    nameInput.current?.focus();
                  }}
                >
                  Renomear
                </button>
                <button type="button" className="text-button" onClick={() => void toggle(c.id)}>
                  {c.active ? 'Arquivar' : 'Reativar'}
                </button>
              </div>
            </div>
          ))
        ) : (
          <p className="muted catalog-empty">
            {filter === 'archived' ? 'Nenhum cadastro arquivado.' : 'Nenhum cadastro ativo.'}
          </p>
        )}
      </div>
    </FinanceDialog>
  );
}
