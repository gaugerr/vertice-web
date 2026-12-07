import { useRef, useState, type ChangeEvent } from 'react';
import { Download, FileJson, Upload } from 'lucide-react';
import { useRepository, useWorkspace } from '../../../app/repository-context';
import {
  downloadBackup,
  encodeBackup,
  MAX_BACKUP_BYTES,
  parseBackup,
} from '../../../data/backup/backup';
import {
  encodeFullBackup,
  parseFullBackup,
  type FullBackup,
} from '../../../data/backup/full-backup';
import type { ShoppingSnapshot } from '../../../domain/models/shopping';
import { useMutation } from '../../../shared/hooks/useMutation';
import { errorMessage } from '../../../shared/lib/errors';
import { useUnsavedChanges } from '../../../shared/lib/drafts';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { ErrorMessage } from '../../../shared/ui/Feedback';

export function BackupPanel() {
  const repository = useRepository();
  const workspace = useWorkspace();
  const space = workspace?.spaces().find((s) => s.id === workspace.spaceId);
  // Restaurar sobrescreve também o que os outros participantes veem: só o titular.
  const canRestore =
    !workspace || (!!space?.writable && (space.kind === 'personal' || space.role === 'owner'));
  const [full, setFull] = useState<FullBackup | null>(null);
  const [snapshot, setSnapshot] = useState<ShoppingSnapshot | null>(null);
  const [filename, setFilename] = useState('');
  const [fileError, setFileError] = useState('');
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const mutation = useMutation();
  useUnsavedChanges(snapshot !== null || full !== null);
  async function exportFile() {
    const result = await mutation.run(async () =>
      downloadBackup(
        workspace
          ? await encodeFullBackup(
              {
                shopping: await repository.exportSnapshot(),
                finance: await workspace.financeState(),
              },
              { kind: space?.kind ?? 'personal', name: space?.name ?? '' },
            )
          : encodeBackup(await repository.exportSnapshot()),
      ),
    );
    if (result.ok) setMessage('Backup exportado. Guarde o arquivo em um lugar seguro.');
  }
  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileError('');
    setMessage('');
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('O arquivo excede 10 MiB.');
      setFilename(file.name);
      if (workspace) {
        if (!canRestore) throw new Error('Só o titular do espaço pode restaurar um backup.');
        const parsed = await parseFullBackup(await file.text());
        setFull(parsed);
        setSnapshot(parsed.shopping ?? null);
      } else setSnapshot(parseBackup(await file.text()));
    } catch (error) {
      setFileError(errorMessage(error));
    }
  }
  function close() {
    setSnapshot(null);
    setFull(null);
  }
  async function restore() {
    if (!snapshot && full?.finance === undefined) return;
    const result = await mutation.run(async () => {
      // Financeiro primeiro: ele guarda a cópia de segurança antes de substituir.
      if (full?.finance !== undefined) await workspace?.restoreFinance(full.finance);
      if (snapshot) await repository.replaceSnapshot(snapshot);
    });
    if (result.ok) {
      setSnapshot(null);
      setFull(null);
      setMessage('Backup restaurado.');
    }
  }
  return (
    <section className="settings-card">
      <div className="settings-icon">
        <FileJson size={24} aria-hidden="true" />
      </div>
      <h2>Seus dados, com você</h2>
      <p>
        {workspace
          ? 'Salve uma cópia completa deste espaço: compras e Financeiro. Backups só das compras ou só do Financeiro também podem ser importados.'
          : 'Salve uma cópia das suas compras. Você também pode importar um backup da versão anterior do Vértice.'}
      </p>
      <div className="backup-actions">
        <Button disabled={mutation.pending} onClick={exportFile}>
          <Download size={18} aria-hidden="true" />
          Exportar backup
        </Button>
        <Button
          variant="secondary"
          disabled={mutation.pending}
          onClick={() => input.current?.click()}
        >
          <Upload size={18} aria-hidden="true" />
          Importar backup
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        aria-label="Arquivo de backup"
        className="sr-only"
        onChange={readFile}
      />
      <p className="field-help">
        Arquivos JSON de até 10 MiB. Restaurar substitui os dados atuais.
      </p>
      <ErrorMessage message={fileError || mutation.error} />
      {message && (
        <p role="status" className="success-message">
          {message}
        </p>
      )}
      {(snapshot || full?.finance !== undefined) && (
        <Dialog title="Restaurar backup?" onClose={close} busy={mutation.pending}>
          <p className="backup-filename">{filename}</p>
          <div className="backup-summary">
            {snapshot && (
              <>
                <span>
                  <strong>{snapshot.lists.length}</strong> listas
                </span>
                <span>
                  <strong>{snapshot.categories.length}</strong> categorias
                </span>
                <span>
                  <strong>{snapshot.items.length}</strong> itens
                </span>
              </>
            )}
            {full?.finance !== undefined && (
              <span>
                <strong>{(full.finance as { entries?: unknown[] }).entries?.length ?? 0}</strong>{' '}
                lançamentos do Financeiro
              </span>
            )}
          </div>
          {space?.kind === 'shared' && (
            <p>Este é um espaço compartilhado: a restauração vale para todos os participantes.</p>
          )}
          <p>
            Todos os dados atuais serão substituídos. Exporte um backup antes se quiser mantê-los.
          </p>
          <ErrorMessage message={mutation.error} />
          <div className="dialog-actions">
            <Button variant="secondary" disabled={mutation.pending} onClick={close}>
              Cancelar
            </Button>
            <Button disabled={mutation.pending} onClick={restore}>
              {mutation.pending ? 'Restaurando…' : 'Substituir e restaurar'}
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
