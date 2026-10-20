import { Op, fn, col } from "sequelize";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Tag from "../../models/Tag";
import User from "../../models/User";
import Whatsapp from "../../models/Whatsapp";
import {
  canalTemJanela,
  entradaQueAbreJanela
} from "../../helpers/janelaDeConversa";
import { resumoDeContatoNoCorpo } from "../../helpers/previaDeContatoCompartilhado";

/*
 * Painel "Ao vivo": os atendimentos em andamento repartidos por atendente.
 *
 * Ele responde a pergunta que nenhuma outra tela responde — "quem está com o
 * quê, agora" —, e por isso é de LEITURA. Quem move atendimento continua sendo
 * o Aceitar e o Transferir, que passam pelo `UpdateTicketService`: é ele que
 * pausa o agente de IA, emite os eventos de socket e carimba a linha do tempo.
 * Um segundo caminho de mover aqui seria uma segunda implementação daquilo.
 *
 * ## Por que existe uma coluna "Sem atendente"
 *
 * Medido na produção em 2026-08-24, nos 2.867 atendimentos em `pending`/`open`:
 *
 * | Empresa                 | `open` sem dono | `open` com dono |
 * |-------------------------|-----------------|-----------------|
 * | Elvis - Heisentech      | 373             | 1               |
 * | Bruno - Referência Cell | 359             | 1               |
 * | Eder - Ótica Ipês       | 309             | 6               |
 * | Luiz - Jacell Smart     | 244             | 20              |
 * | Alex - AlexCell         | 228             | 9               |
 *
 * Em 12 das 18 empresas quase todo atendimento aberto está SEM `userId`, porque
 * quem aceita é o eco da Coexistência (`AcceptTicketFromPhoneReply`) e o eco
 * não traz identidade — das 41.210 respostas de celular em 30 dias, zero têm
 * `userId`. Sem esta coluna o painel mostraria uma fileira de colunas vazias e
 * esconderia 90% do trabalho justamente onde há mais.
 *
 * ## Por que NÃO há agrupamento por fila
 *
 * `Queues` e `UserQueues` têm **zero linhas no banco inteiro** (medido no mesmo
 * dia): quem atende primeiro é o agente de IA e o ticket nasce sem fila. Um
 * modo "Departamentos" mostraria uma coluna só, com tudo dentro. É a mesma
 * razão que tirou o campo de fila do modal de transferência e do botão Novo.
 */

interface Request {
  companyId: number;
}

export interface TicketDoPainel {
  id: number;
  uuid: string;
  status: string;
  unreadMessages: number;
  lastMessage: string | null;
  updatedAt: Date;
  createdAt: Date;
  /**
   * Instante da última mensagem RECEBIDA do cliente. É o marco que reinicia a
   * janela de 24h do WhatsApp, e é dele que sai a contagem regressiva no card.
   * Nulo quando o cliente nunca escreveu, ou quando o canal não tem janela.
   */
  lastInboundAt: Date | null;
  contact: {
    id: number;
    name: string;
    number: string;
    profilePicUrl: string | null;
  } | null;
  whatsapp: { id: number; name: string; channel: string } | null;
  tags: { id: number; name: string; color: string }[];
}

export interface ColunaDoPainel {
  /** `pending` e `semAtendente` são colunas fixas; `usuario`, uma por pessoa. */
  tipo: "pending" | "semAtendente" | "usuario";
  id: number | null;
  nome: string;
  profilePicUrl: string | null;
  online: boolean;
  total: number;
  tickets: TicketDoPainel[];
}

export interface RespostaDoPainel {
  colunas: ColunaDoPainel[];
  total: number;
}

/**
 * O corpo da última mensagem é cortado aqui, e não na tela.
 *
 * Medido: a média é de 59 caracteres, mas o maior tem **1.525** — e o card
 * mostra uma linha. Numa empresa com 457 atendimentos ativos, mandar o corpo
 * inteiro seria pagar por texto que ninguém lê.
 */
const LIMITE_DA_PREVIA = 120;

const previaDaMensagem = (corpo: string | null): string | null => {
  if (!corpo) return corpo;

  /*
   * Contato compartilhado vira frase ANTES do corte, e a ordem é o ponto: o
   * payload da Cloud API chega com quilobytes de JSON e base64 de vCard, e
   * cortado em 120 caracteres deixa de ser JSON válido — o parser da tela
   * recusaria e o card mostraria meio JSON com reticências.
   */
  const contato = resumoDeContatoNoCorpo(corpo);
  if (contato) return contato;

  if (corpo.length <= LIMITE_DA_PREVIA) return corpo;
  return `${corpo.slice(0, LIMITE_DA_PREVIA)}…`;
};

const PainelAoVivoService = async ({
  companyId
}: Request): Promise<RespostaDoPainel> => {
  /*
   * Uma consulta só, sem paginação. O painel é um retrato do TODO: uma
   * contagem de coluna que só contasse o que foi baixado não seria lenta,
   * seria errada. Quem pagina é a tela, montando os cards aos poucos — a
   * mesma decisão já documentada no Kanban.
   *
   * `pending` e `open` apenas: resolvido não é trabalho em andamento. Não há
   * filtro de `importedHistory` nem de `isGroup` porque o status já os
   * descarta — conferido na produção, zero em `pending`/`open`.
   */
  const tickets = await Ticket.findAll({
    where: {
      companyId,
      status: { [Op.in]: ["pending", "open"] }
    },
    attributes: [
      "id",
      "uuid",
      "status",
      "userId",
      "unreadMessages",
      "lastMessage",
      "createdAt",
      "updatedAt"
    ],
    include: [
      {
        model: Contact,
        as: "contact",
        attributes: ["id", "name", "number", "profilePicUrl"]
      },
      {
        model: Whatsapp,
        as: "whatsapp",
        // `channel` decide se o card mostra a contagem da janela de 24h.
        // Campos sensíveis (token, session) continuam fora.
        attributes: ["id", "name", "channel", "createdAt"]
      },
      {
        model: Tag,
        as: "tags",
        attributes: ["id", "name", "color"]
      }
    ],
    // A mesma ordem da lista de atendimentos, de propósito: duas telas
    // ordenando o mesmo conjunto de jeitos diferentes fazem quem varre as duas
    // achar que uma delas está errada.
    order: [["updatedAt", "DESC"]]
  });

  /*
   * O instante da última mensagem do cliente vem numa consulta só, em lote.
   * O `ShowTicketFromUUIDService` faz um `findOne` por ticket, o que é certo
   * para UM atendimento e seria 457 consultas aqui.
   *
   * Custo medido na maior empresa (Heisentech, 457 atendimentos): **28 ms**,
   * pelo índice `idx_ms_company_id_ticket_id`, cuja primeira coluna é o
   * `companyId` — por isso ele entra no `where`.
   */
  const idsComJanela = tickets
    .filter(t => canalTemJanela((t as any).whatsapp?.channel))
    .map(t => t.id);

  const ultimaEntradaPorTicket = new Map<number, Date>();

  if (idsComJanela.length > 0) {
    const linhas: any[] = await Message.findAll({
      where: {
        companyId,
        ticketId: { [Op.in]: idsComJanela },
        fromMe: false
      },
      attributes: [
        "ticketId",
        [fn("MAX", col("createdAt")), "ultima"]
      ],
      group: ["ticketId"],
      raw: true
    });

    linhas.forEach(linha => {
      ultimaEntradaPorTicket.set(Number(linha.ticketId), linha.ultima);
    });
  }

  /*
   * TODOS os usuários da empresa viram coluna, inclusive quem não tem
   * atendimento nenhum. Uma coluna vazia não é sobra: ela responde "quem está
   * livre agora", que é metade da pergunta que traz alguém a este painel.
   */
  const usuarios = await User.findAll({
    where: { companyId },
    attributes: ["id", "name", "profilePicUrl", "online"],
    order: [["name", "ASC"]]
  });

  const pendentes: TicketDoPainel[] = [];
  const semAtendente: TicketDoPainel[] = [];
  const porUsuario = new Map<number, TicketDoPainel[]>();
  usuarios.forEach(u => porUsuario.set(u.id, []));

  tickets.forEach(ticket => {
    const whatsapp = (ticket as any).whatsapp;

    const card: TicketDoPainel = {
      id: ticket.id,
      uuid: ticket.uuid,
      status: ticket.status,
      unreadMessages: ticket.unreadMessages,
      lastMessage: previaDaMensagem(ticket.lastMessage),
      updatedAt: ticket.updatedAt,
      createdAt: ticket.createdAt,
      lastInboundAt: entradaQueAbreJanela(
        ultimaEntradaPorTicket.get(ticket.id) || null,
        (ticket as any).whatsapp?.createdAt
      ) as Date | null,
      contact: (ticket as any).contact
        ? {
            id: (ticket as any).contact.id,
            name: (ticket as any).contact.name,
            number: (ticket as any).contact.number,
            profilePicUrl: (ticket as any).contact.profilePicUrl || null
          }
        : null,
      whatsapp: whatsapp
        ? { id: whatsapp.id, name: whatsapp.name, channel: whatsapp.channel }
        : null,
      tags: ((ticket as any).tags || []).map((tag: any) => ({
        id: tag.id,
        name: tag.name,
        color: tag.color
      }))
    };

    /*
     * `pending` vem antes de tudo: um atendimento em espera é da fila, não de
     * quem por acaso está gravado em `userId`. Invertendo, o pendente que
     * carrega o nome de alguém sumiria da fila e apareceria na coluna daquela
     * pessoa, como se já estivesse sendo tratado.
     */
    if (ticket.status === "pending") {
      pendentes.push(card);
      return;
    }

    const dono = ticket.userId;

    // Dono que não é usuário desta empresa (ou que foi apagado) cai em "Sem
    // atendente": inventar uma coluna para um id sem nome não ajudaria ninguém.
    if (dono && porUsuario.has(dono)) {
      porUsuario.get(dono)!.push(card);
    } else {
      semAtendente.push(card);
    }
  });

  const colunas: ColunaDoPainel[] = [
    {
      tipo: "pending",
      id: null,
      nome: "Pendentes",
      profilePicUrl: null,
      online: false,
      total: pendentes.length,
      tickets: pendentes
    },
    {
      tipo: "semAtendente",
      id: null,
      nome: "Sem atendente",
      profilePicUrl: null,
      online: false,
      total: semAtendente.length,
      tickets: semAtendente
    },
    ...usuarios.map(u => {
      const meus = porUsuario.get(u.id) || [];
      return {
        tipo: "usuario" as const,
        id: u.id,
        nome: u.name,
        profilePicUrl: u.profilePicUrl || null,
        online: !!u.online,
        total: meus.length,
        tickets: meus
      };
    })
  ];

  return { colunas, total: tickets.length };
};

export default PainelAoVivoService;
