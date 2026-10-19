/**
 * Quem enxerga os atendimentos da empresa inteira: o admin, e o usuário com
 * "Ver todas as conversas" ligado no cadastro (`Users.verTodasConversas`).
 *
 * Uma régua só para a lista, o Kanban e as salas de socket. Com duas, o
 * atendente veria a conversa do colega na lista e o tempo real dela não
 * chegaria — ou o contrário.
 */
export const podeVerTodasAsConversas = (
  user: { profile?: string; verTodasConversas?: boolean | null } | null
): boolean =>
  !!user && (user.profile === "admin" || user.verTodasConversas === true);

export default podeVerTodasAsConversas;

/**
 * A mesma pergunta a partir do `req.user` (que só traz id e perfil). O campo é
 * lido do BANCO, e não do token: o token dura horas, e ligar a opção tem de
 * valer no próximo carregamento. Admin não paga a consulta.
 */
export const usuarioVeTodas = async (reqUser: {
  id: number | string;
  profile: string;
}): Promise<boolean> => {
  if (reqUser.profile === "admin") return true;
  // import tardio: este helper também é usado pelo socket, que já carrega o
  // model, e assim ele continua testável sem o Sequelize.
  const { default: User } = await import("../models/User");
  const user = await User.findByPk(reqUser.id, {
    attributes: ["id", "profile", "verTodasConversas"]
  });
  return podeVerTodasAsConversas(user);
};
