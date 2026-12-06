import publicKey from './license-public-key.json';
export const accessConfig = {
  enforced: import.meta.env.VITE_ACCESS_MODE === 'enforced',
  url: (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/$/, ''),
  key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
  publicKey,
};
// Espaços sincronizados (compras e financeiro). Desligado por padrão: exige a chave pública de
// assinatura dos espaços e a Edge Function `workspaces` publicada para esta origem.
const workspaceKey = (() => {
  try {
    return JSON.parse(import.meta.env.VITE_WORKSPACE_PUBLIC_JWK ?? 'null') as {
      kty?: string;
      d?: string;
    } | null;
  } catch {
    return null;
  }
})();
export const workspaceConfig = {
  enabled:
    accessConfig.enforced &&
    import.meta.env.VITE_WORKSPACES === '1' &&
    workspaceKey?.kty === 'EC' &&
    !workspaceKey.d,
  endpoint: `${accessConfig.url}/functions/v1/workspaces`,
  publicKey: workspaceKey,
};
export const accessConfigured = Boolean(accessConfig.url && accessConfig.key && 'x' in publicKey);
export const accessNamespace = `vertice:access:${accessConfig.url || 'unconfigured'}`;
