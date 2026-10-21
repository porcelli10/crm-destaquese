import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import Pipeline from "../../models/Pipeline";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import SetTicketStageService from "./SetTicketStageService";
import SetTicketCustomFieldsService from "./SetTicketCustomFieldsService";
import EmitTicketUpdate from "./EmitTicketUpdate";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import { pipelineDaConexao, raiaDoFunil } from "../PipelineServices/ResolverPipelineService";
import { numeroDeDestino } from "../../helpers/numeroDeDestinoDoTemplate";
import { brazilianNumberVariants } from "../../helpers/numeroBrasileiro";
import { ehRaiaPadraoDoKanban } from "../../helpers/raiaPadraoDoKanban";
import { logger } from "../../utils/logger";

interface Request {
  whatsappId: number;
  /** telefone do lead, com DDD (o 55 é acrescentado quando falta) */
  number: string;
  /** nome do lead; só vale em contato NOVO ou sem nome de gente */
  name?: string;
  email?: string;
  /** nome da coluna (tag kanban) de destino */
  column?: string;
  /** id da coluna, alternativa ao nome */
  tagId?: number;
  /** nome do funil; decide em qual quadro o card nasce, e desambigua a coluna */
  pipeline?: string;
  /** id do funil, alternativa ao nome */
  pipelineId?: number;
  /** valor do negócio (R$) mostrado no card */
  value?: number | string;
  /** campos personalizados do card: { "Origem": "Site" } ou [{ name, value }] */
  fields?: Record<string, unknown> | { name: string; value: unknown }[];
}

interface Response {
  ticket: Ticket;
  contactId: number;
  /** o atendimento já existia nesta conexão e foi reaproveitado */
  jaExistia: boolean;
  column: { id: number; name: string } | null;
  pipelineId: number | null;
}

/**
 * Cria um card no Kanban a partir de fora do painel: um site, um formulário,
 * o n8n ou o agente de IA mandam telefone, nome e coluna, e o lead aparece no
 * quadro. Usado pela API externa (`POST /api/kanban/card`, autenticada pelo
 * token da conexão).
 *
 * `/api/kanban/move` existe desde o começo e só MOVE: ele exige contato e
 * atendimento já criados, e responde 404 para o lead que ainda não escreveu.
 * Isto é o passo anterior — a mesma mecânica que a roleta premiada faz por
 * dentro (`GirarRoletaService`): contato → atendimento → coluna.
 *
 * ## O atendimento nasce FECHADO
 *
 * A mesma decisão da roleta (Fabio, 2026-08-27). O card aparece no funil, mas
 * NÃO entra na aba FixIA: quem chegou por um cadastro não está esperando
 * resposta, e misturá-lo com quem escreveu inflaria a fila que a equipe usa
 * para se organizar. Quando a pessoa mandar o WhatsApp, o
 * `FindOrCreateTicketService` reabre em `pending` sozinho, com a conversa.
 *
 * ## O card SEMPRE ganha um funil
 *
 * O Kanban esconde atendimento `closed` que nunca teve mensagem — a guarda
 * contra lista importada em massa — e o que o torna visível é o `pipelineId`
 * (a INTENÇÃO de alguém pôr aquele card no quadro). Um card criado por esta
 * API sem coluna e sem funil ficaria com `pipelineId` nulo e SUMIRIA, com a
 * rota respondendo 200. Por isso, sem coluna, o funil é carimbado sempre: o
 * pedido, ou o da conexão (`pipelineDaConexao`), que é onde o lead desta
 * conexão nasceria se tivesse escrito.
 *
 * ## Chamar duas vezes não cria dois cards
 *
 * O n8n reenvia quando não recebe resposta a tempo. O contato é procurado por
 * todas as grafias do 9º dígito (`CreateOrUpdateContactService`) e o
 * atendimento é reaproveitado — `Tickets` tem `UNIQUE (contactId, companyId,
 * whatsappId)`, e tentar criar um segundo estouraria. **Nada é tocado no que
 * já existe**: nem status, nem dono, nem `updatedAt` — um cliente antigo
 * cadastrado de novo não pode pular para o topo da fila de todo mundo nem
 * reabrir um atendimento que a equipe fechou. A resposta diz `jaExistia`.
 *
 * As automações "ao entrar" da coluna só disparam quando o card MUDOU de
 * coluna (`moved`). É diferente do `/api/kanban/move`, que dispara sempre:
 * lá alguém pediu para mover; aqui a segunda chamada é quase sempre um reenvio,
 * e o template da coluna sairia duas vezes para o mesmo cliente.
 */
const CriarCardNoKanbanService = async ({
  whatsappId,
  number,
  name,
  email,
  column,
  tagId,
  pipeline,
  pipelineId,
  value,
  fields
}: Request): Promise<Response> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Não foi possível realizar a operação", 404);
  }
  const { companyId } = whatsapp;

  /*
   * A mesma régua do template: carimba o 55 em 10 ou 11 dígitos e RECUSA o que
   * fica abaixo de 12, porque o que falta é o DDD e não há como inferi-lo. Sem
   * ela, "994013297" viraria um contato-fantasma — o defeito que já custou 137
   * fusões à mão na IBTECH em 2026-08-31.
   */
  // Grupo é conferido ANTES de normalizar: o jid `<numero>-<timestamp>` perde
  // o hífen na limpeza e passaria como um telefone comprido. O hífen sozinho
  // não basta — "(92) 99401-3297" é digitação legítima; o que denuncia o grupo
  // é o timestamp de 6+ dígitos depois dele, ou o sufixo `@g.us`.
  if (/@g\.us|-\d{6,}/.test(String(number ?? ""))) {
    throw new AppError("Grupo não vira card no Kanban", 400);
  }
  const numero = numeroDeDestino(number);

  // Tudo que pode ser recusado é conferido ANTES de gravar: um valor ilegível
  // descoberto depois do contato deixaria contato e atendimento criados numa
  // chamada que respondeu erro.
  const valor = value === undefined || value === null || value === "" ? null : Number(value);
  if (valor !== null && (!Number.isFinite(valor) || valor < 0)) {
    throw new AppError("Valor inválido", 400);
  }

  // O funil, se pedido: por id ou por nome, sempre escopado pela empresa.
  let funil: Pipeline | null = null;
  if (pipelineId) {
    funil = await Pipeline.findOne({ where: { id: pipelineId, companyId } });
    if (!funil) {
      logger.warn(
        `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): funil não encontrado — recebido pipelineId=${pipelineId}`
      );
      throw new AppError("Funil não encontrado", 404);
    }
  } else if (pipeline) {
    funil = await Pipeline.findOne({
      where: { companyId, name: { [Op.iLike]: String(pipeline).trim() } }
    });
    if (!funil) {
      logger.warn(
        `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): funil não encontrado — recebido pipeline="${pipeline}"`
      );
      throw new AppError("Funil não encontrado", 404);
    }
  }

  /*
   * A coluna, se pedida. Dois funis podem ter "Suporte" (é o normal desde
   * 2026-08-27), então com funil escolhido a busca por nome fica DENTRO dele —
   * sem isso o card iria para a coluna homônima do outro quadro, calado.
   */
  /*
   * "Em aberto" NÃO é etiqueta: é a raia padrão do quadro, onde fica o card
   * sem coluna. Quem lê o quadro manda esse nome, e procurá-lo em `Tags`
   * respondia 404 para a primeira coluna que a pessoa vê. Aqui ele vira
   * "sem coluna" — e, se o card já estava numa coluna, sai dela.
   */
  const paraRaiaPadrao = !tagId && ehRaiaPadraoDoKanban(column);

  let coluna: Tag | null = null;
  if (tagId) {
    coluna = await Tag.findOne({ where: { id: tagId, companyId, kanban: 1 } });
  } else if (column && !paraRaiaPadrao) {
    coluna = await Tag.findOne({
      where: {
        companyId,
        kanban: 1,
        name: { [Op.iLike]: String(column).trim() },
        ...(funil ? { pipelineId: funil.id } : {})
      }
    });
  }
  if ((tagId || column) && !coluna && !paraRaiaPadrao) {
    logger.warn(
      `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): coluna não encontrada — recebido ${
        tagId ? `tagId=${tagId}` : `column="${column}"`
      }${funil ? ` no funil "${funil.name}"` : ""}`
    );
    throw new AppError("Coluna de destino não encontrada", 404);
  }
  if (coluna && funil && coluna.pipelineId && coluna.pipelineId !== funil.id) {
    throw new AppError("A coluna informada não pertence ao funil informado", 400);
  }

  /*
   * O contato passa pelo serviço de sempre: é ele que trata o 9º dígito e que
   * NÃO sobrescreve nome posto por atendente. O nome só é aplicado em contato
   * novo — ou no que existe com o próprio número no lugar do nome, a mesma
   * trava do `SetContactNameFromAgentService`.
   */
  const nome = String(name || "").trim();
  const contato = await CreateOrUpdateContactService({
    name: nome || numero,
    number: numero,
    email: String(email || "").trim(),
    isGroup: false,
    companyId,
    whatsappId: whatsapp.id
  });

  if (nome) {
    const atual = (contato.name || "").trim();
    const atualSoDigitos = atual.replace(/\D/g, "");
    const semNomeDeGente =
      !atual ||
      (atualSoDigitos === atual &&
        brazilianNumberVariants(contato.number).includes(atualSoDigitos));
    if (semNomeDeGente && atual !== nome) {
      await contato.update({ name: nome });
    }
  }

  // O atendimento desta conexão, reaproveitado como está — ou nascendo fechado.
  let ticket = await Ticket.findOne({
    where: { contactId: contato.id, companyId, whatsappId: whatsapp.id }
  });
  const jaExistia = !!ticket;

  if (!ticket) {
    ticket = await Ticket.create({
      contactId: contato.id,
      companyId,
      whatsappId: whatsapp.id,
      status: "closed",
      isGroup: false,
      unreadMessages: 0
    } as any);
  }

  /*
   * Valor e funil vão com `silent`: a lista de atendimentos ordena por
   * `updatedAt`, e um cadastro não pode fazer a conversa de um cliente antigo
   * pular para o topo da fila de todo mundo.
   *
   * O valor NÃO passa pelo `SetKanbanValueService` de propósito: aquele move o
   * card para a coluna de fechamento quando o valor sai de zero, e um lead que
   * chega com "valor estimado" num cadastro não é um negócio fechado.
   */
  const alteracoes: Record<string, unknown> = {};
  if (valor !== null) {
    alteracoes.value = valor;
  }

  let moved = false;
  if (coluna) {
    // A implementação ÚNICA de trocar de coluna — é ela que carimba o
    // `pipelineId` da coluna de destino e avisa a tela.
    ({ moved } = await SetTicketKanbanColumnService({
      ticketId: ticket.id,
      tagId: coluna.id,
      companyId,
      via: "api"
    }));
  } else {
    if (paraRaiaPadrao && jaExistia) {
      // A implementação única de "sair do funil": tira das colunas, carimba a
      // linha do tempo e solta o agente se a coluna o segurava. Card novo já
      // nasce sem coluna e não passa por aqui.
      ({ moved } = await SetTicketStageService({
        ticketId: ticket.id,
        tagId: null,
        companyId,
        via: "api"
      }));
    }
    const destino = funil?.id ?? (await pipelineDaConexao(companyId, whatsapp.id));
    if (destino && ticket.pipelineId !== destino) {
      alteracoes.pipelineId = destino;
    }
  }

  if (Object.keys(alteracoes).length) {
    await ticket.update(alteracoes, { silent: true } as any);
  }

  const temCampos = Array.isArray(fields)
    ? fields.length > 0
    : !!fields && typeof fields === "object" && Object.keys(fields).length > 0;
  if (temCampos) {
    await SetTicketCustomFieldsService({
      whatsappId,
      ticketId: ticket.id,
      fields: fields as any
    });
  } else if (!coluna && !moved) {
    // O SetTicketKanbanColumnService, o SetTicketStageService e o de campos
    // já avisam a tela; sem nenhum dos três, quem avisa é este.
    await EmitTicketUpdate(ticket.id, companyId);
  }

  logger.info(
    `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): card ${
      jaExistia ? "reaproveitado" : "criado"
    } — ticket ${ticket.id}, contato ${contato.id}${
      coluna
        ? `, coluna "${coluna.name}"${moved ? "" : " (já estava lá)"}`
        : paraRaiaPadrao && moved
        ? ", tirado da coluna (raia padrão)"
        : ""
    }`
  );

  if (coluna && moved) {
    RunEnterAutomationsService({
      ticketId: ticket.id,
      tagId: coluna.id,
      companyId,
      event: "on_enter"
    });
  } else if (!coluna && !jaExistia) {
    /*
     * Card NOVO nascendo na raia "Em aberto": é a entrada dele no funil, e a
     * raia tem automações próprias desde 2026-09-15 ("lead do site chegou →
     * template de boas-vindas"). Card que já existia e foi mandado para a
     * raia passou pelo SetTicketStageService, que já disparou.
     */
    const raia = await raiaDoFunil(companyId, ticket.pipelineId);
    if (raia) {
      RunEnterAutomationsService({
        ticketId: ticket.id,
        tagId: null,
        pipelineId: raia.pipelineId,
        nomeDaRaia: raia.nome,
        companyId,
        event: "on_enter"
      });
    }
  }

  return {
    ticket,
    contactId: contato.id,
    jaExistia,
    column: coluna ? { id: coluna.id, name: coluna.name } : null,
    pipelineId: coluna?.pipelineId ?? (alteracoes.pipelineId as number) ?? ticket.pipelineId ?? null
  };
};

export default CriarCardNoKanbanService;
