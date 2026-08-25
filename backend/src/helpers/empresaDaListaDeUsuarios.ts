/**
 * De qual empresa é a lista que `GET /users/list` deve devolver.
 *
 * A rota aceita `?companyId` porque o `CompaniesManager` — tela de
 * **super-admin** — precisa ver a equipe de outro cliente. Sem esta regra o
 * parâmetro valia para qualquer um: um atendente de qualquer empresa chamava
 * `/users/list?companyId=<outra>` e recebia nome, e-mail e foto da equipe
 * inteira dela.
 *
 * A regra mora aqui, e não solta no controller, porque é decisão de
 * ISOLAMENTO ENTRE CLIENTES — o tipo que quebra em silêncio e que ninguém
 * percebe olhando a tela, já que o caso legítimo (super-admin) continua
 * funcionando igual.
 *
 * `super` não vem no JWT: quem chama tem de lê-lo do banco.
 */
const empresaDaListaDeUsuarios = (
  companyIdPedido: unknown,
  companyIdDoUsuario: number,
  ehSuper: boolean
): number => {
  if (!ehSuper) return companyIdDoUsuario;

  if (companyIdPedido === undefined || companyIdPedido === null) {
    return companyIdDoUsuario;
  }

  const pedido = Number(companyIdPedido);

  /*
   * Valor que não é um id cai na PRÓPRIA empresa, nunca adiante.
   *
   * `Number("abc")` é `NaN`, e `NaN` num `where` do Sequelize não estoura:
   * devolve lista vazia. O super-admin veria a equipe de um cliente sumir e
   * não teria como ligar isso a um parâmetro malformado.
   */
  if (!Number.isInteger(pedido) || pedido <= 0) return companyIdDoUsuario;

  return pedido;
};

export default empresaDaListaDeUsuarios;
