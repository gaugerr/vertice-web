import { accessConfig, workspaceConfig } from './config';
export interface InvitePreview {
  name: string;
  owner: string;
  email: string;
}
export const INVITE_TOKEN = /^[a-f0-9]{64}$/;
// Guardado ao tocar em "Entrar com o Google": depois do login, aquele convite entra sem pedir de novo.
export const AUTO_ACCEPT_KEY = 'vertice:invite:auto';
export function autoAcceptPending(): boolean {
  const token = new URLSearchParams(window.location.search).get('convite');
  return Boolean(token) && sessionStorage.getItem(AUTO_ACCEPT_KEY) === token;
}
// Convite visto antes do login: o servidor só aceita este pedido sem sessão.
export async function previewInvite(token: string, signal?: AbortSignal): Promise<InvitePreview> {
  const response = await fetch(workspaceConfig.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: accessConfig.key },
    body: JSON.stringify({ action: 'preview_invite', input: { token } }),
    signal,
  });
  const body = (await response.json().catch(() => ({}))) as Partial<InvitePreview> & {
    error?: string;
  };
  if (!response.ok) throw new Error(body.error ?? 'Não foi possível abrir o convite.');
  return body as InvitePreview;
}
