import { Request, Response } from "express";
import AppError from "../errors/AppError";
import TicketTag from '../models/TicketTag';
import Tag from '../models/Tag'
import Ticket from '../models/Ticket'
import EmitTicketUpdate from "../services/TicketServices/EmitTicketUpdate";
import { reagirAEtiquetasDoAtendimento } from "../services/TicketServices/EtiquetaQuePausaAgenteService";
import SendTicketConversionService from "../services/MetaAdsServices/SendTicketConversionService";
import SendTicketLeadConversionService from "../services/MetaAdsServices/SendTicketLeadConversionService";
import SendTicketGoogleConversionService from "../services/GoogleAdsServices/SendTicketGoogleConversionService";
import SetTicketKanbanColumnService from "../services/TicketServices/SetTicketKanbanColumnService";
import EnviarParaSuporteService from "../services/TicketServices/EnviarParaSuporteService";
import { ehEtiquetaDeSuporte } from "../helpers/etiquetaDeSuporte";
import ManterUmaEtiquetaPorGrupo from "../services/TagServices/ManterUmaEtiquetaPorGrupoService";

/**
 * Confere que o atendimento é da empresa de quem chamou.
 *
 * Estas duas rotas recebem ids soltos na URL e são o caminho que a tela do
 * Kanban usa para arrastar o card. Até 2026-08-07 nenhuma das duas conferia
 * empresa: qualquer usuário autenticado podia etiquetar o atendimento de outra
 * empresa passando o id na URL, e o vínculo era gravado sem reclamar. Numa
 * base multiempresa isso é vazamento entre inquilinos, e é silencioso — quem
 * sofre não vê nada acontecer.
 */
const exigirTicketDaEmpresa = async (
  ticketId: string | number,
  companyId: number
): Promise<Ticket> => {
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });

  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  return ticket;
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId, tagId } = req.params;
  const { companyId } = req.user;

  await exigirTicketDaEmpresa(ticketId, companyId);

  // A tag também precisa ser da empresa: sem isto, um id de tag de outra
  // empresa entraria no vínculo e apareceria na tela como etiqueta alheia.
  const tag = await Tag.findOne({ where: { id: tagId, companyId } });

  if (!tag) {
    throw new AppError("ERR_NO_TAG_FOUND", 404);
  }

  /*
   * COLUNA do funil não se "acrescenta": troca-se. Gravando só o vínculo novo,
   * o card ficava em DUAS colunas ao mesmo tempo (e o valor somado nas duas),
   * sem linha do tempo. Vai pela implementação única de troca de coluna, que
   * tira a anterior, registra e avisa as telas.
   */
  if (Number(tag.kanban) === 1) {
    await SetTicketKanbanColumnService({
      ticketId: Number(ticketId),
      tagId: Number(tagId),
      companyId,
      actionUserId: Number(req.user.id) || null
    });
    SendTicketConversionService({ ticketId: Number(ticketId), companyId });
    SendTicketGoogleConversionService({ ticketId: Number(ticketId), companyId });
    return res
      .status(201)
      .json({ ticketId: Number(ticketId), tagId: Number(tagId) });
  }

  // Etiqueta "Suporte" posta à mão na conversa = mandar para a fila de suporte
  // (volta para pending, avisa o painel, linha do tempo). Ver
  // `EnviarParaSuporteService` (2026-10-17).
  if (ehEtiquetaDeSuporte(tag.name)) {
    await EnviarParaSuporteService({
      ticketId: Number(ticketId),
      companyId,
      actionUserId: Number(req.user.id) || null
    });
    return res
      .status(201)
      .json({ ticketId: Number(ticketId), tagId: Number(tagId) });
  }

  // findOrCreate, e não create: arrastar duas vezes para a mesma coluna
  // gravava uma segunda linha idêntica, e a tag aparecia repetida no card.
  const [ticketTag, criada] = await TicketTag.findOrCreate({
    where: { ticketId: Number(ticketId), tagId: Number(tagId) },
    defaults: { ticketId: Number(ticketId), tagId: Number(tagId) } as any
  });
  // Uma etiqueta por grupo (Setting gruposDeEtiquetaExclusivos): antes do socket,
  // para a tela já receber o card sem a anterior. Nunca lança.
  const tiradasPeloGrupo = criada
    ? await ManterUmaEtiquetaPorGrupo({ ticketId: Number(ticketId), companyId, adicionadas: [Number(tagId)] })
    : [];

  await EmitTicketUpdate(Number(ticketId), companyId);

  // Etiqueta de pausa posta à mão → pausa o agente. Sem `await`: falar com o
  // agente não segura a resposta da tela (o serviço nunca rejeita).
  if (criada) {
    reagirAEtiquetasDoAtendimento({
      ticketId: Number(ticketId),
      companyId,
      adicionadas: [Number(tagId)],
      removidas: tiradasPeloGrupo
    });
  }

  // Arrastar o card no Kanban cai aqui (DELETE das colunas + PUT da nova).
  // Se a nova for a coluna de fechamento, devolve a venda à Meta — o serviço
  // revalida as condições e deduplica. Best-effort, sem segurar a resposta.
  SendTicketConversionService({ ticketId: Number(ticketId), companyId });
  // Coluna de agendamento → evento de AGENDAMENTO pra Meta (10/10/2026).
  SendTicketLeadConversionService({ ticketId: Number(ticketId), companyId });
  // Meta e Google são independentes: a operação move UM card, e
  // cada plataforma decide sozinha se aquilo virou conversão para ela. Um
  // serviço tentando falar com as duas teria de decidir o que fazer quando uma
  // aceita e a outra recusa — e a resposta é "nada".
  SendTicketGoogleConversionService({ ticketId: Number(ticketId), companyId });

  return res.status(201).json(ticketTag);
};

/**
 * Tira UMA etiqueta do atendimento — o oposto do `store`, para quem marcou no
 * dedo e quer desmarcar.
 *
 * O `remove` abaixo é outra coisa: ele limpa as COLUNAS, e é metade do
 * arrastar do card (DELETE das colunas + PUT da nova). Sem esta rota, tirar
 * uma etiqueta só era possível pelo `/tags/sync`, que reescreve a lista
 * inteira — e para isso a tela precisa saber todas as tags do ticket, o que o
 * card do Kanban não tem.
 *
 * **Coluna do funil não sai por aqui**: posição no quadro se muda arrastando o
 * card ou pela API do Kanban, caminhos que registram na linha do tempo,
 * disparam automação e devolvem conversão. Uma rota de etiqueta que também
 * tirasse o card da etapa faria isso tudo caladamente.
 */
export const removeOne = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId, tagId } = req.params;
  const { companyId } = req.user;

  await exigirTicketDaEmpresa(ticketId, companyId);

  const tag = await Tag.findOne({ where: { id: tagId, companyId } });

  if (!tag) {
    throw new AppError("ERR_NO_TAG_FOUND", 404);
  }

  if (Number(tag.kanban) === 1) {
    throw new AppError(
      "A etapa do funil se muda movendo o card, não pelas etiquetas.",
      400
    );
  }

  const tiradas = await TicketTag.destroy({
    where: { ticketId: Number(ticketId), tagId: Number(tagId) }
  });

  await EmitTicketUpdate(Number(ticketId), companyId);

  // Etiqueta de pausa tirada → retoma o agente (a guarda segura se o card
  // estiver numa coluna travada).
  if (tiradas > 0) {
    reagirAEtiquetasDoAtendimento({
      ticketId: Number(ticketId),
      companyId,
      removidas: [Number(tagId)]
    });
  }

  return res.status(200).json({ message: "Ticket tag removed successfully." });
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  await exigirTicketDaEmpresa(ticketId, companyId);

  // Só as tags de COLUNA saem: as etiquetas comuns do atendimento (assunto,
  // origem, prioridade) não têm nada a ver com a posição no funil e some-las
  // ao arrastar o card apagaria classificação que alguém fez à mão.
  const colunas = await Tag.findAll({
    where: { companyId, kanban: 1 },
    attributes: ["id"]
  });

  const idsDeColuna = colunas.map(c => c.id);

  if (idsDeColuna.length) {
    await TicketTag.destroy({
      where: { ticketId, tagId: idsDeColuna }
    });
  }

  await EmitTicketUpdate(Number(ticketId), companyId);

  return res.status(200).json({ message: 'Ticket tags removed successfully.' });
};
