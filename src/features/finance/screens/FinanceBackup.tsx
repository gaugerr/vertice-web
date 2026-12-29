import { useEffect, useRef, useState } from 'react';
import {
  BACKUP_LIMIT,
  createBackup,
  readBackup,
} from '../../../../previews/controle-financeiro/finance-backup.mjs';
import type { FinanceState } from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { changesBetween, financeRows } from '../../../../shared/workspaces/mapping.mjs';
import { errorMessage } from '../../../shared/lib/errors';
import type { FinanceCommands, FinanceSnapshot } from '../bridge';
import { FinanceDialog } from './FinanceDialog';

// Teto seguro de alterações numa única operação de sincronização: acima disso o servidor pode estourar
// o tempo (statement_timeout, 8 s) antes do limite formal de 5.000. Medido em container: ~2.000
// alterações em 2,5 s. Depende da migration 20261229120000 aplicada antes de publicar o app.
const SYNC_LIMIT = 2000;

type Commands = Pick<FinanceCommands, 'restore' | 'previousBackup' | 'notify'>;

function download(name: string, raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Backup do Financeiro: exporta o estado do snapshot e restaura um arquivo pelo único store (via comando).
// O formato (v1), a validação e a cópia anterior à restauração são os de `finance-backup.mjs` e do store.
export function FinanceBackup({
  snapshot,
  commands,
  todayIso,
}: {
  snapshot: FinanceSnapshot | null;
  commands: Commands;
  todayIso: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState<{
    imported: FinanceState;
    notes: string[];
    changes: number;
  } | null>(null);
  const [hasPrevious, setHasPrevious] = useState(false);
  const ready = Boolean(snapshot);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    commands
      .previousBackup()
      .then((previous) => live && setHasPrevious(Boolean(previous)))
      // Sem armazenamento legível, a tela de recuperação do app antigo é quem avisa.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ready, commands]);

  function exportFile() {
    if (!snapshot) return;
    try {
      download(`vertice-financeiro-${todayIso}.json`, createBackup(snapshot.state));
      setStatus('Backup exportado. Guarde o arquivo em um lugar seguro.');
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }
  async function chooseFile(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > BACKUP_LIMIT) throw new Error('Use um backup de até 5 MB.');
      const notes: string[] = [];
      const imported = readBackup(await file.text(), notes);
      // Quantas alterações a restauração vai enviar ao servidor: só as linhas que mudam em relação ao atual.
      const changes = changesBetween(
        financeRows(snapshot?.state ?? imported),
        financeRows(imported),
      ).length;
      setPending({ imported, notes, changes });
      setStatus('Confira o conteúdo e confirme a restauração.');
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }
  async function exportPrevious() {
    try {
      const previous = await commands.previousBackup();
      if (!previous) throw new Error('Não há cópia anterior disponível.');
      download('vertice-financeiro-antes-da-restauracao.json', createBackup(previous));
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }
  return (
    <section className="panel">
      <h2>Backup do financeiro</h2>
      <p className="panel-subtitle">
        Guarde um arquivo ou restaure um backup. As listas de compras têm backup separado.
      </p>
      <div className="backup-actions">
        <button type="button" className="secondary" disabled={!ready} onClick={exportFile}>
          Exportar backup
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!ready}
          onClick={() => {
            // Escolher o mesmo arquivo de novo também deve disparar a leitura.
            if (input.current) input.current.value = '';
            input.current?.click();
          }}
        >
          Restaurar backup
        </button>
        {hasPrevious && (
          <button type="button" className="text-button" onClick={() => void exportPrevious()}>
            Baixar cópia anterior à restauração
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => void chooseFile(event.target.files?.[0])}
      />
      <p role="status" className="muted">
        {status}
      </p>
      {pending && (
        <FinanceDialog
          title="Restaurar backup financeiro"
          submitLabel="Restaurar backup"
          submitDisabled={pending.changes > SYNC_LIMIT}
          onClose={() => setPending(null)}
          onSave={async () => {
            await commands.restore(pending.imported);
            setStatus('Backup restaurado. A cópia anterior está disponível para download.');
            setHasPrevious(true);
            commands.notify('Backup restaurado. Acompanhe o envio na sincronização.');
          }}
        >
          <p>
            O arquivo contém <strong>{pending.imported.entries.length} lançamentos</strong>,{' '}
            <strong>{pending.imported.fixedAccounts?.length ?? 0} contas fixas</strong> e{' '}
            <strong>{pending.imported.goals?.length ?? 0} metas</strong>.
          </p>
          {pending.changes > SYNC_LIMIT && (
            <p role="alert">
              Este backup altera {pending.changes} registros e é grande demais para ser restaurado
              de uma vez (o limite seguro é {SYNC_LIMIT}). Nada foi alterado. Use um backup com
              menos registros.
            </p>
          )}
          {pending.notes.map((note) => (
            <p className="muted" key={note}>
              {note}
            </p>
          ))}
          <p>
            Ao confirmar, o financeiro do espaço ativo será substituído. Uma cópia dos dados atuais
            será guardada antes da troca. As listas de compras permanecem separadas.
          </p>
        </FinanceDialog>
      )}
    </section>
  );
}
