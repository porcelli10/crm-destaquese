/**
 * A empresa **1** é a da PLATAFORMA, não um cliente.
 *
 * Ela nasce no seed `20200904070005-create-default-company` e o seed seguinte
 * já cria o `admin@admin.com` dela com `super: true`. Conferido nas duas VPSs
 * em 2026-09-02: nas duas ela se chama "Empresa 1" e os clientes começam no
 * id 2. Quem trabalha nela é a equipe da Destaque-se.
 *
 * Não é variável de ambiente de propósito: seriam DOIS stack files para
 * manter, e o esquecido não daria erro nenhum — o usuário simplesmente
 * nasceria sem `super` numa VPS e com `super` na outra, que é o formato de
 * defeito que este projeto já pagou caro nos `REACT_APP_*` do frontend.
 */
export const EMPRESA_DA_PLATAFORMA = 1;

/**
 * Um usuário novo nasce super-admin?
 *
 * São DUAS condições, e a segunda não é zelo:
 *
 * 1. **na empresa da plataforma** — é ela que precisa do acesso entre
 *    empresas (abas Empresas/Planos/Ajuda, Informativos, e ler e editar
 *    usuário de qualquer cliente);
 * 2. **criado por alguém que já é super** — porque `UserController.store`
 *    atende também o `POST /auth/signup`, que NÃO passa por `isAuth` e lê o
 *    `companyId` do CORPO da requisição. Sem esta metade, o dia em que aquela
 *    rota abrisse (ela é barrada hoje só por não existir a linha
 *    `userCreation` em `Settings`) qualquer um na internet criaria um
 *    super-admin mandando `companyId: 1`. No caminho do signup não há ninguém
 *    por trás do pedido, então `criadoPorSuper` é `false` e o `super` nunca
 *    é concedido.
 *
 * `super` não vem no JWT: quem chama tem de lê-lo do banco.
 */
export const nasceSuperAdmin = (
  companyId: unknown,
  criadoPorSuper: boolean
): boolean => {
  if (!criadoPorSuper) return false;

  /*
   * Só número ou string numérica. `Number(true)` é 1, e um `companyId: true`
   * vindo do corpo da requisição viraria a empresa da plataforma — o único
   * erro possível aqui concede super-admin, então a régua é apertada.
   */
  if (typeof companyId !== "number" && typeof companyId !== "string") {
    return false;
  }
  if (String(companyId).trim() === "") return false;

  return Number(companyId) === EMPRESA_DA_PLATAFORMA;
};
