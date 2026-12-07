import { createBrowserRouter } from 'react-router-dom';
import Root from './Root';
import ListsPage from '../features/shopping-lists/pages/ListsPage';
import CategoriesPage from '../features/categories/pages/CategoriesPage';
import ItemsPage from '../features/items/pages/ItemsPage';
import { Missing } from '../shared/ui/Feedback';

import { RouteError } from '../shared/ui/RouteError';
import { workspaceConfig } from '../access/config';

export const router = createBrowserRouter([
  {
    path: '/login',
    lazy: async () => ({ Component: (await import('../access/LoginPage')).default }),
  },
  {
    path: '/auth/callback',
    lazy: async () => ({ Component: (await import('../access/CallbackPage')).default }),
  },
  {
    path: '/privacy',
    lazy: async () => ({ Component: (await import('../access/PrivacyPage')).default }),
  },
  {
    path: '/admin',
    lazy: async () => ({ Component: (await import('../access/AdminPage')).default }),
  },
  {
    path: '/',
    Component: Root,
    errorElement: <RouteError />,
    children: [
      { index: true, Component: ListsPage },
      { path: 'lists/:listId', Component: CategoriesPage },
      { path: 'lists/:listId/categories/:id', Component: ItemsPage },
      {
        // Com espaços ligados, /financeiro (e /financeiro/<tela>) é o Financeiro; o guia de planilhas
        // fica em /planilhas. Uma só rota, para trocar de tela sem remontar.
        path: 'financeiro/*',
        lazy: async () => ({
          Component: (
            await (workspaceConfig.enabled
              ? import('../features/finance/pages/FinanceApp')
              : import('../features/finance/pages/FinancePage'))
          ).default,
        }),
      },
      {
        path: 'espaco',
        lazy: async () => ({
          Component: (await import('../features/workspace/pages/SharedSpacePage')).default,
        }),
      },
      {
        path: 'planilhas',
        lazy: async () => ({
          Component: (await import('../features/finance/pages/FinancePage')).default,
        }),
      },
      {
        path: 'settings',
        lazy: async () => ({
          Component: (await import('../features/settings/pages/SettingsPage')).default,
        }),
      },
      { path: '*', element: <Missing label="Esta página não foi encontrada." /> },
    ],
  },
]);
