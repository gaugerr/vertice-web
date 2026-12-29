import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  createBackup,
  readBackup,
} from '../../../../previews/controle-financeiro/finance-backup.mjs';
import {
  emptyState,
  type FinanceState,
} from '../../../../previews/controle-financeiro/finance-domain.mjs';
import { saveLedgerEntry } from '../../../../previews/controle-financeiro/finance-ledger.mjs';
import { FinanceBackup } from './FinanceBackup';

// jsdom ainda não tem Blob.text() (os navegadores têm).
Blob.prototype.text ??= function (this: Blob) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(this);
  });
};
const TODAY = '2026-11-15';
const entry = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  type: 'expense',
  date: '2026-11-10',
  amount: 12345,
  categoryId: 'D01',
  paymentMethodId: 'P2',
  paid: true,
  observation: '',
  ...over,
});
function fixture(): FinanceState {
  const s = emptyState();
  s.revision = 7;
  saveLedgerEntry(s, entry('a', 'Aluguel <b>'));
  saveLedgerEntry(s, entry('b', 'Salário', { type: 'income', categoryId: 'R01', amount: 500000 }));
  return s;
}

// jsdom não baixa arquivos: guarda o nome e o conteúdo do que seria baixado.
let downloads: { name: string; text: Promise<string> }[] = [];
beforeEach(() => {
  downloads = [];
  let blob: Blob;
  URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), 'blob:teste'));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ name: this.download, text: blob.text() });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup({
  state = fixture() as FinanceState | null,
  previous = null as FinanceState | null,
} = {}) {
  const commands = {
    restore: vi.fn<(imported: FinanceState) => Promise<void>>(async () => {}),
    previousBackup: vi.fn(async () => previous),
    notify: vi.fn(),
  };
  render(
    <FinanceBackup
      snapshot={state && { state, month: '2026-11' }}
      commands={commands}
      todayIso={TODAY}
    />,
  );
  return commands;
}
const fileInput = () => document.querySelector<HTMLInputElement>('input[type=file]')!;
const choose = async (content: string | File) => {
  const file =
    typeof content === 'string'
      ? Object.assign(new File([content], 'backup.json', { type: 'application/json' }), {
          // Lê na hora: com FileReader a leitura termina depois do teste.
          text: async () => content,
        })
      : content;
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
};
const status = () => screen.getByRole('status').textContent;
const dialog = () => document.querySelector<HTMLElement>('#finance-react-dialog');

describe('exportar', () => {
  it('baixa o estado em backup v1, com o nome do dia, e o arquivo volta a ser lido sem perdas', async () => {
    const state = fixture();
    setup({ state });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar backup' }));
    expect(downloads.map((d) => d.name)).toEqual(['vertice-financeiro-2026-11-15.json']);
    const raw = await downloads[0].text;
    expect(JSON.parse(raw)).toMatchObject({ app: 'vertice-finance-preview', formatVersion: 1 });
    expect(readBackup(raw)).toEqual(state);
    expect(status()).toBe('Backup exportado. Guarde o arquivo em um lugar seguro.');
  });

  it('sem o financeiro carregado, os botões ficam desativados', () => {
    setup({ state: null });
    expect(
      (screen.getByRole('button', { name: 'Exportar backup' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Restaurar backup' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('estado inválido não vira arquivo: mostra o erro no painel', () => {
    const broken = fixture();
    broken.entries[0].categoryId = 'inexistente';
    setup({ state: broken });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar backup' }));
    expect(downloads).toHaveLength(0);
    expect(status()).not.toBe('');
  });
});

describe('restaurar', () => {
  it('mostra o que o arquivo contém, restaura só ao confirmar e avisa o resultado', async () => {
    const commands = setup();
    const backup = fixture();
    backup.revision = 99;
    await choose(createBackup(backup));
    expect(status()).toBe('Confira o conteúdo e confirme a restauração.');
    const confirm = dialog()!;
    expect(
      within(confirm).getByRole('heading', { name: 'Restaurar backup financeiro' }),
    ).toBeTruthy();
    expect(confirm.textContent).toContain('2 lançamentos');
    expect(confirm.textContent).toContain('0 contas fixas');
    expect(commands.restore).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Restaurar backup' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(commands.restore).toHaveBeenCalledOnce();
    expect(commands.restore.mock.calls[0][0]).toEqual(backup);
    expect(status()).toBe('Backup restaurado. A cópia anterior está disponível para download.');
    expect(commands.notify).toHaveBeenCalledWith(
      'Backup restaurado. Acompanhe o envio na sincronização.',
    );
    expect(
      screen.getByRole('button', { name: 'Baixar cópia anterior à restauração' }),
    ).toBeTruthy();
  });

  it('cancelar não restaura nada e mantém o aviso de conferência', async () => {
    const commands = setup();
    await choose(createBackup(fixture()));
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(commands.restore).not.toHaveBeenCalled();
    expect(status()).toBe('Confira o conteúdo e confirme a restauração.');
    expect(screen.queryByRole('button', { name: /cópia anterior/ })).toBeNull();
  });

  it('backup que altera registros demais é recusado antes de confirmar, sem chamar a restauração', async () => {
    const commands = setup({ state: emptyState() });
    const big = emptyState();
    big.revision = 1;
    // Lançamento pago ocupa 2 linhas na sincronização: 600 passam do limite seguro de 1.000.
    for (let i = 0; i < 600; i++) saveLedgerEntry(big, entry(`e${i}`, `Gasto ${i}`));
    await choose(createBackup(big));
    const confirm = dialog()!;
    expect(within(confirm).getByText(/grande demais/)).toBeTruthy();
    const submit = within(confirm).getByRole('button', {
      name: 'Restaurar backup',
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(submit);
    expect(commands.restore).not.toHaveBeenCalled();
  });

  it('sem o espaço carregado, o backup grande também é recusado', async () => {
    setup({ state: null });
    const big = emptyState();
    big.revision = 1;
    for (let i = 0; i < 600; i++) saveLedgerEntry(big, entry(`e${i}`, `Gasto ${i}`));
    await choose(createBackup(big));
    expect(within(dialog()!).getByText(/grande demais/)).toBeTruthy();
  });

  it('falha ao restaurar fica no diálogo, que continua aberto, sem avisar sucesso', async () => {
    const commands = setup();
    commands.restore.mockRejectedValueOnce(
      new Error('Este registro foi alterado em outro aparelho.'),
    );
    await choose(createBackup(fixture()));
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Restaurar backup' }));
    await waitFor(() =>
      expect(within(dialog()!).getByRole('alert').textContent).toBe(
        'Este registro foi alterado em outro aparelho.',
      ),
    );
    expect(commands.notify).not.toHaveBeenCalled();
    expect(status()).toBe('Confira o conteúdo e confirme a restauração.');
    // Tentar de novo funciona.
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Restaurar backup' }));
    await waitFor(() => expect(dialog()).toBeNull());
    expect(commands.restore).toHaveBeenCalledTimes(2);
  });

  it('backup antigo com cartão é aceito e as notas da conversão aparecem na confirmação', async () => {
    setup();
    const file = JSON.parse(createBackup(fixture()));
    Object.assign(file.state.entries[0], { cardId: 'c', purchaseDate: '2026-11-01' });
    await choose(JSON.stringify(file));
    expect(dialog()!.textContent).toContain('1 compra(s) de cartão viraram despesas comuns.');
  });

  it.each([
    ['texto que não é JSON', '{bad', 'O arquivo não é um backup JSON válido.'],
    [
      'arquivo de outro app',
      JSON.stringify({ app: 'outro', formatVersion: 1, state: {} }),
      'Escolha um backup do financeiro do Vértice.',
    ],
    [
      'versão incompatível',
      JSON.stringify({ ...JSON.parse(createBackup(fixture())), formatVersion: 2 }),
      'Escolha um backup do financeiro do Vértice.',
    ],
    ['chave perigosa', '{"__proto__":{"polluted":true}}', 'O arquivo não é um backup JSON válido.'],
  ])('recusa %s e não abre a confirmação', async (_name, content, message) => {
    const commands = setup();
    await choose(content);
    expect(status()).toBe(message);
    expect(dialog()).toBeNull();
    expect(commands.restore).not.toHaveBeenCalled();
  });

  it('recusa backup com referência quebrada ou identificador inválido', async () => {
    const commands = setup();
    for (const mutate of [
      (f: { state: FinanceState }) => (f.state.entries[0].categoryId = 'inexistente'),
      (f: { state: FinanceState }) => (f.state.entries[0].id = 'id com espaço'),
    ]) {
      const file = JSON.parse(createBackup(fixture()));
      mutate(file);
      await choose(JSON.stringify(file));
      expect(status()).not.toBe('Confira o conteúdo e confirme a restauração.');
      expect(status()).not.toBe('');
      expect(dialog()).toBeNull();
    }
    expect(commands.restore).not.toHaveBeenCalled();
  });

  it('recusa arquivo acima de 5 MB antes de lê-lo', async () => {
    const commands = setup();
    const big = new File(['{}'], 'grande.json');
    Object.defineProperty(big, 'size', { value: 5 * 1024 * 1024 + 1 });
    const text = vi.spyOn(big, 'text');
    await choose(big);
    expect(status()).toBe('Use um backup de até 5 MB.');
    expect(text).not.toHaveBeenCalled();
    expect(commands.restore).not.toHaveBeenCalled();
  });
});

describe('cópia anterior à restauração', () => {
  it('só aparece se existir, e baixa o estado guardado em formato de backup', async () => {
    const previous = fixture();
    const commands = setup({ previous });
    const button = await screen.findByRole('button', {
      name: 'Baixar cópia anterior à restauração',
    });
    fireEvent.click(button);
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0].name).toBe('vertice-financeiro-antes-da-restauracao.json');
    expect(readBackup(await downloads[0].text)).toEqual(previous);
    expect(commands.previousBackup).toHaveBeenCalled();
  });

  it('sem cópia guardada, o botão não existe', async () => {
    const commands = setup();
    await waitFor(() => expect(commands.previousBackup).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /cópia anterior/ })).toBeNull();
  });
});
