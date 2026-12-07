import { encodeBackup, parseBackup, MAX_BACKUP_BYTES } from './backup';
import type { ShoppingSnapshot } from '../../domain/models/shopping';

// Envelope que junta as compras (backup v5) e o Financeiro, cada parte no formato e com o
// validador próprios. O Financeiro é carregado sob demanda para não pesar no chunk inicial.
export const FULL_FORMAT = 'vertice-complete-backup';
export interface FullBackup {
  shopping?: ShoppingSnapshot;
  finance?: unknown;
  notes: string[];
}
const loadFinance = () =>
  // @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
  import('../../../previews/controle-financeiro/finance-backup.mjs') as Promise<{
    createBackup(state: unknown, exportedAt?: string): string;
    readBackup(raw: string, notes?: string[]): unknown;
  }>;

export async function encodeFullBackup(
  parts: { shopping: ShoppingSnapshot; finance: unknown },
  space: { kind: string; name: string },
  exportedAt = new Date().toISOString(),
): Promise<string> {
  const finance = await loadFinance();
  const result = JSON.stringify(
    {
      format: FULL_FORMAT,
      version: 1,
      exportedAt,
      space: { kind: space.kind, name: space.name },
      shopping: JSON.parse(encodeBackup(parts.shopping)),
      finance: JSON.parse(finance.createBackup(parts.finance, exportedAt)),
    },
    null,
    2,
  );
  if (new TextEncoder().encode(result).byteLength > MAX_BACKUP_BYTES)
    throw new Error('Os dados excedem o limite de 10 MiB do backup.');
  return result;
}

// Aceita o envelope completo, o backup v1–v5 das compras e o arquivo do Financeiro.
// Valida tudo antes de devolver: se uma parte for inválida, nada é devolvido.
export async function parseFullBackup(source: string): Promise<FullBackup> {
  if (new TextEncoder().encode(source).byteLength > MAX_BACKUP_BYTES)
    throw new Error('O arquivo excede 10 MiB.');
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(source);
  } catch {
    throw new Error('O arquivo não contém um JSON válido.');
  }
  const notes: string[] = [];
  const readFinance = async (text: string) => (await loadFinance()).readBackup(text, notes);
  if (raw?.format === FULL_FORMAT) {
    if (raw.version !== 1) throw new Error('Versão do backup completo não suportada.');
    if (!raw.shopping || !raw.finance) throw new Error('O backup completo está incompleto.');
    const shopping = parseBackup(JSON.stringify(raw.shopping));
    return { shopping, finance: await readFinance(JSON.stringify(raw.finance)), notes };
  }
  if (raw?.format === 'vertice-backup') return { shopping: parseBackup(source), notes };
  if (raw?.app === 'vertice-finance-preview') return { finance: await readFinance(source), notes };
  throw new Error('Escolha um backup do Vértice.');
}
