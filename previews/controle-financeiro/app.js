import { icon, hydrateIcons } from './ui.mjs';
// Categorias guardam um caractere antigo; a tela mostra o ícone equivalente, sem alterar os dados.
const categoryIconNames = {
  '↙': 'wallet',
  '⌂': 'home',
  '◈': 'category',
  '♧': 'shopping',
  '♡': 'people',
  '↗': 'card',
  '◎': 'target',
};
const categoryIcon = (glyph) => icon(categoryIconNames[glyph] ?? 'category');
import { finishAppLoading } from './app-loading.mjs';
import {
  stopSeries,
  saveMonthlyLimit,
  saveWallet,
  saveMove,
  saveLedgerEntry,
  deleteLedgerEntry,
  walletBalance,
} from './finance-ledger.mjs';
import { planningViews, financeGroup } from './finance-navigation.mjs';
import { isCreditMethod, paidCopy, seriesPreview, seriesSummary } from './entry-form.mjs';
import { budgetStatus, budgetPercent, paymentStatus, dayLabel } from './presentation.mjs';
import {
  cents,
  monthlyRows,
  fixedRows,
  summaryTotals,
  monthProjection,
  investedTotal,
  savingsMessage,
  recentMonths,
  overviewData,
  saveCatalog,
  toggleCatalog,
  saveFixed,
  payFixed,
  undoFixed,
  skipFixed,
  deleteFixedAccount,
  adjustFixed,
  endFixed,
  validMonth,
  adjacentMonth,
  budgetsFor,
  saveBudget,
  copyPreviousBudget,
  overdueRows,
  compareMonths,
  saveGoal,
  saveContribution,
  removeContribution,
  removeGoal,
} from './finance-domain.mjs';
import { createBackup, readBackup, BACKUP_LIMIT } from './finance-backup.mjs';
import { STORAGE_KEY } from './finance-store.mjs';
// Monta o Financeiro sobre o DOM já presente (casca da preview ou rota do app principal).
// `open` devolve o cliente do espaço; `FinanceStore` é injetado para não acoplar este arquivo
// ao empacotamento. `signal` cancela a montagem se a tela sair antes dos dados chegarem.
// Devolve a função que remove os ouvintes globais.
export async function mountFinance({ open, FinanceStore, signal }) {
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
  const money = (n) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n / 100);
  const decimal = (n) => (n / 100).toFixed(2).replace('.', ',');
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const monthName = (m) =>
    new Date((m || month) + '-15T12:00:00')
      .toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
      .replace(/^./, (c) => c.toUpperCase());
  const dateName = (d) =>
    new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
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
    editing = null,
    catalogKind = 'categories',
    catalogFilter = 'active',
    planningView = 'budget';
  const filters = {
    query: '',
    category: 'all',
    method: 'all',
    status: 'all',
    source: 'all',
    type: 'all',
  };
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
  function category(id) {
    return state.categories.find((c) => c.id === id);
  }
  function method(id) {
    return state.methods.find((m) => m.id === id)?.name || 'Não informado';
  }
  // Cache por estado e mês: cada alteração cria um estado novo, então o cache não fica obsoleto.
  let rowsCache = { state: null, month: null, value: null };
  function rows() {
    if (rowsCache.state !== state || rowsCache.month !== month)
      rowsCache = { state, month, value: monthlyRows(state, month) };
    return rowsCache.value;
  }
  function spend(id) {
    return rows()
      .filter((e) => e.type === 'expense' && e.categoryId === id)
      .reduce((n, e) => n + e.amount, 0);
  }
  async function transact(action, message) {
    state = await store.commit(action);
    render();
    if (message) toast(message);
  }
  function panel(title, subtitle, body, action = '') {
    return `<section class="panel"><div class="panel-heading"><div><h2>${title}</h2>${subtitle ? `<p class="panel-subtitle">${subtitle}</p>` : ''}</div>${action}</div>${body}</section>`;
  }
  const to = (label, destination) =>
    `<button class="text-button" data-view="${destination}">${label}${icon('right')}</button>`;
  function overviewBalance(selectedRows) {
    const t = summaryTotals(state, month, selectedRows);
    const spent = t.income > 0 ? Math.round((t.operatingExpense / t.income) * 100) : null;
    const over = spent !== null && spent > 100;
    return `<section class="overview-balance" aria-label="Saldos e movimentação mensal"><div class="monthly-result"><span>Sobrou no mês</span><strong class="${t.remainingAfterSaving < 0 ? 'pink' : 'green'}">${money(t.remainingAfterSaving)}</strong></div><div class="overview-flow"><p><span>Entrou</span><strong class="green">${money(t.income)}</strong></p><p><span>Saiu</span><strong class="pink">${money(t.operatingExpense)}</strong></p></div><div class="spend-meter">${spent === null ? '<p class="spend-text">Sem receitas no mês</p>' : `<div class="spend-track" role="img" aria-label="Gasto de ${spent}% do que entrou"><div class="spend-fill${over ? ' over' : ''}" style="width:${Math.min(100, spent)}%"></div></div><p class="spend-text">Você gastou ${spent}% do que entrou</p>`}</div><p class="saved-line"><span>Guardado</span><strong class="purple">${money(t.invested)}</strong></p></section>`;
  }
  function monthlyBudget() {
    const b = overviewData(state, month).budget;
    const percent = b.limit
      ? Math.min(100, Math.round((b.used / b.limit) * 100))
      : b.used
        ? 100
        : 0;
    return `<section class="panel summary-budget" aria-label="Orçamento mensal"><div class="recent-heading"><h2>Orçamento mensal</h2>${to(b.defined ? 'Ajustar' : 'Definir', 'budget')}</div>${b.defined ? `<div class="budget-line"><span>${money(b.used)} de ${money(b.limit)}</span><strong class="${b.remaining < 0 ? 'pink' : 'green'}">${b.remaining < 0 ? 'Excedeu' : 'Restam'} ${money(Math.abs(b.remaining))}</strong></div><div class="track" role="progressbar" aria-label="Uso do orçamento" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><div style="width:${percent}%;background:var(--${b.remaining < 0 ? 'pink' : 'purple'})"></div></div><small>${b.scope === 'global' ? 'Limite total do mês' : 'Soma dos limites por categoria'} · despesas pagas e previstas.${b.outside ? ` ${money(b.outside)} em categorias sem limite, fora desta barra.` : ''}</small>` : '<p class="muted">Defina limites por categoria para acompanhar quanto ainda pode gastar.</p>'}</section>`;
  }
  function categorySpending() {
    const list = overviewData(state, month).categories;
    const total = list.reduce((sum, c) => sum + c.value, 0);
    // Rosca em SVG: cada categoria é um círculo de raio 60 com traço parcial (perímetro ≈ 377).
    const perimeter = 2 * Math.PI * 60;
    let offset = 0;
    const slices = list
      .map((c) => {
        const len = (c.value / total) * perimeter;
        const slice = `<circle r="60" cx="80" cy="80" fill="none" stroke="${esc(c.color)}" stroke-width="28" stroke-dasharray="${len} ${perimeter - len}" stroke-dashoffset="${-offset}"/>`;
        offset += len;
        return slice;
      })
      .join('');
    return panel(
      'Gastos por categoria',
      'Despesas pagas no mês. Toque para ver os lançamentos.',
      list.length
        ? `<svg class="category-donut" viewBox="0 0 160 160" role="img" aria-label="Distribuição das despesas pagas por categoria"><g transform="rotate(-90 80 80)">${slices}</g><text x="80" y="76" text-anchor="middle" fill="#9e91ae" font-size="11">Total pago</text><text x="80" y="94" text-anchor="middle" fill="#eee6f9" font-size="12">${money(total)}</text></svg><div class="category-ranking">${list.map((c) => `<button data-category-history="${esc(c.id)}"><span><i class="category-swatch" style="background:${esc(c.color)}"></i>${esc(c.name)}</span><strong>${money(c.value)}</strong></button>`).join('')}</div>`
        : empty('Nenhuma despesa paga neste mês.'),
    );
  }
  function monthProjectionPanel() {
    const p = monthProjection(state, month, today());
    if (!p) return '';
    return panel(
      'Fechamento previsto',
      'Contas previstas do mês, mais a média diária de gasto pago até hoje.',
      `<p><strong class="${p.projected < 0 ? 'pink' : 'green'}">${money(p.projected)}</strong> sobra estimada no fim do mês</p><p class="muted">Média de ${money(p.dailySpend)} por dia nos ${p.daysPassed} dias passados. Restam ${p.daysInMonth - p.daysPassed} dias.</p>`,
    );
  }
  function recentMonthsPanel() {
    const list = recentMonths(state, today(), 6);
    const income = list.reduce((n, m) => n + m.income, 0);
    const invested = list.reduce((n, m) => n + m.invested, 0);
    const share = income > 0 ? Math.round((invested / income) * 100) : null;
    const top = Math.max(1, ...list.map((m) => m.invested));
    const compact = (cents) =>
      new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(
        cents / 100,
      );
    const short = (m) =>
      new Date(m + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    const bars = list
      .map((m) => {
        if (!m.hasData)
          return `<li class="month-bar" aria-label="${esc(monthName(m.month))}: sem dados"><span class="bar-track"></span><small>${short(m.month)}</small><em class="muted">—</em></li>`;
        const negative = m.balance < 0;
        return `<li class="month-bar${negative ? ' negative' : ''}" aria-label="${esc(monthName(m.month))}: guardado ${money(m.invested)}, ${negative ? 'saldo negativo de ' + money(-m.balance) : 'sobrou ' + money(m.balance)}"><span class="bar-track"><i style="height:${Math.round((m.invested / top) * 100)}%"></i></span><small>${short(m.month)}</small><strong>${compact(m.invested)}</strong>${negative ? '<em class="pink" aria-hidden="true">▼</em>' : ''}</li>`;
      })
      .join('');
    return panel(
      'Últimos 6 meses',
      'Valor guardado em cada mês. Em rosa, meses com saldo negativo.',
      `${share === null ? '<p class="muted">Sem receitas pagas nos últimos 6 meses.</p>' : `<p>Você guardou <strong class="green">${share}%</strong> do que recebeu nesses meses.</p>`}<ul class="month-bars">${bars}</ul>`,
    );
  }
  function savingsPanel() {
    const t = summaryTotals(state, month);
    return panel(
      'Guardado no mês',
      'Lançamentos da categoria Reserva e Investimentos.',
      `<p><strong class="green">${money(t.invested)}</strong></p><p class="muted">${savingsMessage(t)}</p>`,
    );
  }
  // Valor pago de uma despesa: o pagamento parcial, ou o total quando está marcada como paga.
  function paidExpenseValue(r) {
    return r.paidAmount ?? (r.paid ? r.amount : 0);
  }
  function sourceSplit() {
    const expenses = rows().filter((r) => r.type === 'expense');
    const fixed = expenses
      .filter((r) => r.source === 'fixed')
      .reduce((n, r) => n + paidExpenseValue(r), 0);
    const entry = expenses
      .filter((r) => r.source === 'entry')
      .reduce((n, r) => n + paidExpenseValue(r), 0);
    const total = fixed + entry;
    if (!total)
      return panel(
        'Fixas x avulsas',
        'Despesas pagas no mês.',
        empty('Nenhuma despesa paga neste mês.'),
      );
    const share = Math.round((fixed / total) * 100);
    return panel(
      'Fixas x avulsas',
      'Despesas pagas no mês.',
      `<div class="source-split" role="img" aria-label="Contas fixas ${share}%, avulsas ${100 - share}%"><i style="width:${share}%"></i></div><div class="source-legend"><span><i class="source-fixed"></i>Contas fixas</span><strong>${money(fixed)} · ${share}%</strong></div><div class="source-legend"><span><i class="source-entry"></i>Avulsos</span><strong>${money(entry)} · ${100 - share}%</strong></div>`,
    );
  }
  function topExpenses() {
    const top = rows()
      .filter((r) => r.type === 'expense' && paidExpenseValue(r) > 0)
      .sort((a, b) => paidExpenseValue(b) - paidExpenseValue(a) || a.id.localeCompare(b.id))
      .slice(0, 5);
    return panel(
      'Maiores gastos do mês',
      'Despesas pagas, da maior para a menor.',
      top.length
        ? `<ul class="top-expenses">${top.map((r) => `<li><button ${r.source === 'fixed' ? `data-fixed-open="${esc(r.accountId)}"` : `data-entry-edit="${esc(r.id)}"`}><span>${esc(r.name)}</span><strong>${money(paidExpenseValue(r))}</strong></button></li>`).join('')}</ul>`
        : empty('Nenhuma despesa paga neste mês.'),
    );
  }
  function recentTransactions() {
    const recent = rows().slice(0, 5);
    return `<section class="recent-transactions" aria-labelledby="recent-title"><div class="recent-heading"><h2 id="recent-title">Últimos lançamentos</h2>${to('Ver todos', 'transactions')}</div>${
      recent.length
        ? `<ul>${recent
            .map((e) => {
              const status = e.paid
                ? paidWord(e) === 'No crédito'
                  ? ' · No crédito'
                  : ''
                : e.paidAmount
                  ? ` · Parcial: pago ${money(e.paidAmount)}`
                  : ' · Pendente';
              return `<li><div><strong>${esc(e.name)}${e.seriesId ? ` · ${e.seriesIndex}/${e.seriesCount}` : ''}</strong><small>${dateName(e.date)}${status}</small></div><span class="${e.type === 'income' ? 'green' : 'pink'}">${e.type === 'income' ? '+' : '−'} ${money(e.amount)}</span></li>`;
            })
            .join('')}</ul>`
        : `<div class="empty"><p>Nenhum lançamento em ${esc(monthName().toLowerCase())}.</p><button class="text-button" data-new-entry>${icon('plus')} Novo lançamento</button></div>`
    }</section>`;
  }
  // Resumo da lista filtrada: aparece só com busca ou filtro ativos (sem filtro, os totais estão no Resumo).
  function compactSummary(selectedRows) {
    const t = summaryTotals(state, month, selectedRows);
    return `<section class="compact-summary" aria-label="Totais dos lançamentos listados"><p><span>Receitas</span><strong class="green">${money(t.income)}</strong></p><p><span>Despesas</span><strong class="pink">${money(t.operatingExpense)}</strong></p><p><span>Lançamentos</span><strong>${selectedRows.length}</strong></p></section>`;
  }
  function hasFinanceData() {
    return Boolean(state.entries.length || state.fixedAccounts?.length || state.goals?.length);
  }
  function welcomePanel() {
    return `<section class="panel welcome-panel" aria-labelledby="welcome-title"><h2 id="welcome-title">Vamos começar</h2><ol class="welcome-steps"><li><div><strong>Registre uma receita ou despesa</strong></div><button class="primary" data-new-entry>${icon('plus')} Novo lançamento</button></li><li><div><strong>Defina limites por categoria</strong><small>Acompanhe quanto ainda pode gastar.</small></div><button class="secondary" data-view="budget">Planejar</button></li><li><div><strong>Cadastre contas que se repetem</strong><small>Aluguel, internet ou assinaturas.</small></div><button class="secondary" data-new-fixed>Nova conta fixa</button></li></ol></section>`;
  }
  function empty(message) {
    return `<div class="empty">${message}</div>`;
  }
  const actionIcon = icon;
  function row(e, full = false, grouped = false) {
    const c = category(e.categoryId),
      fixed = e.source === 'fixed';
    const st = paymentStatus({
      type: e.type,
      paid: Boolean(e.paid),
      partial: Boolean(!e.paid && e.paidAmount),
      credit: isCreditMethod(state.methods.find((m) => m.id === e.paymentMethodId)),
    });
    const stateIcon = { paid: 'check', received: 'check', credit: 'card' }[st.key] ?? 'clock';
    const attention = !['paid', 'received', 'credit'].includes(st.key);
    const statusHtml = `${attention ? `<span class="txn-state txn-state-${st.key}" role="img" aria-label="${st.label}" title="${st.label}">${icon(stateIcon)}</span>` : ''}${!e.paid && e.paidAmount ? `<span class="partial-detail">pago ${money(e.paidAmount)} · resta ${money(e.remainingAmount)}</span>` : ''}`;
    const source = fixed ? ' · Conta fixa' : '';
    const date = e.paymentDate
      ? `${e.paid ? 'Pago' : 'Último pagamento'} em ${dateName(e.paymentDate)}`
      : dateName(e.date);
    return `<article class="transaction"><span class="txn-icon ${e.type === 'income' ? 'income' : ''}" aria-hidden="true">${categoryIcon(c.icon)}</span><div class="txn-info"><strong>${esc(e.name)}${e.seriesId ? ` · ${e.seriesIndex}/${e.seriesCount}` : ''}</strong><small>${esc(c.name)}${!c.active ? ' · arquivada' : ''}${source}${grouped ? '' : ' · ' + date}</small>${e.observation ? `<p class="record-note">${esc(e.observation)}</p>` : ''}</div><div class="txn-side"><div class="txn-amount ${e.type === 'income' ? 'green' : ''}">${e.type === 'income' ? '+' : '−'} ${money(e.amount)}</div>${statusHtml}</div>${full ? `<div class="txn-actions">${fixed ? `<details class="row-menu"><summary aria-label="Mais ações de ${esc(e.name)}">${icon('more')}</summary><div class="row-menu-items">${e.paid ? '' : `<button data-fixed-action="pay" data-id="${esc(e.accountId)}">${icon('check')}Pagar</button>`}<button data-fixed-action="details" data-id="${esc(e.accountId)}">${icon('search')}Detalhes</button></div></details>` : `<details class="row-menu"><summary aria-label="Mais ações de ${esc(e.name)}">${icon('more')}</summary><div class="row-menu-items"><button data-entry-edit="${esc(e.id)}">${icon('edit')}Editar</button><button data-entry-copy="${esc(e.id)}">${icon('copy')}Copiar</button><button class="danger-action" data-entry-delete="${esc(e.id)}">${icon('trash')}Excluir</button></div></details>`}</div>` : ''}</article>`;
  }
  function budgetItems() {
    const limits = budgetsFor(state, month);
    return state.categories
      .filter((c) => c.type === 'expense' && (c.active || spend(c.id) > 0 || limits[c.id] != null))
      .map((c) => {
        const used = spend(c.id),
          limit = limits[c.id] ?? null;
        return { c, used, limit, status: budgetStatus(used, limit), p: budgetPercent(used, limit) };
      });
  }
  function budgetCounts() {
    const items = budgetItems();
    const count = (key) => items.filter((i) => i.status.key === key).length;
    return { total: items.length, none: count('none'), near: count('near'), over: count('over') };
  }
  function budgetRows() {
    const items = budgetItems();
    const withLimit = items.filter((i) => i.limit != null).sort((a, b) => b.p - a.p);
    const withoutLimit = items.filter((i) => i.limit == null);
    const limitRow = ({ c, used, limit, status, p }) => {
      const note =
        used > limit ? `Excedeu ${money(used - limit)}` : `Restam ${money(limit - used)}`;
      return `<div class="budget-row budget-${status.key}"><div class="budget-top"><span class="budget-name">${esc(c.name)}${!c.active ? ' (arquivada)' : ''}</span><span class="status-pill status-${status.key}">${status.label}</span></div><div class="track" aria-hidden="true"><div style="width:${Math.min(100, p)}%"></div></div><div class="budget-foot"><div><span><strong>${money(used)}</strong> de ${money(limit)} · ${p}%</span><small>${note}</small></div><button class="text-button" data-budget="${c.id}" aria-label="Editar limite de ${esc(c.name)}">Editar</button></div></div>`;
    };
    const withLimitSpent = withLimit.filter((i) => i.used > 0),
      withLimitIdle = withLimit.filter((i) => i.used === 0);
    const withLimitHtml = withLimit.length
      ? `${withLimitSpent.map(limitRow).join('')}${withLimitIdle.length ? `<details class="budget-more"><summary>${withLimitIdle.length} categoria(s) com limite sem gasto neste mês</summary>${withLimitIdle.map(limitRow).join('')}</details>` : ''}`
      : '<p class="muted">Nenhuma categoria com limite neste mês. Defina um limite abaixo para começar.</p>';
    const withoutRow = ({ c, used }) =>
      `<div class="budget-row budget-none"><span class="budget-name">${esc(c.name)}${!c.active ? ' (arquivada)' : ''}</span><span class="budget-spent">${money(used)}</span><button class="text-button" data-budget="${c.id}" aria-label="Definir limite de ${esc(c.name)}">Definir</button></div>`;
    const spentWithout = withoutLimit.filter((i) => i.used > 0);
    const unspentWithout = withoutLimit.filter((i) => i.used === 0);
    const withoutHtml = withoutLimit.length
      ? `<h3 class="budget-group-title">Sem limite</h3>${spentWithout.map(withoutRow).join('')}${unspentWithout.length ? `<details class="budget-more"><summary>${unspentWithout.length} categoria(s) sem gasto neste mês</summary>${unspentWithout.map(withoutRow).join('')}</details>` : ''}`
      : '';
    return `<h3 class="budget-group-title">Com limite</h3>${withLimitHtml}${withoutHtml}`;
  }
  function budgetPanel() {
    const c = budgetCounts();
    const summary = `${c.total - c.none} com limite · ${c.near} perto do limite · ${c.over} acima · ${c.none} sem limite`;
    return panel(
      'Orçamento por categoria',
      `${summary}. Alterações valem somente para ${monthName().toLowerCase()}.`,
      budgetRows(),
      '<button class="text-button" id="copy-budget">Copiar mês anterior</button>',
    );
  }
  function goals(compact = false) {
    const list = compact ? state.goals.slice(0, 2) : state.goals;
    return (
      (list.length
        ? list
            .map(
              (g) =>
                `<article class="goal"><div class="goal-heading"><h3>${esc(g.name)}</h3>${compact ? '' : `<div class="txn-actions"><button data-goal-edit="${esc(g.id)}" aria-label="Editar meta ${esc(g.name)}" title="Editar meta">${actionIcon('edit')}</button><button class="danger-action" data-goal-delete="${esc(g.id)}" aria-label="Excluir meta ${esc(g.name)}" title="Excluir meta">${actionIcon('trash')}</button></div>`}</div><p>${esc(g.subtitle || '')}</p><div class="goal-total">${money(g.current)} <small>de ${money(g.target)}</small></div><div class="track"><div style="width:${Math.min(100, (g.current / g.target) * 100)}%;background:var(--mint)"></div></div><div class="goal-actions"><span>${g.current >= g.target ? 'Meta atingida' : `Faltam ${money(g.target - g.current)} · ${Math.round((g.current / g.target) * 100)}% concluído`}</span><button class="text-button" data-goal="${esc(g.id)}">${icon('plus')} Guardar</button></div>${compact ? '' : `<button class="text-button" data-goal-history="${esc(g.id)}">Ver aportes</button>`}</article>`,
            )
            .join('')
        : empty('Crie uma meta para começar a guardar.')) +
      '<p class="muted">Os valores guardados nas metas não descontam automaticamente do saldo do mês.</p>'
    );
  }
  function oldPending() {
    const list = overdueRows(state, month, today());
    if (!list.length) return '';
    return panel(
      'Pendências anteriores',
      `${list.length} conta(s) · ${money(list.reduce((n, r) => n + r.remainingAmount, 0))} em aberto`,
      `<p class="muted">Não entram no resultado deste mês.</p><details class="old-pending"><summary>Ver pendências</summary>${list.map((r) => `<div class="old-pending-row"><div><strong>${esc(r.name)}</strong><small>${monthName(r.month)} · ${money(r.remainingAmount)} a pagar</small></div><button class="text-button" data-review-month="${r.month}">Abrir mês</button></div>`).join('')}</details>`,
    );
  }
  function monthComparison() {
    const { previous, hasPrior } = compareMonths(state, month);
    const current = summaryTotals(state, month);
    const prior = previous ? summaryTotals(state, previous) : null;
    if (!previous) return '';
    if (!hasPrior)
      return panel(
        'Comparar com o mês anterior',
        monthName(previous),
        '<p class="muted">Ainda não há lançamentos no mês anterior para comparar.</p>',
      );
    const line = (label, now, before) =>
      `<div class="comparison-row"><span>${label}</span><strong>${money(now)}</strong><small>${now === before ? 'Sem mudança' : `${money(Math.abs(now - before))} ${now > before ? 'a mais' : 'a menos'}`} · antes ${money(before)}</small></div>`;
    return panel(
      'Comparar com o mês anterior',
      monthName(previous),
      `<div class="month-comparison">${line('Entradas recebidas', current.income, prior.income)}${line('Despesas pagas', current.operatingExpense, prior.operatingExpense)}${line('Guardado', current.invested, prior.invested)}${line('Resultado do mês', current.resultBeforeSaving, prior.resultBeforeSaving)}${current.invested || prior.invested ? line('Restante após guardar', current.remainingAfterSaving, prior.remainingAfterSaving) : ''}</div><p class="muted">Valores confirmados por competência. O mês em andamento pode estar incompleto.</p>`,
    );
  }
  function openGoal(id) {
    const g = state.goals.find((g) => g.id === id);
    showForm(
      'goal-edit',
      g ? 'Editar meta' : 'Nova meta',
      `${field('Nome da meta', 'name', g?.name || '', 'text', 'required maxlength="150"')}${field('Objetivo (R$)', 'target', g ? decimal(g.target) : '', 'text', 'required inputmode="decimal"')}${g ? '' : field('Já guardado (R$)', 'openingAmount', '0,00', 'text', 'required inputmode="decimal"')}${field('Descrição (opcional)', 'subtitle', g?.subtitle || '', 'text', 'maxlength="1000"')}`,
      { id: g?.id || crypto.randomUUID() },
    );
  }
  function openContribution(goalId, id) {
    const g = state.goals.find((g) => g.id === goalId);
    const c = g.contributions?.find((c) => c.id === id);
    $('#goal-history').close();
    showForm(
      'goal',
      c ? 'Corrigir aporte' : 'Guardar para sua meta',
      `<p class="muted">${esc(g.name)} · este registro acompanha a meta, sem movimentar o saldo mensal.</p>${field('Valor do aporte (R$)', 'amount', c ? decimal(c.amount) : '', 'text', 'required inputmode="decimal"')}${field('Data do aporte', 'date', c?.date || today(), 'date', 'required')}`,
      { id: goalId, contributionId: c?.id || crypto.randomUUID() },
    );
  }
  function openGoalHistory(id) {
    const g = state.goals.find((g) => g.id === id);
    $('#goal-history-content').innerHTML =
      `<div class="dialog-heading"><h2>Aportes · ${esc(g.name)}</h2><button class="icon-button" data-close aria-label="Fechar">${icon('close')}</button></div><p class="muted">Já guardado antes deste histórico: ${money(g.openingAmount ?? g.current)}.</p>${
        g.contributions?.length
          ? g.contributions
              .slice()
              .sort((a, b) => b.date.localeCompare(a.date))
              .map(
                (c) =>
                  `<div class="contribution-row"><div><strong>${money(c.amount)}</strong><small>${dateName(c.date)}</small></div><div class="txn-actions"><button data-contribution-edit="${esc(c.id)}" data-goal-id="${esc(id)}" aria-label="Corrigir aporte de ${money(c.amount)}" title="Corrigir aporte">${actionIcon('edit')}</button><button class="danger-action" data-contribution-delete="${esc(c.id)}" data-goal-id="${esc(id)}" aria-label="Desfazer aporte de ${money(c.amount)}" title="Desfazer aporte">${actionIcon('trash')}</button></div></div>`,
              )
              .join('')
          : empty('Nenhum aporte registrado neste histórico.')
      }`;
    $('#goal-history').showModal();
  }
  function bills() {
    const pending = rows()
      .filter((e) => e.type === 'expense' && !e.paid && e.date >= today())
      .sort((a, b) => a.date.localeCompare(b.date));
    return pending.length
      ? pending
          .slice(0, 3)
          .map(
            (e) =>
              `<div class="bill"><div class="bill-date">${e.date.slice(-2)}<small>${e.source === 'fixed' ? 'FIXA' : 'AVULSA'}</small></div><div class="bill-info">${esc(e.name)}<small>${e.date < today() ? 'Atrasada · ' : ''}${esc(method(e.paymentMethodId))}</small></div><div class="bill-value">${money(e.remainingAmount ?? e.amount)}${e.source === 'fixed' ? `<button data-fixed-action="pay" data-id="${e.accountId}">Pagar competência</button>` : `<button data-entry-edit="${esc(e.id)}">Editar pagamento</button>`}</div></div>`,
          )
          .join('')
      : empty('Nenhuma conta a vencer neste mês.');
  }
  function option(value, label, selected) {
    return `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`;
  }
  // Um seletor "Mostrar" cobre Tipo, Situação e Origem; cada escolha limpa os outros três campos.
  // "Despesas pendentes" só aparece quando um atalho (análise ou revisão do mês) já a aplicou.
  function showValue() {
    if (filters.type === 'expense' && filters.status === 'pending') return 'expense-pending';
    return [filters.type, filters.status, filters.source].find((v) => v !== 'all') ?? 'all';
  }
  function setShow(value) {
    Object.assign(filters, { type: 'all', status: 'all', source: 'all' });
    if (value === 'expense-pending') Object.assign(filters, { type: 'expense', status: 'pending' });
    else if (value === 'expense' || value === 'income') filters.type = value;
    else if (value === 'pending' || value === 'paid') filters.status = value;
    else if (value === 'entry' || value === 'fixed') filters.source = value;
  }
  function transactionFilters() {
    const shown = showValue();
    return `<div class="filter-toolbar"><label class="search-field">${icon('search')}<input id="search" type="search" value="${esc(filters.query)}" aria-label="Buscar lançamento" placeholder="Buscar lançamento…"></label><button class="text-button" data-clear-filters hidden>Limpar</button></div><div class="filters financial-filters"><label>Mostrar<select data-filter="show"><option value="all" ${shown === 'all' ? 'selected' : ''}>Todos</option>${shown === 'expense-pending' ? option('expense-pending', 'Despesas pendentes', shown) : ''}<optgroup label="Tipo">${option('expense', 'Despesas', shown)}${option('income', 'Receitas', shown)}</optgroup><optgroup label="Situação">${option('pending', 'Pendentes', shown)}${option('paid', 'Pagos / Recebidos', shown)}</optgroup><optgroup label="Origem">${option('entry', 'Avulsos', shown)}${option('fixed', 'Contas fixas', shown)}</optgroup></select></label><label>Categoria<select data-filter="category">${option('all', 'Todas', filters.category)}${filters.category === '__overview_others__' ? option('__overview_others__', 'Outros (agrupados)', filters.category) : ''}${state.categories.map((c) => option(c.id, c.name + (!c.active ? ' (arquivada)' : ''), filters.category)).join('')}</select></label><label>Pagamento<select data-filter="method">${option('all', 'Todas as formas', filters.method)}${option('none', 'Não informado', filters.method)}${state.methods.map((m) => option(m.id, m.name + (!m.active ? ' (arquivada)' : ''), filters.method)).join('')}</select></label></div><div id="transaction-list"></div>`;
  }
  // Agrupa a lista por dia (a lista já vem em ordem de data).
  function dayGroups(list) {
    let html = '',
      current = null;
    for (const e of list) {
      if (e.date !== current) {
        if (current !== null) html += '</div>';
        current = e.date;
        html += `<div class="day-group"><h3 class="day-heading">${esc(dayLabel(e.date, today()))}</h3>`;
      }
      html += row(e, true, true);
    }
    return html + '</div>';
  }
  function renderTransactions() {
    const list = rows().filter(
      (e) =>
        (filters.type === 'all' || e.type === filters.type) &&
        (filters.category === 'all' ||
          (filters.category === '__overview_others__'
            ? overviewData(state, month).otherIds.includes(e.categoryId)
            : e.categoryId === filters.category)) &&
        (filters.method === 'all' ||
          (filters.method === 'none'
            ? !e.paymentMethodId
            : e.paymentMethodId === filters.method)) &&
        (filters.status === 'all' || (filters.status === 'paid' ? e.paid : !e.paid)) &&
        (filters.source === 'all' || e.source === filters.source) &&
        [e.name, e.observation]
          .join(' ')
          .normalize('NFD')
          .replace(/\p{Diacritic}/gu, '')
          .toLocaleLowerCase('pt-BR')
          .includes(
            filters.query
              .normalize('NFD')
              .replace(/\p{Diacritic}/gu, '')
              .toLocaleLowerCase('pt-BR'),
          ),
    );
    const filtersActive = Object.entries(filters).some(([key, value]) =>
      key === 'query' ? value.trim() : value !== 'all',
    );
    $('#transaction-list').innerHTML = list.length
      ? dayGroups(list)
      : filtersActive || rows().length
        ? empty('Nenhum lançamento com esses filtros. Ajuste a busca ou use Limpar.')
        : `<div class="empty"><p>Nenhum lançamento em ${esc(monthName().toLowerCase())}.</p><button class="text-button" data-new-entry>${icon('plus')} Novo lançamento</button></div>`;
    $('#transaction-indicators').innerHTML = filtersActive ? compactSummary(list) : '';
    $('[data-clear-filters]').hidden = !filtersActive;
  }
  function fixedPage() {
    const list = fixedRows(state, month),
      paid = list.filter((r) => r.paid),
      pending = list.filter((r) => !r.paid),
      sum = (rs) => rs.reduce((n, r) => n + r.amount, 0);
    const paidTotal = list.reduce((n, r) => n + r.paidAmount, 0);
    const remainingTotal = list.reduce((n, r) => n + r.remainingAmount, 0);
    const sections = [
      ['Pendentes', pending.filter((r) => r.date >= today())],
      ['Atrasadas', pending.filter((r) => r.date < today())],
      ['Pagas', paid],
    ];
    return `<div class="fixed-summary"><article><small>Total previsto</small><strong>${money(sum(list))}</strong></article><article><small>Pago</small><strong class="green">${money(paidTotal)}</strong></article><article><small>A pagar</small><strong class="pink">${money(remainingTotal)}</strong></article></div><div class="main-grid"><div>${sections.map(([title, rs]) => panel(title, `${rs.length} competência(s) em ${monthName().toLowerCase()}`, rs.length ? rs.map((e) => row(e, true)).join('') : empty('Nenhuma conta nesta situação.'))).join('')}</div>${panel('Minhas contas cadastradas', 'Gerencie vigências sem apagar o histórico.', state.fixedAccounts.length ? state.fixedAccounts.map((a) => `<article class="registered-account"><strong>${esc(a.name)}</strong><small>Desde ${a.startMonth.split('-').reverse().join('/')} ${a.endMonth ? `· término ${a.endMonth.split('-').reverse().join('/')}` : '· mensal'}</small><button class="text-button" data-fixed-action="details" data-id="${a.id}">Detalhes e histórico ${icon('right')}</button></article>`).join('') : empty('Nenhuma conta fixa cadastrada.<br>Comece por aluguel, internet ou uma assinatura.'), `<button class="text-button" data-new-fixed>${icon('plus')} Nova conta</button>`)}</div>`;
  }
  function errorPage() {
    return panel(
      'Seus dados foram preservados',
      'O financeiro está indisponível até a leitura ou gravação ser restabelecida.',
      `<p class="error">${esc(loadError)}</p><div class="recovery-actions"><button class="secondary" id="download-preserved">Baixar dados preservados</button><button class="primary" id="retry-load">Tentar novamente</button></div><p class="muted">Não limpe os dados do site. As listas de compras continuam separadas.</p>`,
    );
  }
  function render() {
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
    document.querySelectorAll('[data-catalog]').forEach((b) => (b.disabled = Boolean(loadError)));
    // Análises, Patrimônio e Contas não têm botão na barra: o ☰ mostra que a tela está na gaveta.
    document
      .getElementById('menu-toggle')
      ?.classList.toggle('has-current', ['analysis', 'wealth', 'wallets'].includes(view));
    document.querySelectorAll('#finance-tabs [data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === financeGroup(view));
      if (b.dataset.view === financeGroup(view)) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (loadError) {
      $('#content').innerHTML = errorPage();
      return;
    }
    if (view === 'overview' && !hasFinanceData()) $('#content').innerHTML = welcomePanel();
    else if (view === 'overview')
      $('#content').innerHTML =
        overviewBalance() +
        monthlyBudget() +
        panel(
          'Contas próximas do vencimento',
          '',
          bills() +
            (rows().some((r) => r.type === 'expense' && !r.paid && r.date < today())
              ? '<button class="text-button" data-pending-history>Ver contas pendentes e atrasadas</button>'
              : '') +
            (oldPending()
              ? `<details class="summary-old-pending"><summary>Pendências de meses anteriores</summary>${oldPending()}</details>`
              : ''),
          to('Ver todas', 'transactions'),
        ) +
        recentTransactions();
    else if (view === 'transactions') {
      $('#content').innerHTML =
        '<div id="transaction-indicators" aria-label="Indicadores dos lançamentos filtrados"></div>' +
        panel('Lançamentos de ' + monthName().toLowerCase(), '', transactionFilters());
      renderTransactions();
    } else if (view === 'fixed') $('#content').innerHTML = fixedPage();
    else if (view === 'budget')
      $('#content').innerHTML =
        monthlyBudget() +
        `<div class="main-grid budget-grid">${panel('Limite total do mês', 'Independente dos limites por categoria.', state.monthlyLimits?.[month] != null ? `<strong class="wealth-value">${money(state.monthlyLimits[month])}</strong>` : '<p class="muted">Nenhum limite total definido.</p>', '<button class="text-button" data-monthly-limit>Ajustar limite mensal</button>')}${budgetPanel()}</div>`;
    else if (view === 'analysis')
      $('#content').innerHTML =
        monthProjectionPanel() +
        savingsPanel() +
        recentMonthsPanel() +
        categorySpending() +
        sourceSplit() +
        topExpenses() +
        monthComparison();
    else if (view === 'wallets') $('#content').innerHTML = walletsPage();
    else if (view === 'wealth')
      $('#content').innerHTML =
        panel(
          'Investimentos registrados',
          'Valor pago no mês em Reserva e Investimentos. Não representa patrimônio acumulado.',
          `<strong class="wealth-value purple">${money(summaryTotals(state, month).invested)}</strong>`,
        ) +
        panel(
          'Aportes acumulados (sem resgates)',
          'Soma dos pagamentos em Reserva e Investimentos até este mês. Resgates ainda não são descontados.',
          `<strong class="wealth-value purple">${money(investedTotal(state, today()))}</strong>`,
        ) +
        panel(
          'Metas e valores guardados',
          'Acompanhe quanto já foi guardado em cada meta.',
          '',
          to('Ver metas', 'goals'),
        );
    else
      $('#content').innerHTML =
        `<div class="main-grid">${panel('Suas metas', 'Acompanhe quanto já conseguiu guardar.', goals())}</div>`;
  }
  function catalogOptions(kind, current, type, required = true) {
    const list = state[kind].filter(
      (c) => (c.active || c.id === current) && (!type || c.type === type),
    );
    return (
      option('', required ? 'Selecione…' : 'Não informado', current || '') +
      list.map((c) => option(c.id, c.name + (!c.active ? ' (arquivada)' : ''), current)).join('')
    );
  }
  function field(label, name, value = '', type = 'text', extra = '') {
    return `<label class="field-${name}">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  }
  function categoryField(current, type) {
    return `<label>Categoria<select name="categoryId" required data-current="${esc(current || '')}" data-category-type="${type}">${catalogOptions('categories', current, type)}</select></label><button type="button" class="text-button manage-link" data-catalog="categories" aria-label="Editar categorias" title="Editar categorias">${icon('edit')}Editar</button>`;
  }
  function methodField(current, type = 'expense', allowUnknown = false) {
    return `<label>${type === 'income' ? 'Forma de recebimento' : 'Forma de pagamento'}<select name="paymentMethodId" ${allowUnknown ? '' : 'required'} data-current="${esc(current || '')}">${catalogOptions('methods', current, undefined, !allowUnknown)}</select></label><button type="button" class="text-button manage-link" data-catalog="methods" aria-label="Editar formas de pagamento" title="Editar formas de pagamento">${icon('edit')}Editar</button>`;
  }
  const noteField = (value) =>
    `<label>Observação <span class="muted">(opcional)</span><textarea name="observation" rows="2" maxlength="1000">${esc(value || '')}</textarea></label>`;
  function showForm(kind, title, body, context = {}) {
    editing = { kind, ...context };
    $('#financial-form').dataset.kind = kind;
    $('#financial-dialog').setAttribute('aria-labelledby', 'financial-dialog-title');
    $('#financial-form').innerHTML =
      `<div class="dialog-heading"><h2 id="financial-dialog-title">${title}</h2><button type="button" class="icon-button" data-close aria-label="Fechar">${icon('close')}</button></div><div class="form-fields">${body}</div><p id="financial-error" class="error" role="alert"></p><div class="dialog-actions"><button type="button" class="secondary" data-close>Cancelar</button><button type="submit" class="primary">${context.submitLabel ?? (kind === 'pay' ? 'Confirmar pagamento' : kind === 'restore' ? 'Restaurar backup' : 'Salvar')}</button></div>`;
    // Teclado do celular: "próximo" avança entre os campos e "concluir" fecha no último.
    const fields = [
      ...$('#financial-form').querySelectorAll(
        'input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea',
      ),
    ];
    fields.forEach((el, i) => (el.enterKeyHint = i === fields.length - 1 ? 'done' : 'next'));
    $('#financial-dialog').showModal();
  }
  function entryDefaults(type) {
    const active = state.entries
      .filter(
        (e) =>
          e.type === type &&
          state.categories.some((c) => c.id === e.categoryId && c.active) &&
          state.methods.some((m) => m.id === e.paymentMethodId && m.active),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    const previous = active[0];
    return {
      // Sem histórico, nada é escolhido pelo usuário: o campo fica em "Selecione…".
      categoryId: previous?.categoryId ?? '',
      paymentMethodId: previous?.paymentMethodId ?? '',
      walletId:
        previous?.walletId && state.wallets?.some((w) => w.id === previous.walletId && w.active)
          ? previous.walletId
          : '',
    };
  }
  function walletOptions(current = '') {
    return (
      option('', 'Sem conta vinculada', current) +
      (state.wallets ?? [])
        .filter((w) => w.active || w.id === current)
        .map((w) => option(w.id, w.name + (w.active ? '' : ' (arquivada)'), current))
        .join('')
    );
  }
  function entryFormBody(original, source, copy, e, type, date) {
    const paid = !copy && (!original || original.paid);
    const isCredit = isCreditMethod(state.methods.find((m) => m.id === e.paymentMethodId));
    const hint = paidCopy({ type, isCredit, paid });
    const names = [...new Set(state.entries.filter((r) => r.type === type).map((r) => r.name))];
    const seriesEdit = source?.seriesId
      ? `<p class="muted">Altera só esta parcela. Pagamentos anteriores são preservados.</p><button type="button" class="text-button danger-action" data-series-stop="${esc(source.id)}">Encerrar parcelas/repetições em aberto</button>`
      : '';
    return `<fieldset class="type-switch"><legend>Tipo</legend>${[
      ['expense', 'Despesa'],
      ['income', 'Receita'],
    ]
      .map(
        ([value, label]) =>
          `<label><input type="radio" name="type" value="${value}" ${type === value ? 'checked' : ''}><span>${label}</span></label>`,
      )
      .join('')}</fieldset>
    <label class="field-amount">Valor<span class="money-input"><span aria-hidden="true">R$</span><input name="amount" type="text" inputmode="decimal" autocomplete="off" required placeholder="0,00" value="${original ? decimal(original.amount) : ''}"></span></label>
    <label class="field-name">Descrição<input name="name" type="text" required maxlength="80" list="entry-names" autocomplete="off" placeholder="Ex.: mercado, salário" value="${esc(original?.name ?? '')}"></label>
    <datalist id="entry-names">${names
      .slice(0, 50)
      .map((name) => `<option value="${esc(name)}"></option>`)
      .join('')}</datalist>
    <div id="entry-category">${categoryField(e.categoryId, type)}</div>
    <div id="entry-method">${methodField(e.paymentMethodId, type, Boolean(source && source.paymentMethodId === null))}</div>
    <label class="field-date">Data<input name="date" type="date" required value="${date}"></label>
    <div class="paid-field"><label class="check-label"><input name="paid" type="checkbox" ${paid ? 'checked' : ''}> <span id="paid-label">${hint.label}</span></label><p class="field-hint" id="paid-hint">${hint.hint}</p></div>
    <details class="entry-details"${source?.seriesId ? ' open' : ''}><summary>Parcelar, repetir e mais opções</summary>
      <label>Conta<select name="walletId">${walletOptions(e.walletId)}</select></label>
      ${
        source
          ? seriesEdit
          : `<label>Frequência<select name="seriesMode"><option value="single">Uma vez</option><option value="installments">Parcelar o valor total</option><option value="repeat">Repetir valor mensalmente</option></select></label><div class="series-config" hidden><label>Número de parcelas ou meses<input name="seriesCount" type="number" inputmode="numeric" min="2" max="120" value="2" disabled></label><p class="series-preview" id="series-preview" aria-live="polite"></p><p class="muted">Parcelas dividem o total. Repetições usam o mesmo valor todo mês; só a primeira pode já estar paga.</p></div>`
      }
      ${noteField(original?.observation)}
    </details>`;
  }
  function openEntry(id, copy = false) {
    const original = state.entries.find((e) => e.id === id);
    const source = copy ? null : original;
    const type = original?.type ?? 'expense';
    const defaults = entryDefaults(type);
    const date = original?.date ?? today();
    const e = original ?? defaults;
    showForm(
      'entry',
      copy ? 'Copiar lançamento' : source ? 'Editar lançamento' : 'Novo lançamento',
      entryFormBody(original, source, copy, e, type, date),
      { id: source?.id ?? crypto.randomUUID(), isNew: !source, source },
    );
    updateEntryHints();
    $('#financial-form [name=amount]').focus();
  }
  // Textos e prévias que dependem das escolhas: tipo, forma de pagamento, pago e parcelas.
  function updateEntryHints() {
    const form = $('#financial-form');
    if (form.dataset.kind !== 'entry') return;
    const type = form.querySelector('[name=type]:checked')?.value ?? 'expense';
    const method = state.methods.find((m) => m.id === form.elements.paymentMethodId?.value);
    const copy = paidCopy({
      type,
      isCredit: isCreditMethod(method),
      paid: form.elements.paid.checked,
    });
    $('#paid-label').textContent = copy.label;
    $('#paid-hint').textContent = copy.hint;
    const mode = form.elements.seriesMode?.value;
    if (!mode) return;
    const single = mode === 'single';
    form.elements.seriesCount.disabled = single;
    form.querySelector('.series-config').hidden = single;
    if (single) return;
    let amount = NaN;
    try {
      amount = cents(form.elements.amount.value);
    } catch {
      /* A prévia só aparece com um valor válido. */
    }
    const preview = seriesPreview({
      amount,
      date: form.elements.date.value,
      mode,
      count: Number(form.elements.seriesCount.value),
    });
    $('#series-preview').textContent = preview
      ? seriesSummary(preview, mode)
      : 'Informe valor, data e de 2 a 120 parcelas ou meses.';
  }
  // Status exibido nas listas: crédito não é "Pago", é um gasto lançado no crédito.
  function paidWord(e) {
    if (e.type === 'income') return 'Recebido';
    return isCreditMethod(state.methods.find((m) => m.id === e.paymentMethodId))
      ? 'No crédito'
      : 'Pago';
  }
  function openWallet(id) {
    const w = state.wallets?.find((w) => w.id === id);
    showForm(
      'wallet',
      w ? 'Editar conta' : 'Nova conta',
      `${field('Nome', 'name', w?.name ?? '', 'text', 'required maxlength="80"')}${field('Saldo inicial (R$)', 'amount', decimal(w?.openingBalance ?? 0), 'text', 'required inputmode="decimal"')}${field('Data do saldo inicial', 'date', w?.openingDate ?? today(), 'date', 'required')}<p class="muted">Informe o saldo antes dos movimentos dessa data. Esse valor não é uma receita. Saldos consideram somente movimentos vinculados à conta.</p>`,
      { id: w?.id ?? crypto.randomUUID(), source: w },
    );
  }
  function openTransfer() {
    if ((state.wallets ?? []).filter((w) => w.active).length < 2)
      throw Error('Cadastre duas contas ativas para transferir.');
    showForm(
      'transfer',
      'Transferir entre contas',
      `<label>De<select name="fromWalletId" required>${walletOptions()}</select></label><label>Para<select name="toWalletId" required>${walletOptions()}</select></label>${field('Valor (R$)', 'amount', '', 'text', 'required inputmode="decimal"')}${field('Data', 'date', today(), 'date', 'required')}<p class="muted">Transferências movimentam os saldos; não são receitas nem despesas.</p>`,
      { id: crypto.randomUUID() },
    );
  }
  function walletsPage() {
    return (
      `<div class="workspace-buttons"><button class="primary" data-wallet-new>${icon('plus')} Nova conta</button><button class="secondary" data-transfer>Transferir</button></div>` +
      (state.wallets ?? [])
        .map((w) =>
          panel(
            w.name,
            w.active ? 'Conta ativa' : 'Arquivada',
            `<strong class="wealth-value">${money(walletBalance(state, w.id, today()))}</strong><small>Saldo atual: inicial de ${dateName(w.openingDate)} mais os movimentos vinculados até hoje.</small><div class="workspace-buttons"><button class="text-button" data-wallet-edit="${esc(w.id)}">Editar</button><button class="text-button" data-wallet-toggle="${esc(w.id)}">${w.active ? 'Arquivar' : 'Reativar'}</button></div>`,
          ),
        )
        .join('') +
      (!(state.wallets ?? []).length
        ? empty(
            'Cadastre sua primeira conta para acompanhar o saldo. Não há dados bancários automáticos.',
          )
        : '') +
      panel(
        'Transferências',
        'Estes movimentos não criam receitas ou despesas.',
        (state.moves ?? [])
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, 20)
          .map(
            (m) =>
              `<div class="old-pending-row"><div><strong>Transferência</strong><small>${dateName(m.date)} · ${money(m.amount)}</small></div><button class="text-button" data-move-delete="${esc(m.id)}">Desfazer</button></div>`,
          )
          .join('') || empty('Nenhum movimento registrado.'),
      )
    );
  }
  function fixedVersion(a, m) {
    return a.versions.filter((v) => v.from <= m).at(-1) || a.versions[0];
  }
  function openFixed(id) {
    const a = state.fixedAccounts.find((a) => a.id === id),
      v = a ? fixedVersion(a, month) : null;
    const from = a ? (month < a.startMonth ? a.startMonth : month) : month;
    showForm(
      'fixed',
      a ? 'Editar conta / reajustar' : 'Nova conta fixa',
      `${field('Nome da conta', 'name', a?.name || '', 'text', 'required maxlength="80"')}<fieldset class="form-section"><legend>Valor e vencimento</legend><div class="form-grid">${field('Valor mensal (R$)', 'amount', v ? decimal(v.amount) : '', 'text', 'required inputmode="decimal"')}${field('Dia do vencimento', 'dueDay', v?.dueDay || 5, 'number', 'required min="1" max="31"')}</div></fieldset><fieldset class="form-section"><legend>Categoria e pagamento</legend>${categoryField(v?.categoryId, 'expense')}${methodField(v?.paymentMethodId)}</fieldset><fieldset class="form-section"><legend>Período</legend><div class="form-grid">${field('Mês de início', 'startMonth', a?.startMonth || month, 'month', a ? 'readonly required' : 'required')}${field('Término (opcional)', 'endMonth', a?.endMonth || '', 'month')}</div>${a ? field('Aplicar alterações a partir de', 'from', from, 'month', 'required') : '<p class="muted">Vale a partir do mês de início. Dia 31 em mês curto usa o último dia.</p>'}${a ? '<p class="muted">Altera competências em aberto. Pagamentos já registrados não mudam.</p>' : ''}</fieldset>${noteField(a?.observation)}`,
      { id: a?.id || crypto.randomUUID() },
    );
  }
  // Valor só desta competência: os outros meses e as vigências continuam iguais.
  function openAdjust(id) {
    const r = fixedRows(state, month).find((r) => r.accountId === id);
    if (!r) throw Error('Competência não encontrada.');
    showForm(
      'adjust',
      'Ajustar só este mês',
      `<p class="muted">${esc(r.name)} em ${monthName()}. Os outros meses não mudam.</p>${field('Valor deste mês (R$)', 'amount', decimal(r.amount), 'text', 'required inputmode="decimal"')}${noteField('')}`,
      { id, month, submitLabel: 'Salvar ajuste' },
    );
  }
  function openPayment(id, partial = false) {
    const r = fixedRows(state, month).find((r) => r.accountId === id);
    if (!r) throw Error('Competência não encontrada.');
    const wallet = state.wallets?.length
      ? `<label>Debitar da conta<select name="walletId">${walletOptions()}</select></label>`
      : '';
    if (!partial) {
      // Pagamento rápido: quita o restante hoje com um toque; valor parcial abre o formulário completo.
      showForm(
        'pay',
        esc(r.name),
        `<p class="muted">Vence ${dateName(r.date)} · restante ${money(r.remainingAmount)}</p><input type="hidden" name="amount" value="${decimal(r.remainingAmount)}"><input type="hidden" name="date" value="${today()}">${wallet}<button type="button" class="text-button" data-pay-partial="${esc(id)}">Pagar outro valor</button>`,
        { id, month, submitLabel: `Pagar ${money(r.remainingAmount)}` },
      );
      return;
    }
    showForm(
      'pay',
      esc(r.name),
      `<p class="muted">Restante ${money(r.remainingAmount)}</p><div class="form-grid">${field('Valor pago (R$)', 'amount', decimal(r.remainingAmount), 'text', 'required inputmode="decimal"')}${field('Data real do pagamento', 'date', today(), 'date', 'required')}</div>${wallet}<label class="check-label"><input name="settle" type="checkbox"> Dispensar a diferença restante</label><p class="muted">Marque só se o restante não será pago.</p>${noteField(r.observation)}`,
      { id, month },
    );
  }
  function openDetails(id) {
    const a = state.fixedAccounts.find((a) => a.id === id);
    const payments = Object.entries(state.occurrences)
      .filter(([key, r]) => key.startsWith(id + ':') && r.payment)
      .sort(([a], [b]) => b.localeCompare(a));
    const current = fixedRows(state, month).find((r) => r.accountId === id);
    const canSkip = Boolean(current && !current.paid && !current.paidAmount);
    const canDelete = payments.length === 0;
    const detailActions = `<div class="detail-actions"><button class="secondary" data-fixed-action="edit" data-id="${id}">Editar</button>${canSkip ? `<button class="secondary" data-fixed-action="adjust" data-id="${id}">Ajustar só este mês</button>` : ''}${current?.paidAmount ? `<button class="secondary" data-fixed-action="undo" data-id="${id}">Desfazer pagamento</button>` : ''}${canSkip ? `<button class="secondary" data-fixed-action="skip" data-id="${id}">Excluir este mês</button>` : ''}${a.endMonth ? '' : `<button class="secondary" data-fixed-action="end" data-id="${id}">Encerrar recorrência</button>`}${canDelete ? `<button class="secondary danger-action" data-fixed-action="delete" data-id="${id}">Excluir conta</button>` : ''}</div>`;
    $('#fixed-detail-content').innerHTML =
      `<div class="dialog-heading"><h2>${esc(a.name)}</h2><button class="icon-button" data-close aria-label="Fechar">${icon('close')}</button></div><p class="muted">Mensal desde ${a.startMonth}${a.endMonth ? ' · encerrada após ' + a.endMonth : ''}</p>${detailActions}<h3>Valores por vigência</h3><div class="version-history">${a.versions.map((v) => `<p><strong>${v.from}</strong> · ${money(v.amount)} · dia ${v.dueDay}<small>${esc(category(v.categoryId).name)} · ${esc(method(v.paymentMethodId))}</small></p>`).join('')}</div><h3>Pagamentos registrados</h3>${payments.length ? payments.map(([key, r]) => `<p class="payment-history"><strong>Competência ${key.slice(key.lastIndexOf(':') + 1)}</strong><br>${money(r.payment.amount)} · total pago · último registro em ${dateName(r.payment.date)}${r.payment.history ? r.payment.history.map((h) => `<small>${dateName(h.date)} · ${money(h.amount)}${h.observation ? ' · ' + esc(h.observation) : ''}</small>`).join('') : ''}<small>${esc(category(r.payment.snapshot.categoryId).name)} · ${esc(method(r.payment.snapshot.paymentMethodId))}</small></p>`).join('') : empty('Nenhum pagamento registrado.')}`;
    $('#fixed-detail').showModal();
  }
  function openCatalog(kind) {
    catalogKind = kind;
    catalogFilter = 'active';
    $('#catalog-title').textContent =
      kind === 'categories' ? 'Categorias financeiras' : 'Formas de pagamento';
    $('#catalog-id').value = '';
    $('#catalog-name').value = '';
    $('#catalog-type').disabled = false;
    $('#catalog-type-label').hidden = kind !== 'categories';
    $('#catalog-error').textContent = '';
    $('#catalog-return').hidden = !$('#financial-dialog').open;
    renderCatalog();
    $('#catalog-dialog').showModal();
  }
  function renderCatalog() {
    const all = state[catalogKind],
      active = all.filter((c) => c.active),
      archived = all.filter((c) => !c.active),
      shown = catalogFilter === 'archived' ? archived : active;
    $('#catalog-count-active').textContent = `(${active.length})`;
    $('#catalog-count-archived').textContent = `(${archived.length})`;
    document.querySelectorAll('[data-catalog-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.catalogFilter === catalogFilter));
    });
    $('#catalog-list').innerHTML = shown.length
      ? shown
          .map(
            (c) =>
              `<div class="catalog-row"><div><strong>${esc(c.name)}</strong><small>${catalogKind === 'categories' ? (c.type === 'income' ? 'Receita' : 'Despesa') + ' · ' : ''}${c.active ? 'Ativa' : 'Arquivada'}</small></div><div class="catalog-actions"><button class="text-button" data-catalog-edit="${c.id}">Renomear</button><button class="text-button" data-catalog-toggle="${c.id}">${c.active ? 'Arquivar' : 'Reativar'}</button></div></div>`,
          )
          .join('')
      : `<p class="muted catalog-empty">${catalogFilter === 'archived' ? 'Nenhum cadastro arquivado.' : 'Nenhum cadastro ativo.'}</p>`;
  }
  $('#catalog-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-catalog-filter]');
    if (!b) return;
    catalogFilter = b.dataset.catalogFilter;
    renderCatalog();
  });
  function refreshFormCatalogs() {
    const cat = $('#financial-form select[name=categoryId]');
    if (cat) {
      const current = cat.value || cat.dataset.current;
      cat.innerHTML = catalogOptions('categories', current, cat.dataset.categoryType);
    }
    const m = $('#financial-form select[name=paymentMethodId]');
    if (m) {
      const current = m.value || m.dataset.current;
      m.innerHTML = catalogOptions('methods', current, undefined, m.required);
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
  $('#export-finance').onclick = () => {
    try {
      downloadJson('vertice-financeiro-' + today() + '.json', createBackup(state));
      $('#finance-backup-status').textContent =
        'Backup exportado. Guarde o arquivo em um lugar seguro.';
    } catch (error) {
      $('#finance-backup-status').textContent = error.message;
    }
  };
  $('#import-finance').onclick = () => {
    $('#finance-backup-file').value = '';
    $('#finance-backup-file').click();
  };
  $('#finance-backup-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > BACKUP_LIMIT) throw Error('Use um backup de até 5 MB.');
      const notes = [];
      const imported = readBackup(await file.text(), notes);
      showForm(
        'restore',
        'Restaurar backup financeiro',
        `<p>O arquivo contém <strong>${imported.entries.length} lançamentos</strong>, <strong>${imported.fixedAccounts.length} contas fixas</strong> e <strong>${imported.goals.length} metas</strong>.</p>${notes.map((n) => `<p class="muted">${esc(n)}</p>`).join('')}<p>Ao confirmar, o financeiro do espaço ativo será substituído. Uma cópia dos dados atuais será guardada antes da troca. As listas de compras permanecem separadas.</p>`,
        { imported },
      );
      $('#finance-backup-status').textContent = 'Confira o conteúdo e confirme a restauração.';
    } catch (error) {
      $('#finance-backup-status').textContent = error.message;
    }
  };
  $('#export-before-restore').onclick = async () => {
    try {
      const previous = (await workspaceClient?.db.workspaceMeta.get('finance-before-restore'))
        ?.value;
      const raw = previous ? JSON.stringify(previous) : null;
      if (!raw) throw Error('Não há cópia anterior disponível.');
      downloadJson('vertice-financeiro-antes-da-restauracao.json', createBackup(JSON.parse(raw)));
    } catch (error) {
      $('#finance-backup-status').textContent = error.message;
    }
  };
  try {
    $('#export-before-restore').hidden =
      !(await workspaceClient?.db.workspaceMeta.get('finance-before-restore'));
  } catch {
    /* Existing recovery screen handles unavailable storage. */
  }
  $('#export-finance').disabled = Boolean(loadError);
  $('#import-finance').disabled = Boolean(loadError);
  $('#new-entry').onclick = () =>
    view === 'fixed' ? openFixed() : view === 'goals' ? openGoal() : openEntry();
  const FIELD_NAMES = {
    amount: 'Valor',
    name: 'Descrição',
    categoryId: 'Categoria',
    paymentMethodId: 'Forma de pagamento',
    date: 'Data',
    seriesCount: 'Número de parcelas',
  };
  $('#financial-form').addEventListener(
    'invalid',
    (e) => {
      const details = e.target.closest('details');
      if (details) details.open = true;
      e.target.setAttribute('aria-invalid', 'true');
      // Os eventos "invalid" chegam em sequência; o resumo usa todos os campos inválidos de uma vez.
      queueMicrotask(() => {
        const missing = [
          ...$('#financial-form').querySelectorAll(
            'input:invalid, select:invalid, textarea:invalid',
          ),
        ].map((f) => FIELD_NAMES[f.name] ?? f.name);
        if (missing.length)
          $('#financial-error').textContent = 'Confira: ' + [...new Set(missing)].join(', ') + '.';
        $('#financial-form')
          .querySelector('input:invalid, select:invalid, textarea:invalid')
          ?.focus();
      });
    },
    true,
  );
  $('#financial-form').addEventListener('input', (e) => {
    e.target.removeAttribute('aria-invalid');
    if (['amount', 'date', 'seriesCount'].includes(e.target.name)) updateEntryHints();
  });
  let savingFinancial = false;
  $('#financial-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (savingFinancial) return;
    savingFinancial = true;
    const submit = e.target.querySelector('button[type=submit]');
    submit.disabled = true;
    const submitLabel = submit.textContent;
    submit.textContent = 'Salvando…';
    e.target.setAttribute('aria-busy', 'true');
    const f = new FormData(e.target),
      get = (k) => String(f.get(k) || ''),
      context = editing;
    try {
      const entryAmount = context.kind === 'entry' ? cents(get('amount')) : 0;
      const entrySaved =
        context.kind === 'entry'
          ? `${get('type') === 'income' ? 'Receita' : 'Despesa'} de ${money(entryAmount)} ${context.source ? 'atualizada' : 'registrada'}. Acompanhe a sincronização.`
          : '';
      if (context.kind === 'restore') {
        state = await store.restore(context.imported);
        render();
        $('#financial-dialog').close();
        $('#finance-backup-status').textContent =
          'Backup restaurado. A cópia anterior está disponível para download.';
        $('#export-before-restore').hidden = false;
        toast('Backup restaurado. Acompanhe o envio na sincronização.');
        return;
      }
      await transact(
        (s) => {
          if (context.kind === 'monthly-limit')
            saveMonthlyLimit(
              s,
              context.month,
              get('amount').trim() ? cents(get('amount'), { allowZero: true }) : null,
            );
          else if (context.kind === 'wallet')
            saveWallet(s, {
              id: context.id,
              name: get('name'),
              openingBalance:
                cents(get('amount').replace(/^-/, ''), { allowZero: true }) *
                (get('amount').trim().startsWith('-') ? -1 : 1),
              openingDate: get('date'),
              active: context.source?.active ?? true,
            });
          else if (context.kind === 'transfer')
            saveMove(s, {
              id: context.id,
              kind: 'transfer',
              fromWalletId: get('fromWalletId'),
              toWalletId: get('toWalletId'),
              amount: cents(get('amount')),
              date: get('date'),
            });
          else if (context.kind === 'entry')
            saveLedgerEntry(
              s,
              {
                id: context.id,
                name: get('name'),
                amount: entryAmount,
                date: get('date'),
                categoryId: get('categoryId'),
                paymentMethodId: get('paymentMethodId') || null,
                type: get('type'),
                paid: f.has('paid'),
                observation: get('observation'),
                ...(context.source?.seriesId
                  ? Object.fromEntries(
                      ['seriesId', 'seriesKind', 'seriesIndex', 'seriesCount'].map((k) => [
                        k,
                        context.source[k],
                      ]),
                    )
                  : {}),
                ...(get('walletId') ? { walletId: get('walletId') } : {}),
              },
              { mode: get('seriesMode') || 'single', count: Number(get('seriesCount') || 1) },
            );
          else if (context.kind === 'fixed')
            saveFixed(s, {
              id: context.id,
              name: get('name'),
              amount: cents(get('amount')),
              startMonth: get('startMonth'),
              endMonth: get('endMonth') || null,
              from: get('from') || get('startMonth'),
              dueDay: Number(get('dueDay')),
              categoryId: get('categoryId'),
              paymentMethodId: get('paymentMethodId') || null,
              observation: get('observation'),
            });
          else if (context.kind === 'pay')
            payFixed(s, context.id, context.month, {
              date: get('date'),
              amount: cents(get('amount')),
              observation: get('observation'),
              settle: f.has('settle'),
              walletId: get('walletId') || null,
            });
          else if (context.kind === 'adjust')
            adjustFixed(s, context.id, context.month, cents(get('amount')), get('observation'));
          else if (context.kind === 'end') endFixed(s, context.id, get('endMonth'));
          else if (context.kind === 'budget')
            saveBudget(
              s,
              context.month,
              context.id,
              get('amount').trim() ? cents(get('amount'), { allowZero: true }) : null,
            );
          else if (context.kind === 'goal-edit')
            saveGoal(s, {
              id: context.id,
              name: get('name'),
              target: cents(get('target')),
              subtitle: get('subtitle'),
              openingAmount: get('openingAmount')
                ? cents(get('openingAmount'), { allowZero: true })
                : 0,
            });
          else if (context.kind === 'goal')
            saveContribution(s, context.id, {
              id: context.contributionId,
              amount: cents(get('amount')),
              date: get('date'),
            });
        },
        context.kind === 'entry' ? entrySaved : 'Salvo. Acompanhe a sincronização.',
      );
      $('#financial-dialog').close();
    } catch (error) {
      $('#financial-error').textContent = error.message;
      $('#financial-error').scrollIntoView({ block: 'nearest' });
    } finally {
      savingFinancial = false;
      if (submit.isConnected) {
        submit.disabled = false;
        submit.textContent = submitLabel;
      }
      e.target.removeAttribute('aria-busy');
    }
  });
  $('#catalog-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#catalog-id').value || crypto.randomUUID();
    try {
      await transact(
        (s) =>
          saveCatalog(s, catalogKind, {
            id,
            name: $('#catalog-name').value,
            type: $('#catalog-type').value,
          }),
        'Cadastro salvo.',
      );
      $('#catalog-id').value = '';
      $('#catalog-name').value = '';
      $('#catalog-type').disabled = false;
      $('#catalog-error').textContent = '';
      renderCatalog();
      refreshFormCatalogs();
      // Com o lançamento aberto, o cadastro novo fica escolhido ao voltar.
      const select = $(
        '#financial-form select[name=' +
          (catalogKind === 'categories' ? 'categoryId' : 'paymentMethodId') +
          ']',
      );
      if (select && [...select.options].some((o) => o.value === id)) {
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } catch (error) {
      $('#catalog-error').textContent = error.message;
    }
  });
  $('#prev-month').onclick = () => changeMonth(-1);
  $('#next-month').onclick = () => changeMonth(1);
  function changeMonth(n) {
    const d = new Date(month + '-15T12:00:00');
    d.setMonth(d.getMonth() + n);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (validMonth(next)) {
      month = next;
      render();
    }
  }
  listen(document, 'input', (e) => {
    if (e.target.id === 'search') {
      filters.query = e.target.value;
      renderTransactions();
    }
  });
  listen(document, 'change', (e) => {
    if (e.target.dataset.filter === 'show') {
      setShow(e.target.value);
      render();
    } else if (e.target.dataset.filter) {
      filters[e.target.dataset.filter] = e.target.value;
      renderTransactions();
    }
    if (e.target.name === 'type' && e.target.closest('#financial-form')) {
      const type = e.target.value;
      const defaults = entryDefaults(type);
      const old = editing?.isNew ? defaults.paymentMethodId : $('#entry-method select').value;
      $('#entry-category').innerHTML = categoryField(
        editing?.isNew ? defaults.categoryId : $('#entry-category select').value,
        type,
      );
      $('#entry-method').innerHTML = methodField(
        old,
        type,
        state.entries.find((r) => r.id === editing?.id)?.paymentMethodId === null,
      );
      updateEntryHints();
    }
    if (
      e.target.closest?.('#financial-form') &&
      (e.target.name === 'paymentMethodId' ||
        e.target.name === 'paid' ||
        e.target.name === 'seriesMode')
    )
      updateEntryHints();
    if (e.target.name === 'name' && editing?.isNew && editing.kind === 'entry') {
      const type = $('#financial-form [name=type]:checked').value;
      const previous = state.entries.find(
        (r) =>
          r.type === type &&
          r.name.trim().toLocaleLowerCase('pt-BR') ===
            e.target.value.trim().toLocaleLowerCase('pt-BR'),
      );
      if (previous && state.categories.some((c) => c.id === previous.categoryId && c.active))
        $('#entry-category select').value = previous.categoryId;
    }
  });
  listen(document, 'click', async (e) => {
    document.querySelectorAll('.row-menu[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.open = false;
    });
    const b = e.target.closest('button');
    if (!b) return;
    try {
      if (b.hasAttribute('data-clear-filters')) {
        Object.assign(filters, {
          query: '',
          type: 'all',
          category: 'all',
          method: 'all',
          status: 'all',
          source: 'all',
        });
        render();
      }
      if (b.hasAttribute('data-close')) {
        b.closest('dialog').close();
        return;
      }
      if (b.dataset.categoryHistory || b.hasAttribute('data-pending-history')) {
        Object.assign(filters, {
          query: '',
          category: b.dataset.categoryHistory || 'all',
          method: 'all',
          status: b.hasAttribute('data-pending-history') ? 'pending' : 'all',
          source: 'all',
          type: 'expense',
        });
        view = 'transactions';
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (b.dataset.view) {
        view = b.dataset.view === 'planning' ? planningView : b.dataset.view;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (b.hasAttribute('data-monthly-limit'))
        showForm(
          'monthly-limit',
          'Limite total do mês',
          field(
            'Limite (R$)',
            'amount',
            state.monthlyLimits?.[month] != null ? decimal(state.monthlyLimits[month]) : '',
            'text',
            'inputmode="decimal"',
          ) +
            '<p class="muted">Vazio remove o limite; zero é válido. Limites por categoria não mudam.</p>',
          { month },
        );
      if (
        b.dataset.seriesStop &&
        confirm(
          'Excluir esta e as próximas parcelas/repetições em aberto? Valores já pagos serão preservados.',
        )
      ) {
        await transact(
          (s) => stopSeries(s, b.dataset.seriesStop),
          'Série encerrada; pagamentos preservados.',
        );
        $('#financial-dialog').close();
      }
      if (b.hasAttribute('data-wallet-new')) openWallet();
      if (b.dataset.walletEdit) openWallet(b.dataset.walletEdit);
      if (b.hasAttribute('data-transfer')) openTransfer();
      if (b.dataset.walletToggle)
        await transact((s) => {
          const w = s.wallets.find((w) => w.id === b.dataset.walletToggle);
          w.active = !w.active;
        }, 'Conta atualizada. O histórico foi preservado.');
      if (b.dataset.moveDelete && confirm('Desfazer este movimento? Os saldos serão recalculados.'))
        await transact((s) => {
          s.moves = s.moves.filter((m) => m.id !== b.dataset.moveDelete);
        }, 'Movimento desfeito.');
      if (b.id === 'download-preserved') await downloadPreserved();
      if (b.id === 'retry-load') window.location.reload();
      if (loadError) return;
      if (b.dataset.catalog) openCatalog(b.dataset.catalog);
      if (b.dataset.catalogEdit) {
        const c = state[catalogKind].find((c) => c.id === b.dataset.catalogEdit);
        $('#catalog-id').value = c.id;
        $('#catalog-name').value = c.name;
        if (catalogKind === 'categories') {
          $('#catalog-type').value = c.type;
          $('#catalog-type').disabled = true;
        }
        $('#catalog-name').focus();
      }
      if (b.id === 'catalog-new') {
        $('#catalog-id').value = '';
        $('#catalog-name').value = '';
        $('#catalog-type').disabled = false;
      }
      if (b.dataset.catalogToggle) {
        await transact(
          (s) => toggleCatalog(s, catalogKind, b.dataset.catalogToggle),
          'Cadastro atualizado; o histórico foi preservado.',
        );
        renderCatalog();
        refreshFormCatalogs();
      }
      if (b.dataset.entryEdit) openEntry(b.dataset.entryEdit);
      if (b.dataset.fixedOpen) openDetails(b.dataset.fixedOpen);
      if (b.dataset.entryCopy) openEntry(b.dataset.entryCopy, true);
      if (
        b.dataset.entryDelete &&
        confirm(
          'Excluir o lançamento “' +
            state.entries.find((r) => r.id === b.dataset.entryDelete)?.name +
            '”? Essa ação não pode ser desfeita.',
        )
      )
        await transact((s) => {
          deleteLedgerEntry(s, b.dataset.entryDelete);
        }, 'Lançamento excluído.');
      if (b.hasAttribute('data-new-entry')) openEntry();
      if (b.hasAttribute('data-new-fixed')) openFixed();
      if (b.dataset.payPartial) openPayment(b.dataset.payPartial, true);
      if (b.dataset.fixedAction) {
        const id = b.dataset.id,
          action = b.dataset.fixedAction;
        if (action === 'details') openDetails(id);
        else {
          $('#fixed-detail').close();
          if (action === 'edit') openFixed(id);
          else if (action === 'pay') openPayment(id);
          else if (action === 'adjust') openAdjust(id);
          else if (action === 'undo') {
            if (
              confirm(
                'Desfazer os pagamentos de ' + monthName() + '? A conta volta a ficar pendente.',
              )
            )
              await transact((s) => undoFixed(s, id, month), 'Pagamento desfeito.');
          } else if (action === 'skip') {
            if (confirm('Excluir a cobrança de ' + monthName() + '? Os outros meses continuam.'))
              await transact((s) => skipFixed(s, id, month), 'Cobrança deste mês excluída.');
          } else if (action === 'delete') {
            if (
              confirm(
                'Excluir esta conta? Ela some de todos os meses. Essa ação não pode ser desfeita.',
              )
            )
              await transact((s) => deleteFixedAccount(s, id), 'Conta excluída.');
          } else if (action === 'end') {
            const a = state.fixedAccounts.find((a) => a.id === id);
            showForm(
              'end',
              'Encerrar recorrência',
              `<p class="muted">Sem pendências após o último mês. Pagamentos anteriores são mantidos.</p>${field('Último mês da conta', 'endMonth', a.endMonth || month, 'month', 'required')}`,
              { id },
            );
          }
        }
      }
      if (b.dataset.budget)
        showForm(
          'budget',
          'Limite de ' + esc(category(b.dataset.budget).name),
          `<p class="muted">O limite vale somente para ${monthName()}. Deixe vazio para remover o limite.</p>${field('Limite (R$)', 'amount', budgetsFor(state, month)[b.dataset.budget] != null ? decimal(budgetsFor(state, month)[b.dataset.budget]) : '', 'text', 'inputmode="decimal"')}`,
          { id: b.dataset.budget, month },
        );
      if (b.dataset.goalEdit) openGoal(b.dataset.goalEdit);
      if (b.dataset.goalDelete && confirm('Excluir esta meta e seu histórico de aportes?'))
        await transact((s) => removeGoal(s, b.dataset.goalDelete), 'Meta excluída.');
      if (b.dataset.goal) openContribution(b.dataset.goal);
      if (b.dataset.goalHistory) openGoalHistory(b.dataset.goalHistory);
      if (b.dataset.contributionEdit)
        openContribution(b.dataset.goalId, b.dataset.contributionEdit);
      if (
        b.dataset.contributionDelete &&
        confirm('Desfazer este aporte? O valor será retirado apenas da meta.')
      ) {
        await transact(
          (s) => removeContribution(s, b.dataset.goalId, b.dataset.contributionDelete),
          'Aporte desfeito.',
        );
        openGoalHistory(b.dataset.goalId);
      }
      if (b.dataset.reviewMonth) {
        month = b.dataset.reviewMonth;
        view = 'transactions';
        filters.query = '';
        filters.category = 'all';
        filters.method = 'all';
        filters.status = 'pending';
        filters.source = 'all';
        filters.type = 'expense';
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (
        b.id === 'copy-budget' &&
        confirm(
          'Copiar os limites de ' +
            monthName(adjacentMonth(month, -1)) +
            ' para ' +
            monthName() +
            '? Os limites deste mês serão substituídos.',
        )
      )
        await transact(
          (s) => copyPreviousBudget(s, month),
          'Limites copiados somente para este mês.',
        );
    } catch (error) {
      if ($('#catalog-dialog').open) $('#catalog-error').textContent = error.message;
      else toast(error.message);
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
  render();
  finishAppLoading();

  unsubscribers.push(
    workspaceClient?.onChange(async () => {
      try {
        const next = await workspaceClient.finance();
        if (next.revision === state?.revision) return;
        if ($('#financial-dialog').open || $('#catalog-dialog').open || $('#goal-history').open) {
          toast('O financeiro mudou. Revise antes de salvar.');
          return;
        }
        state = await store.load();
        render();
      } catch (error) {
        toast(error.message);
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
