import User from "../../models/User";
import AppError from "../../errors/AppError";
import Queue from "../../models/Queue";
import Company from "../../models/Company";

const ShowUserService = async (
  id: string | number,
  companyId?: number
): Promise<User> => {
  const user = await User.findByPk(id, {
    attributes: [
      "name",
      "id",
      "email",
      "companyId",
      "profile",
      "super",
      "tokenVersion",
      "whatsappId",
      "commissionRate",
      "technicianCommissionRate",
      "technicianCommissionBase",
      // A saudação própria ao aceitar. Sem ela aqui, o modal de Usuários abre
      // o campo VAZIO e o "Salvar" apagaria o texto que a pessoa escreveu —
      // o formulário manda o que tem na tela.
      "acceptGreeting",
      // O celular para ligar pelo CRM — pelo mesmo motivo da saudação:
      // sem ele aqui, o modal abre vazio e o Salvar apaga o número.
      "voipPhone",
      "allTicket",
      "verTodasConversas",
      "profilePicUrl",
      // O refresh do token devolve este usuário cru: sem a coluna, quem
      // recarrega a página antes de trocar a senha escaparia do popup.
      "mustChangePassword"
    ],
    include: [
      { model: Queue, as: "queues", attributes: ["id", "name", "color"] },
      { model: Company, as: "company", attributes: ["id", "name"] }
    ]
  });

  if (!user) {
    throw new AppError("ERR_NO_USER_FOUND", 404);
  }

  // Isolamento multi-tenant: quando o companyId é informado, não permite
  // acessar usuário de outra empresa.
  if (companyId !== undefined && Number(user.companyId) !== Number(companyId)) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return user;
};

export default ShowUserService;
