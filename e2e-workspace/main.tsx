// Verificação de interface: o app principal com espaços, sobre o transporte demo (sem Supabase).
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
// @ts-expect-error Módulo compartilhado em JavaScript, sem declaração de tipos.
import { DemoTransport, DEMO_ACTORS } from '../shared/workspaces/demo.mjs';
import App from '../src/app/App';
import { RepositoryProvider, WorkspaceContext } from '../src/app/repository-context';
import { openAccountWorkspace, type AccountWorkspace } from '../src/access/workspace';
import ListsPage from '../src/features/shopping-lists/pages/ListsPage';
import FinanceApp from '../src/features/finance/pages/FinanceApp';
import SharedSpacePage from '../src/features/workspace/pages/SharedSpacePage';
import SettingsPage from '../src/features/settings/pages/SettingsPage';
import '../src/styles/globals.css';

function Shell({ workspace }: { workspace: AccountWorkspace }) {
  return (
    <WorkspaceContext.Provider value={workspace}>
      <RepositoryProvider value={workspace.repository} scope="harness">
        <App />
      </RepositoryProvider>
    </WorkspaceContext.Provider>
  );
}

function Harness() {
  const [workspace, setWorkspace] = useState<AccountWorkspace | null>(null);
  const [router, setRouter] = useState<ReturnType<typeof createBrowserRouter> | null>(null);
  useEffect(() => {
    const actor = DEMO_ACTORS[0];
    openAccountWorkspace(
      { uid: actor.uid, email: actor.email },
      new DemoTransport(actor, { name: 'layout' }),
    ).then((opened) => {
      setWorkspace(opened);
      setRouter(
        createBrowserRouter([
          {
            path: '/',
            element: <Shell workspace={opened} />,
            children: [
              { index: true, Component: ListsPage },
              { path: 'financeiro/*', Component: FinanceApp },
              { path: 'espaco', Component: SharedSpacePage },
              { path: 'settings', Component: SettingsPage },
            ],
          },
        ]),
      );
    });
  }, []);
  return workspace && router ? <RouterProvider router={router} /> : null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
