import { StrictMode } from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../../../../shared/workspaces/demo.mjs';
import { WorkspaceClientContext } from '../../../app/repository-context';
import { openAccountWorkspace, type AccountWorkspace } from '../../../access/workspace';
import FinanceApp from './FinanceApp';

// jsdom não implementa matchMedia.
window.matchMedia ??= (() => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia;
let workspace: AccountWorkspace | undefined;
afterEach(() => {
  cleanup();
  workspace?.close();
});

it('monta o Financeiro da preview sobre o espaço da conta (também em StrictMode) e sai sem erro', async () => {
  const actor = DEMO_ACTORS[0];
  workspace = await openAccountWorkspace(
    { uid: actor.uid, email: actor.email },
    new DemoTransport(actor, { name: 'test-' + crypto.randomUUID() }),
  );
  const { container, unmount } = render(
    <StrictMode>
      <WorkspaceClientContext.Provider value={workspace.client}>
        <FinanceApp />
      </WorkspaceClientContext.Provider>
    </StrictMode>,
  );
  const tabs = container.querySelector<HTMLElement>('#finance-tabs')!;
  await waitFor(() => expect(tabs.classList.contains('loading')).toBe(false), { timeout: 4000 });
  expect(tabs.hidden).toBe(false);
  expect(container.querySelector<HTMLElement>('#finance-area')!.hidden).toBe(false);
  expect(container.querySelector('#content')!.textContent).toContain('Vamos começar');
  unmount();
}, 10000);

it('sem espaço da conta, avisa em vez de montar', () => {
  const { getByRole } = render(<FinanceApp />);
  expect(getByRole('alert').textContent).toContain('Abra sua conta');
});
