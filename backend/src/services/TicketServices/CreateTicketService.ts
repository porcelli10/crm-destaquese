import AppError from "../../errors/AppError";
import { Op } from "sequelize";
import GetDefaultWhatsApp from "../../helpers/GetDefaultWhatsApp";
import Ticket from "../../models/Ticket";
import ShowContactService from "../ContactServices/ShowContactService";
import { getIO } from "../../libs/socket";
import GetDefaultWhatsAppByUser from "../../helpers/GetDefaultWhatsAppByUser";
import ShowWhatsAppService from "../WhatsappService/ShowWhatsAppService";

interface Request {
  contactId: number;
  status: string;
  userId: number;
  companyId: number;
  queueId?: number;
  whatsappId?: string;
}

const CreateTicketService = async ({
  contactId,
  status,
  userId,
  queueId,
  companyId,
  whatsappId
}: Request): Promise<Ticket> => {
  let whatsapp;

  if (whatsappId !== undefined && whatsappId !== null && whatsappId !==  "") {
    whatsapp = await ShowWhatsAppService(whatsappId, companyId)
  }
  
  let defaultWhatsapp = await GetDefaultWhatsAppByUser(userId);

  if (whatsapp) {
    defaultWhatsapp = whatsapp;
  }
  if (!defaultWhatsapp)
    defaultWhatsapp = await GetDefaultWhatsApp(companyId);

  /*
   * Contato que JÁ TEM atendimento em aberto: devolve o que existe, em vez
   * de recusar com `ERR_OTHER_OPEN_TICKET`.
   *
   * O que o botão Novo quer dizer é "quero falar com esta pessoa" — e a
   * resposta certa para isso, quando a conversa já está aberta, é abrir a
   * conversa. A recusa mandava o atendente procurar o contato na lista à mão
   * para descobrir onde ele estava, e o caminho de erro do modal ainda
   * passava a STRING do código de erro adiante como se fosse um ticket.
   *
   * **Nada é tocado no atendimento encontrado** — nem status, nem dono. Ele
   * pode ser de outro atendente, e reatribuí-lo aqui seria roubar a conversa
   * de alguém por causa de um clique em Novo. Quem quiser assumir usa o
   * Aceitar, que é o botão que existe para isso.
   *
   * A régua da busca é a mesma que a guarda usava: **sem conexão escolhida,
   * procura em qualquer uma; com conexão, só naquela.** É o que faz uma
   * empresa de duas conexões (Varejo e Atacado) poder ter a mesma pessoa
   * conversando nos dois números.
   */
  const emAberto = await Ticket.findOne({
    where: {
      contactId,
      companyId,
      status: { [Op.or]: ["open", "pending"] },
      ...(whatsappId ? { whatsappId } : {})
    },
    include: ["contact", "queue"]
  });

  if (emAberto) {
    // Bandeira só de resposta, para a tela poder dizer que ABRIU em vez de
    // ter criado. Não é coluna: nada disso é gravado.
    emAberto.setDataValue("jaExistia" as any, true);
    return emAberto;
  }

  const { isGroup } = await ShowContactService(contactId, companyId);

  const [{ id }] = await Ticket.findOrCreate({
    where: {
      contactId,
      companyId,
      whatsappId
    },
    defaults: {
      contactId,
      companyId,
      whatsappId: defaultWhatsapp.id,
      status,
      isGroup,
      userId
    }
  });

  await Ticket.update(
    { companyId, queueId, userId, whatsappId: defaultWhatsapp.id, status: "open" },
    { where: { id } }
  );

  const ticket = await Ticket.findByPk(id, { include: ["contact", "queue"] });

  if (!ticket) {
    throw new AppError("ERR_CREATING_TICKET");
  }

  const io = getIO();

  io.to(ticket.id.toString()).emit("ticket", {
    action: "update",
    ticket
  });

  return ticket;
};

export default CreateTicketService;
