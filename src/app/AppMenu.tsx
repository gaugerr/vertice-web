import { useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { Brand } from '../shared/ui/Brand';
import { WorkspaceStatus } from '../access/WorkspaceStatus';
import { useWorkspace } from './repository-context';

const finance = [
  ['/financeiro', 'Resumo', true],
  ['/financeiro/transactions', 'Lançamentos', false],
  ['/financeiro/planning', 'Planejamento', false],
  ['/financeiro/analysis', 'Análises', false],
  ['/financeiro/more/wealth', 'Patrimônio', false],
  ['/financeiro/more/wallets', 'Contas', false],
] as const;

// Gaveta de navegação do celular: um menu só para Compras, Financeiro e o aplicativo.
// Só existe com espaços (o menu do topo do modo antigo já cabe no celular).
export function AppMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  // Ao trocar de tela por um item do menu, a gaveta fecha.
  const first = useRef(pathname);
  useEffect(() => {
    if (pathname !== first.current) onClose();
  }, [pathname, onClose]);
  // Dentro do Financeiro o cadastro abre sobre a tela atual; fora dele, sobre o Resumo.
  const catalog = (kind: string) =>
    navigate(`${pathname.startsWith('/financeiro') ? pathname : '/financeiro'}?cadastro=${kind}`);
  const item = ({ isActive }: { isActive: boolean }) => (isActive ? 'active' : undefined);
  if (!workspace) return null;
  return (
    <dialog
      ref={ref}
      id="app-menu"
      className="app-drawer"
      aria-label="Menu do Vértice"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Toque no fundo escurecido fecha: o alvo é o próprio dialog, não o conteúdo.
      onClick={(event) => event.target === ref.current && onClose()}
    >
      <div className="drawer-head">
        <Brand />
        <button type="button" className="drawer-close" aria-label="Fechar menu" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="drawer-account">
        <small>{workspace.actorEmail}</small>
        <WorkspaceStatus selectOnly />
      </div>
      <nav aria-label="Menu do Vértice" className="drawer-nav">
        <div role="group" aria-labelledby="drawer-shopping" className="drawer-group">
          <p id="drawer-shopping" className="drawer-label">
            Compras
          </p>
          <NavLink to="/" end className={item}>
            Minhas listas
          </NavLink>
        </div>
        <div role="group" aria-labelledby="drawer-finance" className="drawer-group">
          <p id="drawer-finance" className="drawer-label">
            Financeiro
          </p>
          {finance.map(([to, label, end]) => (
            <NavLink key={to} to={to} end={end} className={item}>
              {label}
            </NavLink>
          ))}
        </div>
        <div role="group" aria-labelledby="drawer-catalogs" className="drawer-group">
          <p id="drawer-catalogs" className="drawer-label">
            Cadastros
          </p>
          <button type="button" onClick={() => catalog('categories')}>
            Categorias
          </button>
          <button type="button" onClick={() => catalog('methods')}>
            Formas de pagamento
          </button>
        </div>
        <div role="group" aria-labelledby="drawer-app" className="drawer-group">
          <p id="drawer-app" className="drawer-label">
            Aplicativo
          </p>
          <NavLink to="/planilhas" className={item}>
            Planilhas
          </NavLink>
          <NavLink to="/espaco" className={item}>
            Espaço compartilhado
          </NavLink>
          <NavLink to="/settings" className={item}>
            Dados e aplicativo
          </NavLink>
        </div>
      </nav>
    </dialog>
  );
}
