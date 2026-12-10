# Validação da entrega de acesso

> **Estado atual e retomada por IA (09/11/2026):** leia [AI-HANDOFF](../AI-HANDOFF.md).
> App oficial, demonstração local e preview conectada são ambientes distintos.
> Resultados e instruções anteriores abaixo devem ser interpretados no contexto do ambiente e da data; o handoff registra as pendências atuais.

As migrações foram aplicadas somente no projeto Supabase Vértice `wqutcsjdozcukwxvkbtc`. Os nomes locais refletem as versões retornadas pelo histórico do servidor. A primeira migração foi inicialmente gerada pela CLI antes de ser aplicada pelo conector.

Permissões verificadas no projeto hospedado:

- `anon` não executa `access_license_check`.
- `authenticated` não executa `access_admin`, não insere licenças e não acessa o schema privado.
- `service_role` executa a validação e lê apenas as colunas de identidade necessárias ao vínculo.
- A rotina de infraestrutura pré-existente `rls_auto_enable` teve o privilégio de execução direta por clientes removido. Seu uso como trigger não precisa desse privilégio.
- A última verificação de segurança não retornou WARN ou ERROR. Os dois INFO de [RLS sem políticas](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) nas tabelas privadas são intencionais: clientes não têm acesso; o servidor usa uma credencial com BYPASSRLS.

A rotina `bootstrap-admin.sql` foi executada após o primeiro login real da identidade Google verificada de Gustavo. A consulta no servidor confirmou a licença ativa e o papel de administrador de `gustavojosiasg@gmail.com`. O botão administrativo usa a confirmação do servidor vinculada ao UID atual; o e-mail exibido não concede permissão.

O workflow `Access integration` inicia Supabase local, valida permissões com pgTAP, cria identidades sintéticas locais e uma chave ES256 efêmera, serve as mesmas funções Edge e roda o app compilado com acesso obrigatório. Nenhuma conta Google real, chave privada hospedada ou credencial de produção é usada no CI.

**Configuração de Auth hospedada (estado esperado e histórico de verificações).** Esperado: `external.google = true`; `external.email`, `external.phone` e `external.anonymous_users = false`; `disable_signup = false`. O cadastro precisa continuar aberto porque o primeiro login Google do comprador cria o usuário e reivindica a licença; só o provedor de Email é desligado. O teste `e2e-hosted/access.spec.ts` ("hosted Auth offers Google only…") confere esse estado. Não usar `supabase config push` para alterá-lo: ele enviaria o `config.toml` local de testes para a produção. O provedor de Email se desliga no painel (Authentication → Sign In / Providers).

- **10/12/2026, manhã (divergente):** `/auth/v1/settings` mostrava `email = true` (os outros quatro valores já corretos). Os 6 usuários existentes eram todos Google, sem cadastros por e-mail.
- **10/12/2026, 15:11 UTC (conforme):** após o proprietário desligar o provedor de Email no painel, a leitura pública de `/auth/v1/settings` confirmou `google = true`, `email = false`, `phone = false`, `anonymous_users = false` e `disable_signup = false`. Um login por senha de sondagem (credenciais inexistentes, sem criar usuário) respondeu HTTP 422 `email_provider_disabled`, e o teste hospedado acima passou contra a produção.

A geração de fixtures com senha existe somente nas ferramentas locais de teste. O produto tem apenas o botão de Google; o provedor de Email deve ser desativado no projeto hospedado conforme SETUP.md. O callback Google real permanece uma validação interativa do proprietário.

O proprietário confirmou a configuração do callback e de `ACCESS_ALLOWED_ORIGINS` para a hospedagem anterior e autorizou publicar na `main`. A produção agora compila com acesso obrigatório. A verificação do site publicado testa o bloqueio para visitantes, o callback Google e CORS/autorização das funções sem utilizar contas reais. O login real no domínio principal e a transferência das listas desse domínio continuam sendo validações interativas do proprietário; os dados originais são preservados. Não há sincronização de compras na nuvem.

## Endereço oficial atual

O domínio oficial atual é `https://app.usevertice.app.br`, na Cloudflare Pages. O workflow hospedado verifica a origem Pages do mesmo app. As validações da hospedagem anterior são registros históricos. Previews devem usar Cloudflare Pages, com callback e origem exatos autorizados no Supabase. A troca de domínio exige exportação/importação das compras locais entre origens.

## Isolamento das sessões de integração

A preparação de acesso cria identidades sintéticas e guarda suas credenciais em
`.secrets/fixtures.json`, com permissão `0600`. O helper de integração recusa qualquer
URL diferente de `http://127.0.0.1:54321`; não usa credenciais de produção.

Cada teste de compras abre uma sessão Supabase independente, obtém uma autorização
assinada válida para `http://127.0.0.1:4173` e verifica a assinatura com a chave
efêmera do job antes de iniciar o navegador. As abas do mesmo teste compartilham o
contexto; testes diferentes não compartilham refresh tokens. O encerramento da
fixture usa apenas logout local dessa sessão. Os testes de acesso também fazem um
novo login a cada entrada, inclusive para operações administrativas.

`tools/wait-access.mjs` aguarda as funções locais e verifica a assinatura; não cria
mais um arquivo de estado autenticado para a suíte inteira. O teste de regressão
compara a validação antes/depois do logout, uma sessão independente e um novo login.
Nenhum token ou senha é impresso. Traces são desativados nas suítes autenticadas
para evitar capturar headers e estado de sessão; screenshots e contexto de erros
continuam disponíveis. O modo local sem autenticação mantém seus traces habituais.

Na investigação inicial, os 45 cenários de compras falhavam também na main anterior.
Os artefatos mostravam 44 telas de renovação e uma tela de entrada, com 50 respostas
401 da validação e JWTs ainda dentro da validade. Esse resultado é a linha de base
para comparar a correção, não uma confirmação de 45 defeitos de compras distintos.

As chaves efêmeras de teste só devem ser geradas no runner ou em uma cópia descartável
do repositório. Nunca publicar a chave pública de teste no lugar da chave de produção.

## Causa reproduzida e verificação da correção (22/10/2026)

O estado autenticado era gerado antes do teste de logout do comprador e reutilizado
pela suíte de compras depois que essa sessão havia sido encerrada no servidor.
A validade criptográfica restante do JWT não garantia que a validação de acesso
aceitaria uma sessão já encerrada.

A reprodução aguarda a resposta do POST de logout, pois o bloqueio local da tela é
imediato e acontece antes de a requisição terminar. Depois dessa resposta, o token
da sessão antiga recebe 401 em `license-check`, uma sessão independente da mesma
conta continua recebendo 200 e um novo login também recebe 200. O token antigo ainda
não está expirado. A proteção de produção não foi relaxada para fazer testes passarem.

Na [execução completa de confirmação](https://github.com/gaugerr/vertice-web/actions/runs/39874217455),
os quatro cenários de acesso passaram e os testes de compras tiveram 47 aprovados,
zero falhas e os mesmos cinco pulos de ciclo offline/service worker no WebKit.
TypeScript, lint, testes unitários e build também passaram no workflow Web checks.
A correção muda a preparação e o isolamento dos testes; não altera dados, licenças,
OAuth, autorização offline, APIs ou chaves de produção.
