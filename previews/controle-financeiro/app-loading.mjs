// Encerra o esqueleto inicial: só depois disso os controles do topo e o conteúdo ficam acessíveis.
export function finishAppLoading() {
  document.documentElement.removeAttribute('data-app-loading');
  for (const el of document.querySelectorAll('#menu-toggle, .area-strip, #main'))
    el.removeAttribute('inert');
}
