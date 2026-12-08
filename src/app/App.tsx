import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useBlocker, useLocation, useNavigation } from 'react-router-dom';
import {
  ArrowUpRight,
  FileSpreadsheet,
  HardDrive,
  Menu,
  Settings2,
  ShoppingBasket,
  Sheet,
  Users,
} from 'lucide-react';
import { PwaStatus } from '../pwa/components/PwaStatus';
import { InstallButton } from '../pwa/components/InstallButton';
import { hasUnsavedChanges } from '../shared/lib/drafts';
import { hasPendingWrites } from '../data/database/writes';
import { ComparisonProvider } from '../features/comparator/components/ComparisonProvider';
import { Brand } from '../shared/ui/Brand';
import { useWorkspace } from './repository-context';
import { WorkspaceStatus } from '../access/WorkspaceStatus';
import { AppMenu } from './AppMenu';

export default function App() {
  const location = useLocation();
  const workspace = useWorkspace();
  const navigation = useNavigation();
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  const blocker = useBlocker(() => hasUnsavedChanges() || hasPendingWrites());
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (
        !hasPendingWrites() &&
        window.confirm('Descartar as alterações não salvas e sair desta tela?')
      )
        blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => {
    const prevent = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges() || hasPendingWrites()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return (
    <ComparisonProvider>
      <a href="#main" className="skip-link">
        Pular para o conteúdo
      </a>
      <PwaStatus />
      <header className={workspace ? 'site-header has-drawer' : 'site-header'}>
        <div className="header-inner">
          {workspace && (
            <button
              type="button"
              className="menu-button"
              aria-label="Abrir menu"
              aria-expanded={menu}
              aria-controls="app-menu"
              onClick={() => setMenu(true)}
            >
              <Menu size={22} aria-hidden="true" />
            </button>
          )}
          <Link to="/" className="brand" aria-label="Vértice, minhas listas">
            <Brand />
          </Link>
          <nav aria-label="Navegação principal">
            <NavLink to="/" end aria-label="Minhas listas">
              <ShoppingBasket size={17} aria-hidden="true" />
              <span className="nav-lists-label">Minhas listas</span>
            </NavLink>
            <NavLink to="/financeiro" aria-label="Financeiro">
              <Sheet size={18} aria-hidden="true" />
              <span className="nav-finance-label">Financeiro</span>
            </NavLink>
            {workspace && (
              <NavLink to="/planilhas" aria-label="Planilhas">
                <FileSpreadsheet size={18} aria-hidden="true" />
                <span className="nav-finance-label">Planilhas</span>
              </NavLink>
            )}
            {workspace && (
              <NavLink to="/espaco" aria-label="Espaço compartilhado">
                <Users size={18} aria-hidden="true" />
                <span className="nav-space-label">Espaço</span>
              </NavLink>
            )}
            <NavLink to="/settings" aria-label="Dados e aplicativo">
              <Settings2 size={19} aria-hidden="true" />
              <span className="nav-settings-label">Dados e aplicativo</span>
            </NavLink>
          </nav>
          <WorkspaceStatus />
        </div>
      </header>
      {menu && workspace && <AppMenu onClose={closeMenu} />}
      <main id="main" className="main-content" aria-busy={navigation.state === 'loading'}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div>
          <span className="footer-brand">
            <Brand showMark={false} />
          </span>
        </div>
        <div>
          <HardDrive size={14} aria-hidden="true" />
          <span>{workspace ? 'Dados neste aparelho e na sua conta' : 'Dados neste aparelho'}</span>
          <InstallButton />
          <Link to="/settings" aria-label="Abrir configurações">
            <ArrowUpRight size={17} />
          </Link>
        </div>
      </footer>
    </ComparisonProvider>
  );
}
