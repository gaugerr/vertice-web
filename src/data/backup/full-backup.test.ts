import { describe, expect, it } from 'vitest';
import { encodeBackup } from './backup';
import { encodeFullBackup, parseFullBackup } from './full-backup';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { createBackup } from '../../../previews/controle-financeiro/finance-backup.mjs';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { emptyState } from '../../../previews/controle-financeiro/finance-domain.mjs';

const shopping = { lists: [], categories: [], items: [] };
const space = { kind: 'personal', name: 'Pessoal' };

describe('backup completo', () => {
  it('exporta e lê as duas áreas', async () => {
    const finance = { ...emptyState(), revision: 0 };
    const text = await encodeFullBackup({ shopping, finance }, space);
    const read = await parseFullBackup(text);
    expect(read.shopping).toEqual(shopping);
    expect(read.finance).toEqual(finance);
  });

  it('reconhece os arquivos antigos, cada um com a sua área', async () => {
    const onlyShopping = await parseFullBackup(encodeBackup(shopping));
    expect(onlyShopping.finance).toBeUndefined();
    const onlyFinance = await parseFullBackup(createBackup({ ...emptyState(), revision: 0 }));
    expect(onlyFinance.shopping).toBeUndefined();
    expect(onlyFinance.finance).toBeDefined();
  });

  it('não devolve nada se uma das partes for inválida', async () => {
    const good = JSON.parse(
      await encodeFullBackup({ shopping, finance: { ...emptyState(), revision: 0 } }, space),
    );
    await expect(
      parseFullBackup(JSON.stringify({ ...good, finance: { app: 'x' } })),
    ).rejects.toThrow();
    await expect(
      parseFullBackup(JSON.stringify({ ...good, shopping: { lists: 1 } })),
    ).rejects.toThrow();
    await expect(parseFullBackup(JSON.stringify({ ...good, finance: undefined }))).rejects.toThrow(
      'incompleto',
    );
    await expect(parseFullBackup('{"a":1}')).rejects.toThrow('Escolha um backup');
    await expect(parseFullBackup('x'.repeat(10 * 1024 * 1024 + 1))).rejects.toThrow('10 MiB');
  });
});
