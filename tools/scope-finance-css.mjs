// Isola o CSS do Financeiro (previews/controle-financeiro/*.css) dentro de `.finance-root`
// no app principal. A preview copia os arquivos sem passar por aqui.
const OUTSIDE = /^@(-webkit-)?(keyframes|property|font-face|import|charset)\b/;

// Divide em regras de nível superior, respeitando comentários e strings.
function statements(css) {
  const out = [];
  let depth = 0,
    start = 0,
    quote = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '/' && css[i + 1] === '*') i = css.indexOf('*/', i + 2) + 1 || css.length;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      out.push(css.slice(start, i + 1));
      start = i + 1;
    } else if (c === ';' && depth === 0) {
      out.push(css.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (css.slice(start).trim()) out.push(css.slice(start));
  return out;
}

export function scopeFinanceCss(css) {
  const outside = [],
    inside = [];
  for (const rule of statements(css))
    (OUTSIDE.test(rule.replace(/^(\s|\/\*[^]*?\*\/)+/, '')) ? outside : inside).push(rule);
  const scoped = inside
    .join('')
    .replace(/:root\b/g, ':scope')
    .replace(/(^|[\s,{};])body(?=\s*[,{])/g, '$1:scope')
    // Seletores de layout da casca antiga: dentro da raiz, o Financeiro é sempre a área ativa
    // e a própria raiz faz o papel do `main#main` (largura máxima e espaço da barra inferior).
    .replace(/body\.area-(finance|settings|shared) main#main/g, ':scope')
    .replace(/body:is\(\.area-finance, \.area-settings, \.area-shared\)\s+main#main/g, ':scope')
    .replace(/body:is\(\.area-finance, \.area-settings, \.area-shared\)\s+/g, '');
  return `${outside.join('')}\n@scope (.finance-root) {\n${scoped}\n}\n`;
}

export function financeScopePlugin() {
  return {
    name: 'finance-scope-css',
    enforce: 'pre',
    transform(code, id) {
      if (!/previews\/controle-financeiro\/[\w-]+\.css$/.test(id.split('?')[0])) return null;
      return { code: scopeFinanceCss(code), map: null };
    },
  };
}
