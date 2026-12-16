import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { errorMessage } from '../../../shared/lib/errors';
import { Icon } from './Panel';

// Diálogo com a mesma estrutura e classes dos diálogos do Financeiro (.dialog-heading, .form-fields,
// .dialog-actions), para manter a identidade visual. Com `onSave` é um formulário (`onSave` rejeita com a
// mensagem de erro); sem ele, é só informativo (ex.: histórico de aportes).
export function FinanceDialog({
  id = 'finance-react-dialog',
  title,
  onClose,
  onSave,
  submitLabel = 'Salvar',
  submitDisabled = false,
  kind,
  children,
}: {
  id?: string;
  title: string;
  onClose: () => void;
  onSave?: (data: FormData) => Promise<void>;
  submitLabel?: string;
  submitDisabled?: boolean;
  // Vai para `data-kind` do formulário (o CSS do formulário de lançamento depende dele).
  kind?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !onSave) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await onSave(data);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }
  // Campos obrigatórios vazios: resume quais são e leva o foco ao primeiro (como no app antigo).
  // `validity.valid` não dispara novos eventos `invalid` (ao contrário de `checkValidity()`).
  function invalid(event: FormEvent<HTMLFormElement>) {
    (event.target as HTMLElement).setAttribute('aria-invalid', 'true');
    const form = event.currentTarget;
    queueMicrotask(() => {
      const fields = [...form.elements].filter(
        (el): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
          (el instanceof HTMLInputElement ||
            el instanceof HTMLSelectElement ||
            el instanceof HTMLTextAreaElement) &&
          !el.validity.valid,
      );
      const names = fields.map((f) => f.closest('label')?.firstChild?.textContent?.trim() ?? '');
      setError(`Confira: ${[...new Set(names.filter(Boolean))].join(', ')}.`);
      fields[0]?.focus();
    });
  }
  const heading = (
    <div className="dialog-heading">
      <h2 id={titleId}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
  );
  return (
    <dialog
      id={id}
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      {onSave ? (
        <form
          data-kind={kind}
          onSubmit={(event) => void submit(event)}
          onInvalidCapture={invalid}
          onInput={(event) => (event.target as HTMLElement).removeAttribute('aria-invalid')}
          aria-busy={busy || undefined}
        >
          {heading}
          <div className="form-fields">{children}</div>
          <p className="error" role="alert">
            {error}
          </p>
          <div className="dialog-actions">
            <button type="button" className="secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="primary" disabled={busy || submitDisabled}>
              {busy ? 'Salvando…' : submitLabel}
            </button>
          </div>
        </form>
      ) : (
        <>
          {heading}
          {children}
        </>
      )}
    </dialog>
  );
}
