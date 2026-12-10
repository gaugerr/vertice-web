import { icon, hydrateIcons } from './ui.mjs';
import { finishAppLoading } from './app-loading.mjs';
import { planningViews, reactViews, financeGroup } from './finance-navigation.mjs';
import { validMonth } from './finance-domain.mjs';
import { STORAGE_KEY } from './finance-store.mjs';
// Monta o Financeiro sobre o DOM já presente (casca da preview ou rota do app principal).
// `open` devolve o cliente do espaço; `FinanceStore` é injetado para não acoplar este arquivo
// ao empacotamento. `signal` cancela a montagem se a tela sair antes dos dados chegarem.
// `bridge` (opcional) liga as telas já migradas para React: recebe o snapshot somente leitura
// (`publish`) a cada render e os comandos que elas podem pedir (`attach`).
// Devolve a função que remove os ouvintes globais.
export async function mountFinance({ open, FinanceStore, signal, bridge }) {
  const unsubscribers = [];
  const listen = (target, type, fn) => {
    target.addEventListener(type, fn);
    unsubscribers.push(() => target.removeEventListener(type, fn));
  };
  const $ = (s) => document.querySelector(s),
    esc = (s) =>
      String(s ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const monthName = (m) =>
    new Date((m || month) + '-15T12:00:00')
      .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      .replace(/^./, (c) => c.toUpperCase());
  let store,
    workspaceClient,
    state,
    loadError = '';
  // Tempo mínimo do esqueleto: evita piscar quando os dados chegam quase na hora.
  const SKELETON_MIN_MS = 600;
  const loadStarted = performance.now();
  try {
    workspaceClient = await open();
    store = new FinanceStore(workspaceClient);
    state = await store.load();
  } catch (e) {
    loadError = e.message || 'O armazenamento do navegador está indisponível. Nada foi apagado.';
  }
  await new Promise((r) =>
    setTimeout(r, Math.max(0, SKELETON_MIN_MS - (performance.now() - loadStarted))),
  );
  if (signal?.aborted) return () => {};
  document.getElementById('finance-tabs').classList.remove('loading');
  let view = 'overview',
    month = today().slice(0, 7),
    planningView = 'budget';
  const screens = {
    overview: ['Resumo', ''],
    more: ['Mais', ''],
    wallets: ['Contas e saldos', 'Saldos manuais calculados apenas com os movimentos vinculados.'],
    transactions: ['Lançamentos', ''],
    fixed: ['Planejamento', ''],
    budget: ['Planejamento', ''],
    goals: ['Planejamento', ''],
    analysis: ['Análises', 'Como o mês se move, por categoria e pelo comparativo com o anterior.'],
    wealth: ['Patrimônio', 'Investimentos e metas, sem estimar seu patrimônio total.'],
  };
  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').classList.add('visible');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $('#toast').classList.remove('visible'), 3800);
  }
  async function transact(action, message) {
    state = await store.commit(action);
    // A gravação pode terminar depois de a tela sair (as telas em React também gravam por aqui).
    if (signal?.aborted) return;
    render();
    if (message) toast(message);
  }
  function panel(title, subtitle, body, action = '') {
    return `<section class="panel"><div class="panel-heading"><div><h2>${title}</h2>${subtitle ? `<p class="panel-subtitle">${subtitle}</p>` : ''}</div>${action}</div>${body}</section>`;
  }
  function errorPage() {
    return panel(
      'Seus dados foram preservados',
      'O financeiro está indisponível até a leitura ou gravação ser restabelecida.',
      `<p class="error">${esc(loadError)}</p><div class="recovery-actions"><button class="secondary" id="download-preserved">Baixar dados preservados</button><button class="primary" id="retry-load">Tentar novamente</button></div><p class="muted">Não limpe os dados do site. As listas de compras continuam separadas.</p>`,
    );
  }
  function render() {
    bridge?.publish(loadError ? null : { state, month });
    window.dispatchEvent(new CustomEvent('vertice:finance-view', { detail: { view } }));
    hydrateIcons();
    $('#finance-area').dataset.view = view;
    $('#page-title').textContent = screens[view][0];
    $('#page-subtitle').hidden = !screens[view][1];
    $('#page-subtitle').textContent = screens[view][1];
    $('#month').textContent = monthName();
    $('#finance-area .toolbar').hidden = ['goals', 'wallets'].includes(view);
    $('#new-entry').hidden = view === 'wallets';
    if (planningViews.includes(view)) planningView = view;
    $('#planning-tabs').hidden = !planningViews.includes(view);
    document.querySelectorAll('#planning-tabs [data-view]').forEach((b) => {
      const active = b.dataset.view === view;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    const newEntryLabel =
      view === 'fixed' ? 'Nova conta fixa' : view === 'goals' ? 'Nova meta' : 'Novo lançamento';
    $('#new-entry').innerHTML = icon('plus') + `<span class="btn-label">${newEntryLabel}</span>`;
    $('#new-entry').setAttribute('aria-label', newEntryLabel);
    $('#new-entry').disabled = Boolean(loadError);
    // Análises, Patrimônio e Contas não têm botão na barra: o ☰ mostra que a tela está na gaveta.
    document
      .getElementById('menu-toggle')
      ?.classList.toggle('has-current', ['analysis', 'wealth', 'wallets'].includes(view));
    document.querySelectorAll('#finance-tabs [data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === financeGroup(view));
      if (b.dataset.view === financeGroup(view)) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    // Telas em React ficam no próprio contêiner; o app antigo não as desenha. Com erro de
    // carregamento, o aviso do app antigo continua valendo para todas as telas.
    const react = reactViews.includes(view) && !loadError;
    $('#content').hidden = react;
    $('#finance-react-screen').hidden = !react;
    if (loadError) {
      $('#content').innerHTML = errorPage();
      return;
    }
    if (react) {
      $('#content').replaceChildren();
      return;
    }
  }
  async function downloadPreserved() {
    try {
      if (!workspaceClient) throw Error('Entre no espaço para recuperar seus registros.');
      downloadJson(
        'vertice-recuperacao-do-espaco.json',
        JSON.stringify(await workspaceClient.recovery(), null, 2),
      );
    } catch (error) {
      toast(error.message);
    }
  }
  function downloadJson(name, raw) {
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('#new-entry').onclick = () =>
    view === 'fixed'
      ? bridge?.requestFixed({ kind: 'edit' })
      : view === 'goals'
        ? bridge?.requestNew()
        : bridge?.requestEntry({ kind: 'new' });
  $('#prev-month').onclick = () => changeMonth(-1);
  $('#next-month').onclick = () => changeMonth(1);
  // Abre Lançamentos já filtrados (atalho das análises e da revisão do mês).
  function openTransactions(filters) {
    bridge?.setFilters({ ...filters, type: 'expense' });
    view = 'transactions';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function changeMonth(n) {
    const d = new Date(month + '-15T12:00:00');
    d.setMonth(d.getMonth() + n);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (validMonth(next)) {
      month = next;
      render();
    }
  }
  listen(document, 'click', async (e) => {
    document.querySelectorAll('.row-menu[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.open = false;
    });
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.hasAttribute('data-close')) {
        b.closest('dialog').close();
        return;
      }
      if (b.dataset.view) {
        view = b.dataset.view === 'planning' ? planningView : b.dataset.view;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (b.id === 'download-preserved') await downloadPreserved();
      if (b.id === 'retry-load') window.location.reload();
      if (loadError) return;
    } catch (error) {
      toast(error.message);
    }
  });
  listen(window, 'vertice:finance-navigate', (e) => {
    if (!Object.hasOwn(screens, e.detail?.view)) return;
    view = e.detail.view;
    render();
  });
  listen(window, 'storage', (e) => {
    if (e.key === STORAGE_KEY) {
      toast('O financeiro mudou em outra aba. Atualize a página antes de editar.');
    }
  });
  bridge?.attach({
    showCategory: (id) => openTransactions({ category: id }),
    showPending: () => openTransactions({ status: 'pending' }),
    reviewMonth: (next) => {
      month = next;
      openTransactions({ status: 'pending' });
    },
    notify: (message) => toast(message),
    restore: async (imported) => {
      state = await store.restore(imported);
      render();
    },
    previousBackup: async () =>
      (await workspaceClient?.db.workspaceMeta.get('finance-before-restore'))?.value ?? null,
    commit: (change, message) => transact(change, message),
  });
  unsubscribers.push(() => {
    bridge?.attach(null);
    bridge?.publish(null);
    // Sem isto, sair da tela logo após um aviso deixa o temporizador buscando um #toast que já não existe.
    clearTimeout(toast.timer);
  });
  render();
  finishAppLoading();

  unsubscribers.push(
    workspaceClient?.onChange(async () => {
      try {
        const next = await workspaceClient.finance();
        if (signal?.aborted || next.revision === state?.revision) return;
        if ($('#catalog-dialog') || $('#entry-dialog') || $('#finance-react-dialog')) {
          toast('O financeiro mudou. Revise antes de salvar.');
          return;
        }
        state = await store.load();
        if (signal?.aborted) return;
        render();
      } catch (error) {
        if (!signal?.aborted) toast(error.message);
      }
    }),
  );

  // Native details keep action menus keyboard accessible without a menu framework.
  listen(document, 'keydown', (e) => {
    if (e.key !== 'Escape') return;
    const menu = document.querySelector('.row-menu[open]');
    if (menu) {
      menu.open = false;
      menu.querySelector('summary').focus();
      e.preventDefault();
    }
  });

  return () => {
    for (const off of unsubscribers.splice(0)) if (typeof off === 'function') off();
  };
}
