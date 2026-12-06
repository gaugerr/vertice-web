import { finishAppLoading } from './app-loading.mjs';
import { financeTitles, financeRoute, financeView } from './finance-navigation.mjs';
(() => {
  const menu = document.getElementById('app-menu');
  const toggle = document.getElementById('menu-toggle');
  const frame = document.getElementById('shopping-frame');
  const names = {
    shopping: 'Compras',
    finance: 'Financeiro',
    settings: 'Configurações',
    shared: 'Espaço compartilhado',
  };
  const screens = financeTitles;
  // O botão de novo lançamento fica na barra inferior no mobile e no cabeçalho da página no desktop.
  const compact = matchMedia('(max-width: 640px)');
  const placeNewEntry = () =>
    (compact.matches
      ? document.querySelector('#finance-tabs .nav-new-slot')
      : document.querySelector('#finance-area .page-heading')
    ).append(document.getElementById('new-entry'));
  placeNewEntry();
  compact.addEventListener('change', placeNewEntry);
  const key = 'vertice_navigation_preview_v1';
  let area = 'shopping',
    shoppingScreen = 'Minhas listas',
    financialView = 'overview',
    enteringFinance = false;
  const openMenu = () => {
    applyArea(area, false);
    menu.showModal();
    toggle.setAttribute('aria-expanded', 'true');
  };
  const closeMenu = () => {
    menu.close();
    toggle.setAttribute('aria-expanded', 'false');
  };
  function breadcrumb() {
    for (const b of document.querySelectorAll('.area-switch [data-area]')) {
      const active = b.dataset.area === area;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    document.getElementById('current-screen').textContent =
      area === 'finance'
        ? screens[financialView]
        : area === 'shopping'
          ? shoppingScreen
          : names[area];
    document.title = `${names[area]} · Vértice`;
  }
  // Última área de Compras ou Financeiro, usada pela gaveta enquanto Configurações está aberta.
  let drawerArea = 'shopping';
  function applyArea(next, save = true) {
    if (!Object.hasOwn(names, next)) next = 'shopping';
    area = next;
    document.body.className = 'area-' + next;
    document.getElementById('shopping-area').hidden = next !== 'shopping';
    document.getElementById('finance-area').hidden = next !== 'finance';
    // A gaveta mostra as seções da última área usada (Compras ou Financeiro); Configurações fica sempre.
    if (next === 'shopping' || next === 'finance') drawerArea = next;
    document.querySelectorAll('[data-drawer-area]').forEach((g) => {
      g.hidden = g.dataset.drawerArea !== drawerArea;
    });
    document.getElementById('drawer-area-name').textContent = names[drawerArea];
    document.getElementById('settings-area').hidden = next !== 'settings';
    document.getElementById('shared-area').hidden = next !== 'shared';
    // A barra inferior é só do financeiro; em Configurações ela sumiria junto com a área.
    document.getElementById('finance-tabs').hidden = next !== 'finance';
    if (next === 'settings')
      document.querySelectorAll('#finance-tabs [data-view]').forEach((b) => {
        b.classList.remove('active');
        b.removeAttribute('aria-current');
      });
    breadcrumb();
    requestAnimationFrame(resizeShoppingFrame);
    if (save) {
      try {
        localStorage.setItem(key, JSON.stringify({ area, financialView }));
      } catch {
        /* The navigation still works without storage. */
      }
    }
  }
  function resizeShoppingFrame() {
    if (area !== 'shopping') return;
    frame.style.minHeight = '0';
    frame.style.height =
      Math.max(100, window.innerHeight - frame.getBoundingClientRect().top) + 'px';
  }
  window.addEventListener('resize', resizeShoppingFrame);
  const frameSizing = new ResizeObserver(resizeShoppingFrame);
  for (const node of [
    document.querySelector('header'),
    document.querySelector('.area-strip'),
    document.querySelector('#workspace-message'),
  ])
    if (node) frameSizing.observe(node);
  function navigate(next, destination) {
    applyArea(next);
    const hash =
      next === 'finance'
        ? 'financeiro/' + financeRoute(financialView)
        : next === 'settings'
          ? 'configuracoes'
          : next === 'shared'
            ? 'espaco'
            : 'compras';
    if (location.hash !== '#' + hash) history.pushState({ area: next }, '', '#' + hash);
    if (destination)
      frame.contentWindow.postMessage(
        { type: 'vertice:shopping-navigate', path: destination },
        location.origin,
      );
    closeMenu();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (next === 'shopping') frame.focus();
    else document.getElementById('main').focus({ preventScroll: true });
  }
  function readLocation() {
    const [part, ...segments] = location.hash.slice(1).split('/');
    const targetView = financeView(segments.join('/'));
    if (part === 'financeiro' && targetView) {
      financialView = targetView;
      window.dispatchEvent(
        new CustomEvent('vertice:finance-navigate', { detail: { view: financialView } }),
      );
    }
    applyArea(
      part === 'financeiro'
        ? 'finance'
        : part === 'configuracoes'
          ? 'settings'
          : part === 'espaco'
            ? 'shared'
            : 'shopping',
    );
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-settings-section]');
    if (b) {
      navigate('settings');
      document.getElementById(b.dataset.settingsSection)?.scrollIntoView({ behavior: 'smooth' });
    }
    if (e.target.closest('[data-shared-area]')) navigate('shared');
  });
  document.getElementById('finance-tabs').addEventListener('click', (e) => {
    if (e.target.closest('[data-view]') && area !== 'finance') {
      enteringFinance = true;
      applyArea('finance');
    }
  });
  toggle.addEventListener('click', openMenu);
  document.querySelector('.area-switch').addEventListener('click', (e) => {
    const b = e.target.closest('[data-area]');
    if (b) navigate(b.dataset.area);
  });
  document.getElementById('menu-close').addEventListener('click', closeMenu);
  // Único acesso às configurações quando a barra de seções está oculta (espaço bloqueado).
  document.getElementById('menu-settings').addEventListener('click', () => navigate('settings'));
  // Itens da gaveta de Compras: a tela de compras recebe o caminho pelo iframe.
  document.querySelectorAll('[data-shopping-path]').forEach((b) =>
    b.addEventListener('click', () =>
      // O carimbo de tempo faz a URL mudar a cada toque, mesmo na mesma aba.
      navigate(
        'shopping',
        b.dataset.shoppingPath.includes('status=')
          ? `${b.dataset.shoppingPath}&t=${Date.now()}`
          : b.dataset.shoppingPath,
      ),
    ),
  );
  // Itens da gaveta que levam a uma tela do financeiro (Orçamentos, Contas, Patrimônio etc.).
  document.querySelectorAll('[data-drawer-view]').forEach((b) =>
    b.addEventListener('click', () => {
      closeMenu();
      financialView = b.dataset.drawerView;
      enteringFinance = true;
      navigate('finance');
      window.dispatchEvent(
        new CustomEvent('vertice:finance-navigate', { detail: { view: financialView } }),
      );
    }),
  );
  // Categorias e formas abrem o diálogo de cadastro; a gaveta fecha antes, para não empilhar.
  document
    .querySelectorAll('#app-menu [data-catalog]')
    .forEach((b) => b.addEventListener('click', closeMenu));
  menu.addEventListener('close', () => toggle.setAttribute('aria-expanded', 'false'));
  menu.addEventListener('click', (e) => {
    if (e.target === menu) closeMenu();
  });
  window.addEventListener('vertice:finance-view', (e) => {
    const changed = financialView !== e.detail.view;
    financialView = e.detail.view;
    breadcrumb();
    if (area === 'finance') {
      try {
        localStorage.setItem(key, JSON.stringify({ area, financialView }));
      } catch {
        /* Optional state. */
      }
      if (changed || enteringFinance)
        history.pushState({ area }, '', '#financeiro/' + financeRoute(financialView));
      enteringFinance = false;
    }
  });
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
    if (e.data?.type === 'vertice:shopping-route' && typeof e.data.label === 'string') {
      shoppingScreen = e.data.label;
      breadcrumb();
    }
  });
  window.addEventListener('popstate', readLocation);
  window.addEventListener('hashchange', readLocation);
  document.getElementById('main').tabIndex = -1;
  if (location.hash) readLocation();
  else {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && Object.hasOwn(names, saved.area)) {
        area = saved.area;
        if (Object.hasOwn(screens, saved.financialView)) {
          financialView = saved.financialView;
          window.dispatchEvent(
            new CustomEvent('vertice:finance-navigate', { detail: { view: financialView } }),
          );
        }
      }
    } catch {
      /* First visit. */
    }
    applyArea(area, false);
  }
})();

// Bind navigation before waiting for authentication, IndexedDB or network bootstrap.
// A slow staging session must never leave the header and drawer inert.
void import('./finance-boot.mjs')
  .then(() => {
    // workspace-ui.mjs has completed the single session bootstrap by this point.
    // Do not initialize auth a second time: the iframe must reuse that session.
    if (document.documentElement.dataset.workspaceAuthenticated === 'true') {
      const frame = document.getElementById('shopping-frame');
      frame.src = frame.dataset.src;
    }
  })
  .catch((error) => {
    // Sem o app, o esqueleto não pode ficar para sempre: libera a tela e mostra o erro.
    finishAppLoading();
    const message = document.getElementById('workspace-message');
    if (message) message.textContent = error?.message || 'Não foi possível iniciar o espaço.';
  });

document.documentElement.dataset.workspaceReady = 'true';
