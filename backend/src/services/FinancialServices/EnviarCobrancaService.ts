import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { renderizarCobranca } from "../../helpers/mensagemDeCobranca";
import {
  montarComponentesDoCorpo,
  renderizarCorpo
} from "../../helpers/variaveisDeTemplate";
import { logger } from "../../utils/logger";
import { obterMensagemDeCobranca } from "./CobrancaSettingsService";
import SendSmsService from "../SmsServices/SendSmsService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import AssumirTicketAoEnviarTemplateService from "../TicketServices/AssumirTicketAoEnviarTemplateService";

/**
 * Cobra uma conta a receber pelo WhatsApp e/ou por SMS.
 *
 * ## Nao existe link de pagamento aqui, e isso e decisao (28/08/2026)
 *
 * A mensagem AVISA da divida; o pagamento acontece fora do CRM. Sem gateway
 * nao ha webhook, entao **a baixa no Caixa continua sendo manual** — dizer o
 * contrario na tela seria prometer uma conciliacao que nao existe. Se um dia
 * entrar um provedor, o lugar e aqui, e o branch `carteira-asaas` ja tem um
 * `provedorDePagamento.ts` com a interface pronta.
 *
 * ## Um canal que falha nao derruba o outro
 *
 * O retorno diz o que aconteceu em CADA canal. Lancar na primeira recusa
 * esconderia o sucesso do outro — e o lojista reenviaria, mandando a segunda
 * cobranca pelo canal que ja tinha funcionado.
 *
 * O que LANCA e pre-condicao: lancamento sem cliente, conexao inexistente,
 * canal nenhum escolhido. Sao coisas que a pessoa precisa corrigir antes, e
 * devolve-las como "falha de envio" mandaria ela procurar problema na conexao.
 */

export type MotivoFalhaCobranca =
  | "sem_contato"
  | "sem_numero"
  | "sem_conexao"
  | "janela_fechada"
  | "recusado"
  | "descadastrado"
  | "sem_saldo"
  | "erro";

export interface ResultadoDeCanal {
  ok: boolean;
  motivo?: MotivoFalhaCobranca;
  detalhe?: string;
}

export interface ResultadoDaCobranca {
  whatsapp?: ResultadoDeCanal;
  sms?: ResultadoDeCanal;
  chargeCount: number;
  lastChargedAt: Date | null;
  ticketId?: number;
  uuid?: string;
}

export interface TemplateDaCobranca {
  name: string;
  languageCode?: string;
  components?: any[];
  previewBody?: string;
  manualVariables?: Record<string, string>;
  processedText?: string;
}

interface Request {
  entryId: number | string;
  companyId: number;
  userId?: number | null;
  canais: { whatsapp?: boolean; sms?: boolean };
  /** o texto final; passa pelo renderizador de qualquer forma (ver abaixo) */
  mensagem?: string;
  whatsappId?: number | null;
  template?: TemplateDaCobranca | null;
  /**
   * Vincula (ou troca) o cliente do lancamento ANTES de cobrar.
   *
   * E o que permite resolver do proprio modal o lancamento que nasceu sem
   * cliente — e sao todos: medido em 28/08, ZERO dos 127 tinham contato. Sem
   * isso a pessoa teria de fechar, abrir o Editar, salvar e voltar.
   */
  contactId?: number | null;
}

/**
 * Carrega o lancamento com tudo que a mensagem precisa.
 *
 * O `companyId` entra na BUSCA, nao numa checagem depois: um id solto cobraria
 * o cliente de outra empresa do CRM. Mesma regua do motivo de finalizacao e da
 * ficha do cliente.
 */
export const carregarLancamento = async (
  entryId: number | string,
  companyId: number
): Promise<FinancialEntry> => {
  const entry = await FinancialEntry.findOne({
    where: { id: entryId, companyId },
    include: [
      { model: Contact, attributes: ["id", "name", "number"] },
      { model: Company, attributes: ["id", "name"] }
    ]
  });

  if (!entry) throw new AppError("ERR_NO_FINANCIAL_ENTRY_FOUND", 404);

  return entry;
};

/**
 * Qual conexao usa para falar com este cliente.
 *
 * A ordem e do mais especifico para o menos, e cada degrau existe por um caso
 * real:
 *
 * 1. **A escolhida na tela** — a Ritech tem Varejo e Atacado, e cobrar pelo
 *    numero errado manda o cliente responder para a loja errada.
 * 2. **A do ultimo atendimento do contato** — e por onde essa pessoa ja fala
 *    com a loja, e onde ela vai procurar a resposta.
 * 3. **A unica da empresa**, quando so ha uma. Sao 15 das 16 empresas.
 *
 * Sem nenhum dos tres, ERRO com o motivo. Escolher no palpite juntaria as duas
 * pontas da Ritech numa conversa so.
 */
export const resolverConexao = async (
  companyId: number,
  contactId: number | null,
  escolhida?: number | null
): Promise<Whatsapp> => {
  if (escolhida) {
    const w = await Whatsapp.findOne({ where: { id: escolhida, companyId } });
    if (!w) throw new AppError("ERR_NO_WAPP_FOUND", 404);
    return w;
  }

  if (contactId) {
    const ultimo = await Ticket.findOne({
      where: { contactId, companyId, whatsappId: { [Op.ne]: null } },
      order: [["updatedAt", "DESC"]],
      attributes: ["id", "whatsappId"]
    });

    if (ultimo?.whatsappId) {
      const w = await Whatsapp.findOne({
        where: { id: ultimo.whatsappId, companyId }
      });
      if (w) return w;
    }
  }

  const daEmpresa = await Whatsapp.findAll({
    where: { companyId, channel: { [Op.in]: CANAIS_COM_TEMPLATE } },
    attributes: ["id"]
  });

  if (daEmpresa.length === 1) {
    const unica = await Whatsapp.findByPk(daEmpresa[0].id);
    if (unica) return unica;
  }

  if (!daEmpresa.length) {
    throw new AppError(
      "Nenhuma conexao de WhatsApp com suporte a cobranca nesta empresa.",
      400
    );
  }

  throw new AppError(
    "Esta empresa tem mais de uma conexao. Escolha por qual numero cobrar.",
    400
  );
};

/**
 * Quando o cliente escreveu por ultimo NESTE atendimento.
 *
 * E o que decide entre texto livre e template. Uma consulta so, pela data da
 * ultima entrada: o que se quer aqui e um instante, nao a mensagem.
 */
export const ultimaEntradaDoTicket = async (
  ticketId: number,
  companyId: number
): Promise<Date | null> => {
  const ultima = await Message.findOne({
    where: { ticketId, companyId, fromMe: false },
    order: [["createdAt", "DESC"]],
    attributes: ["createdAt"]
  });

  return ultima?.createdAt || null;
};

/**
 * Para QUEM se cobra, sem depender de haver lancamento.
 *
 * As funcoes de canal falavam com o `FinancialEntry` direto. A cobranca
 * avulsa nao tem lancamento nenhum quando o interruptor "lancar no Caixa" esta
 * desligado, e passar o model adiante obrigaria a inventar um objeto falso so
 * para atravessar o tipo — com o risco de alguem depois ler um campo que nao
 * existe naquele falso.
 */
export interface AlvoDaCobranca {
  companyId: number;
  contactId: number | null;
  contact: Contact | null;
  /** so para o log: "lancamento 113" ou "avulsa" */
  referencia: string;
}

const cobrarPorWhatsapp = async (
  alvo: AlvoDaCobranca,
  texto: string,
  whatsappId: number | null | undefined,
  userId: number | null | undefined,
  template?: TemplateDaCobranca | null
): Promise<ResultadoDeCanal & { ticketId?: number; uuid?: string }> => {
  const { companyId } = alvo;

  if (!alvo.contactId || !alvo.contact) {
    return { ok: false, motivo: "sem_contato" };
  }

  const whatsapp = await resolverConexao(companyId, alvo.contactId, whatsappId);

  /*
   * O ticket e encontrado ou criado pelo caminho de sempre. Ele REABRE em
   * `pending` um atendimento fechado, e aqui isso e o certo: a loja esta
   * falando com o cliente e vai receber resposta ("ja paguei", "sexta eu
   * passo"). Uma conversa que nao aparece para ninguem perderia essa resposta.
   */
  const base = await FindOrCreateTicketService(
    alvo.contact as Contact,
    whatsapp.id,
    0,
    companyId
  );

  const ticket = await ShowTicketService(base.id, companyId);

  const temJanela = canalTemJanela(ticket.whatsapp?.channel);
  const aberta =
    !temJanela ||
    janelaAberta(await ultimaEntradaDoTicket(ticket.id, companyId));

  try {
    if (aberta && !template?.name) {
      await SendWhatsAppMessage({ body: texto, ticket, autor: AUTOR_SISTEMA });
    } else if (template?.name) {
      await EnviarTemplatePeloCanal({
        ticket,
        templateName: template.name,
        languageCode: template.languageCode || "pt_BR",
        components:
          template.components ||
          montarComponentesDoCorpo(template.manualVariables),
        previewBody:
          template.previewBody ||
          renderizarCorpo(template.processedText, template.manualVariables)
      });
    } else {
      /*
       * Janela fechada e nenhum template escolhido.
       *
       * Nao e erro de quem clicou: e a Meta. A previa avisa antes de o modal
       * abrir, e este ramo cobre a aba que ficou aberta atravessando a virada
       * das 24h — o caso mais provavel de todos, porque a janela fecha sozinha
       * enquanto ninguem mexe em nada.
       */
      return { ok: false, motivo: "janela_fechada" };
    }
  } catch (err: any) {
    /*
     * Os senders ja traduzem a recusa da Meta numa frase em portugues
     * (`motivoDaFalhaNoEnvio`), entao o `message` que chega aqui e o que a
     * pessoa precisa ler. Reescreve-lo devolveria o generico "verifique a
     * pagina de conexoes", que manda olhar o lugar errado.
     */
    logger.warn(
      `[cobranca] WhatsApp da ${alvo.referencia} falhou: ${err.message}`
    );
    return { ok: false, motivo: "recusado", detalhe: err.message };
  }

  /*
   * Quem cobra ASSUME o atendimento — o mesmo servico do disparo de template
   * pelo painel, e pelo mesmo motivo: mandar a primeira mensagem ja e assumir.
   * Ele so promove `pending -> open` e nunca rouba ticket de outra pessoa.
   */
  await AssumirTicketAoEnviarTemplateService(ticket, userId || 0, companyId);

  return { ok: true, ticketId: ticket.id, uuid: ticket.uuid };
};

const cobrarPorSms = async (
  alvo: AlvoDaCobranca,
  texto: string
): Promise<ResultadoDeCanal> => {
  if (!alvo.contactId || !alvo.contact) {
    return { ok: false, motivo: "sem_contato" };
  }

  const numero = alvo.contact.number;

  if (!numero) return { ok: false, motivo: "sem_numero" };

  const r = await SendSmsService({
    companyId: alvo.companyId,
    numero,
    texto,
    origem: `cobranca — ${alvo.referencia}`
  });

  if (r.ok) return { ok: true };

  let motivo: MotivoFalhaCobranca = "recusado";
  if (r.motivo === "descadastrado") motivo = "descadastrado";
  else if (r.motivo === "sem_saldo" || r.motivo === "limite_diario") motivo = "sem_saldo";
  else if (r.motivo === "numero_invalido") motivo = "sem_numero";

  return { ok: false, motivo, detalhe: r.detalhe };
};

/**
 * Manda a cobranca pelos canais escolhidos. **A implementacao unica.**
 *
 * Ela existe separada do `EnviarCobrancaService` porque a cobranca AVULSA com
 * o interruptor "lancar no Caixa" desligado nao tem lancamento nenhum para
 * carregar nem para carimbar — e uma segunda copia do despacho divergiria
 * justamente no silencio: um caminho respeitaria a janela de 24h e o outro
 * nao, conforme de onde a pessoa clicou.
 */
export const enviarPelosCanais = async ({
  alvo,
  texto,
  canais,
  whatsappId,
  userId,
  template
}: {
  alvo: AlvoDaCobranca;
  texto: string;
  canais: { whatsapp?: boolean; sms?: boolean };
  whatsappId?: number | null;
  userId?: number | null;
  template?: TemplateDaCobranca | null;
}): Promise<{
  whatsapp?: ResultadoDeCanal;
  sms?: ResultadoDeCanal;
  ticketId?: number;
  uuid?: string;
}> => {
  const saida: {
    whatsapp?: ResultadoDeCanal;
    sms?: ResultadoDeCanal;
    ticketId?: number;
    uuid?: string;
  } = {};

  if (canais.whatsapp) {
    const r = await cobrarPorWhatsapp(alvo, texto, whatsappId, userId, template);
    saida.whatsapp = { ok: r.ok, motivo: r.motivo, detalhe: r.detalhe };
    if (r.ticketId) saida.ticketId = r.ticketId;
    if (r.uuid) saida.uuid = r.uuid;
  }

  if (canais.sms) {
    saida.sms = await cobrarPorSms(alvo, texto);
  }

  return saida;
};

const EnviarCobrancaService = async ({
  entryId,
  companyId,
  userId,
  canais,
  mensagem,
  whatsappId,
  template,
  contactId
}: Request): Promise<ResultadoDaCobranca> => {
  if (!canais?.whatsapp && !canais?.sms) {
    throw new AppError("Escolha ao menos um canal para cobrar.", 400);
  }

  const entry = await carregarLancamento(entryId, companyId);

  if (entry.type !== "receita") {
    throw new AppError("So conta a RECEBER pode ser cobrada.", 400);
  }

  /*
   * O cliente escolhido no modal e GRAVADO no lancamento, nao usado de
   * passagem.
   *
   * Cobrar sem gravar deixaria o lancamento sem cliente para a proxima vez, e
   * a pessoa reescolheria o mesmo contato a cada cobranca. O `companyId` entra
   * na BUSCA do contato: um id solto vincularia ao lancamento o cliente de
   * outra empresa do CRM.
   */
  if (contactId && Number(contactId) !== entry.contactId) {
    const escolhido = await Contact.findOne({
      where: { id: contactId, companyId },
      attributes: ["id", "name", "number"]
    });

    if (!escolhido) throw new AppError("ERR_NO_CONTACT_FOUND", 404);

    await entry.update({ contactId: escolhido.id });
    entry.contact = escolhido;
    entry.contactId = escolhido.id;
  }

  if (!entry.contactId) {
    throw new AppError(
      "Este lancamento nao tem cliente vinculado. Escolha o contato para poder cobrar.",
      400
    );
  }

  /*
   * O texto e renderizado AQUI, mesmo ja vindo pronto da previa.
   *
   * Renderizar de novo e inofensivo (nao sobra `{{n}}` num texto ja
   * substituido) e cobre quem editou a mensagem no modal e digitou uma
   * variavel a mao — que sairia literal para o cliente. Mesma ideia de o
   * servidor montar os parametros do template em vez de confiar na tela.
   */
  /*
   * Sem texto vindo da tela, vale o modelo gravado da empresa.
   *
   * Nao e conveniencia: a regua automatica vai chamar este servico sem passar
   * mensagem nenhuma, e o padrao precisa sair de UM lugar so. Duas fontes de
   * texto divergiriam, e o cliente receberia uma frase pelo botao e outra pelo
   * job — com a loja tendo editado so uma delas.
   */
  const modelo = mensagem?.trim()
    ? mensagem
    : await obterMensagemDeCobranca(companyId);

  const texto = renderizarCobranca(modelo, {
    clienteNome: entry.contact?.name,
    valor: entry.amount,
    vencimento: entry.dueDate,
    descricao: entry.description,
    empresaNome: entry.company?.name
  });

  if (!texto) throw new AppError("A mensagem da cobranca esta vazia.", 400);

  const resultado: ResultadoDaCobranca = {
    ...(await enviarPelosCanais({
      alvo: {
        companyId,
        contactId: entry.contactId,
        contact: entry.contact,
        referencia: `lancamento ${entry.id}`
      },
      texto,
      canais,
      whatsappId,
      userId,
      template
    })),
    chargeCount: entry.chargeCount || 0,
    lastChargedAt: entry.lastChargedAt || null
  };

  const algumSaiu = Boolean(resultado.whatsapp?.ok || resultado.sms?.ok);

  /*
   * O carimbo so sobe se ALGUMA mensagem saiu.
   *
   * Marcando sempre, a lista diria "cobrado hoje" para uma cobranca que a Meta
   * recusou — e o lojista, confiando na coluna, nao reenviaria. E o mesmo
   * cuidado do `conversionSentAt`, que volta a nulo quando o envio falha.
   */
  if (algumSaiu) {
    const agora = new Date();
    const total = (entry.chargeCount || 0) + 1;

    await entry.update({ lastChargedAt: agora, chargeCount: total });

    resultado.lastChargedAt = agora;
    resultado.chargeCount = total;
  }

  const diz = (r?: ResultadoDeCanal) => (r ? (r.ok ? "ok" : r.motivo) : "-");

  logger.info(
    `[cobranca] lancamento ${entry.id} (empresa ${companyId}) — ` +
      `whatsapp: ${diz(resultado.whatsapp)}, sms: ${diz(resultado.sms)}`
  );

  return resultado;
};

export default EnviarCobrancaService;
