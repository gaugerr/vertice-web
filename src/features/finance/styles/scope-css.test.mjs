import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeFinanceCss } from '../../../../tools/scope-finance-css.mjs';

test('envolve regras em @scope e mantém keyframes fora', () => {
  const out = scopeFinanceCss(
    ':root{--a:1}body{margin:0}@keyframes x{from{opacity:0}to{opacity:1}}@media (max-width:600px){button{color:red}}',
  );
  assert.match(out, /^@keyframes x\{from\{opacity:0\}to\{opacity:1\}\}/);
  assert.match(out, /@scope \(\.finance-root\) \{\n:scope\{--a:1\}:scope\{margin:0\}@media/);
  assert.ok(out.indexOf('@scope') > out.indexOf('@keyframes'));
});

test('não confunde chaves em strings e remove body da área', () => {
  const out = scopeFinanceCss(
    'a::after{content:"}{"}body:is(.area-finance, .area-settings, .area-shared) #finance-tabs{x:y}',
  );
  assert.match(out, /a::after\{content:"\}\{"\}#finance-tabs\{x:y\}/);
});

test('mantém @property fora mesmo depois de comentário', () => {
  const out = scopeFinanceCss(
    '/* tom */\n@property --tone{syntax:"<color>";inherits:true;initial-value:red}a{b:c}',
  );
  assert.ok(out.indexOf('@property') < out.indexOf('@scope'));
});

test('a raiz faz o papel do main#main da casca antiga', () => {
  const out = scopeFinanceCss(
    'body.area-finance main#main,body.area-shared main#main{max-width:1px}@media (max-width:640px){body:is(.area-finance, .area-settings, .area-shared) main#main{padding:0}}',
  );
  assert.match(
    out,
    /:scope,:scope\{max-width:1px\}@media \(max-width:640px\)\{:scope\{padding:0\}\}/,
  );
});
