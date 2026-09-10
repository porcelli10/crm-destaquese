/**
 * Para onde uma rota manda o visitante: a tela, o login, ou o painel.
 *
 * ## Por que isto é uma função, e não três `if` dentro do componente
 *
 * Eram três `if` dentro do `routes/Route.js`, e um deles estava errado desde
 * sempre sem ninguém ver: quem **está logado** era redirecionado para `/` em
 * qualquer rota que não fosse `isPrivate`.
 *
 * Isso é o certo para `/login`, `/signup` e `/forgetpsw` — quem já entrou não
 * tem o que fazer neles. E é errado para as páginas **públicas de verdade**: o
 * acompanhamento da O.S. (`/os/:token`) e a roleta (`/roleta/:token`), que o
 * cliente da loja abre sem login... e que quem trabalha na loja também abre,
 * logado. Para essa pessoa o link da O.S. **abria o CRM**.
 *
 * O defeito é invisível de dentro do produto: o cliente vê a O.S. normalmente.
 * Quem testa é a loja, logada, e conclui que o link está quebrado. Ficou assim
 * desde que a página pública nasceu (2026-08-13) e a roleta também (2026-08-27).
 *
 * Aqui fora ele é testável, e são só três estados.
 */
export const DESTINO = {
  TELA: "tela",
  LOGIN: "login",
  PAINEL: "painel",
};

/**
 * | | quem não entrou | quem está logado |
 * |---|---|---|
 * | `isPrivate` | `login` | `tela` |
 * | nenhum dos dois | `tela` | **`painel`** |
 * | `isPublic` | `tela` | **`tela`** |
 */
export const destinoDaRota = ({
  isAuth = false,
  isPrivate = false,
  isPublic = false,
} = {}) => {
  if (!isAuth && isPrivate) return DESTINO.LOGIN;

  /*
   * `isPublic` vence aqui, e é a única razão de ele existir: sem ele, "não é
   * privada" era lido como "é a tela de login", e toda página pública mandava o
   * usuário logado para o painel.
   */
  if (isAuth && !isPrivate && !isPublic) return DESTINO.PAINEL;

  return DESTINO.TELA;
};

export default destinoDaRota;
