import { BackLink } from '../shared/ui/BackLink';
export default function PrivacyPage() {
  return (
    <main className="access-page">
      <article className="access-card">
        <h1>Privacidade no Vértice</h1>
        <p>
          Usamos sua conta Google só para confirmar seu e-mail e sua licença. Não recebemos sua
          senha nem lemos seus e-mails ou arquivos.
        </p>
        <p>
          No Supabase guardamos seu identificador Google, seu e-mail e o registro da licença. A
          administração registra liberações e revogações.
        </p>
        <p>
          Suas listas, itens e histórico de preços ficam só neste navegador. Nesta versão não há
          sincronização com a nuvem nem com outro aparelho. Limpar os dados do navegador pode apagar
          essas compras, então faça backup antes.
        </p>
        <p>
          Depois de uma validação online, o app funciona offline por até sete dias. Sair da conta
          remove a autorização deste navegador. Os dados de cada conta ficam separados.
        </p>
        <p>
          Para pedir ajuda ou excluir os dados, fale com o vendedor indicado na sua compra. Uma
          licença revogada não gera novas autorizações, mas um aparelho offline mantém o acesso até
          o prazo já concedido.
        </p>
        <BackLink to="/">Voltar ao aplicativo</BackLink>
      </article>
    </main>
  );
}
