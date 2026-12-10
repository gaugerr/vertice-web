import { useEffect, useState } from 'react';
import {
  cents,
  removeContribution,
  removeGoal,
  saveContribution,
  saveGoal,
  type FinanceGoal,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import { today } from '../../../shared/lib/date';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { FinanceDialog } from './FinanceDialog';
import { dateName, decimal, money } from './format';
import { Icon, Panel } from './Panel';

type Commands = Pick<FinanceCommands, 'commit' | 'notify'>;
type Dialog =
  | { kind: 'goal'; id?: string }
  | { kind: 'contribution'; goalId: string; contributionId?: string }
  | { kind: 'history'; goalId: string };
const SAVED = 'Salvo. Acompanhe a sincronização.';
const text = (data: FormData, name: string) => String(data.get(name) ?? '');

export function GoalsScreen({
  snapshot,
  commands,
  subscribeNew,
}: {
  snapshot: FinanceSnapshot;
  commands: Commands;
  // "Nova meta" é o botão da barra, que é do app antigo.
  subscribeNew: (listener: () => void) => () => void;
}) {
  const goals = snapshot.state.goals ?? [];
  const [dialog, setDialog] = useState<Dialog | null>(null);
  useEffect(() => subscribeNew(() => setDialog({ kind: 'goal' })), [subscribeNew]);
  const find = (id: string) => goals.find((g) => g.id === id);

  // Exclusões pedem confirmação; falhas aparecem no aviso do app, como antes.
  async function remove(question: string, change: Parameters<Commands['commit']>[0], done: string) {
    if (!window.confirm(question)) return;
    try {
      await commands.commit(change, done);
    } catch (error) {
      commands.notify(errorMessage(error));
    }
  }
  const close = () => setDialog(null);
  const goal = dialog && 'id' in dialog && dialog.id ? find(dialog.id) : undefined;
  const target = dialog && 'goalId' in dialog ? find(dialog.goalId) : undefined;
  return (
    <>
      <div className="main-grid">
        <Panel title="Suas metas" subtitle="Acompanhe quanto já conseguiu guardar.">
          {goals.length ? (
            goals.map((g) => (
              <GoalCard
                key={g.id}
                goal={g}
                onEdit={() => setDialog({ kind: 'goal', id: g.id })}
                onDelete={() =>
                  void remove(
                    'Excluir esta meta e seu histórico de aportes?',
                    (s) => removeGoal(s, g.id),
                    'Meta excluída.',
                  )
                }
                onSave={() => setDialog({ kind: 'contribution', goalId: g.id })}
                onHistory={() => setDialog({ kind: 'history', goalId: g.id })}
              />
            ))
          ) : (
            <div className="empty">Crie uma meta para começar a guardar.</div>
          )}
          <p className="muted">
            Os valores guardados nas metas não descontam automaticamente do saldo do mês.
          </p>
        </Panel>
      </div>
      {dialog?.kind === 'goal' && (
        <GoalDialog
          goal={goal}
          onClose={close}
          onSave={async (data) => {
            const id = goal?.id ?? crypto.randomUUID();
            const values = {
              id,
              name: text(data, 'name'),
              target: cents(text(data, 'target')),
              subtitle: text(data, 'subtitle'),
              openingAmount: text(data, 'openingAmount')
                ? cents(text(data, 'openingAmount'), { allowZero: true })
                : 0,
            };
            await commands.commit((s) => saveGoal(s, values), SAVED);
          }}
        />
      )}
      {dialog?.kind === 'contribution' && target && (
        <ContributionDialog
          goal={target}
          contributionId={dialog.contributionId}
          onClose={close}
          onSave={async (id, data) => {
            const values = { id, amount: cents(text(data, 'amount')), date: text(data, 'date') };
            await commands.commit((s) => saveContribution(s, target.id, values), SAVED);
          }}
        />
      )}
      {dialog?.kind === 'history' && target && (
        <FinanceDialog title={`Aportes · ${target.name}`} onClose={close}>
          <History
            goal={target}
            onEdit={(contributionId) =>
              setDialog({ kind: 'contribution', goalId: target.id, contributionId })
            }
            onDelete={(contributionId) =>
              void remove(
                'Desfazer este aporte? O valor será retirado apenas da meta.',
                (s) => removeContribution(s, target.id, contributionId),
                'Aporte desfeito.',
              )
            }
          />
        </FinanceDialog>
      )}
    </>
  );
}

function GoalCard({
  goal: g,
  onEdit,
  onDelete,
  onSave,
  onHistory,
}: {
  goal: FinanceGoal;
  onEdit: () => void;
  onDelete: () => void;
  onSave: () => void;
  onHistory: () => void;
}) {
  return (
    <article className="goal">
      <div className="goal-heading">
        <h3>{g.name}</h3>
        <div className="txn-actions">
          <button
            type="button"
            aria-label={`Editar meta ${g.name}`}
            title="Editar meta"
            onClick={onEdit}
          >
            <Icon name="edit" />
          </button>
          <button
            type="button"
            className="danger-action"
            aria-label={`Excluir meta ${g.name}`}
            title="Excluir meta"
            onClick={onDelete}
          >
            <Icon name="trash" />
          </button>
        </div>
      </div>
      <p>{g.subtitle || ''}</p>
      <div className="goal-total">
        {money(g.current)} <small>de {money(g.target)}</small>
      </div>
      <div className="track">
        <div
          style={{
            width: `${Math.min(100, (g.current / g.target) * 100)}%`,
            background: 'var(--mint)',
          }}
        />
      </div>
      <div className="goal-actions">
        <span>
          {g.current >= g.target
            ? 'Meta atingida'
            : `Faltam ${money(g.target - g.current)} · ${Math.round((g.current / g.target) * 100)}% concluído`}
        </span>
        <button type="button" className="text-button" onClick={onSave}>
          <Icon name="plus" /> Guardar
        </button>
      </div>
      <button type="button" className="text-button" onClick={onHistory}>
        Ver aportes
      </button>
    </article>
  );
}

function Field({
  label,
  name,
  value = '',
  type = 'text',
  ...rest
}: {
  label: string;
  name: string;
  value?: string;
  type?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'name' | 'type' | 'defaultValue'>) {
  return (
    <label className={`field-${name}`}>
      {label}
      <input name={name} type={type} defaultValue={value} {...rest} />
    </label>
  );
}

function GoalDialog({
  goal,
  onClose,
  onSave,
}: {
  goal?: FinanceGoal;
  onClose: () => void;
  onSave: (data: FormData) => Promise<void>;
}) {
  return (
    <FinanceDialog title={goal ? 'Editar meta' : 'Nova meta'} onClose={onClose} onSave={onSave}>
      <Field label="Nome da meta" name="name" value={goal?.name} required maxLength={150} />
      <Field
        label="Objetivo (R$)"
        name="target"
        value={goal ? decimal(goal.target) : ''}
        required
        inputMode="decimal"
      />
      {!goal && (
        <Field
          label="Já guardado (R$)"
          name="openingAmount"
          value="0,00"
          required
          inputMode="decimal"
        />
      )}
      <Field label="Descrição (opcional)" name="subtitle" value={goal?.subtitle} maxLength={1000} />
    </FinanceDialog>
  );
}

function ContributionDialog({
  goal,
  contributionId,
  onClose,
  onSave,
}: {
  goal: FinanceGoal;
  contributionId?: string;
  onClose: () => void;
  onSave: (id: string, data: FormData) => Promise<void>;
}) {
  const current = goal.contributions?.find((c) => c.id === contributionId);
  // O id nasce com o diálogo: tentar de novo depois de uma falha não duplica o aporte.
  const [id] = useState(() => current?.id ?? crypto.randomUUID());
  return (
    <FinanceDialog
      title={current ? 'Corrigir aporte' : 'Guardar para sua meta'}
      onClose={onClose}
      onSave={(data) => onSave(id, data)}
    >
      <p className="muted">
        {goal.name} · este registro acompanha a meta, sem movimentar o saldo mensal.
      </p>
      <Field
        label="Valor do aporte (R$)"
        name="amount"
        value={current ? decimal(current.amount) : ''}
        required
        inputMode="decimal"
      />
      <Field
        label="Data do aporte"
        name="date"
        type="date"
        value={current?.date ?? today()}
        required
      />
    </FinanceDialog>
  );
}

function History({
  goal,
  onEdit,
  onDelete,
}: {
  goal: FinanceGoal;
  onEdit: (contributionId: string) => void;
  onDelete: (contributionId: string) => void;
}) {
  const list = [...(goal.contributions ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <p className="muted">
        Já guardado antes deste histórico: {money(goal.openingAmount ?? goal.current)}.
      </p>
      {list.length ? (
        list.map((c) => (
          <div className="contribution-row" key={c.id}>
            <div>
              <strong>{money(c.amount)}</strong>
              <small>{dateName(c.date)}</small>
            </div>
            <div className="txn-actions">
              <button
                type="button"
                aria-label={`Corrigir aporte de ${money(c.amount)}`}
                title="Corrigir aporte"
                onClick={() => onEdit(c.id)}
              >
                <Icon name="edit" />
              </button>
              <button
                type="button"
                className="danger-action"
                aria-label={`Desfazer aporte de ${money(c.amount)}`}
                title="Desfazer aporte"
                onClick={() => onDelete(c.id)}
              >
                <Icon name="trash" />
              </button>
            </div>
          </div>
        ))
      ) : (
        <div className="empty">Nenhum aporte registrado neste histórico.</div>
      )}
    </>
  );
}
