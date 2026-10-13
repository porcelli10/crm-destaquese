import { Op } from "sequelize";

import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";

import AppError from "../../errors/AppError";
import ChargeDispatch from "../../models/ChargeDispatch";
import Company from "../../models/Company";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { montarEmailDeCobranca } from "../../helpers/emailDeCobranca";
import {
  diasEmAtraso,
  renderizarCobranca
} from "../../helpers/mensagemDeCobranca";
import {
  montarComponentesDoCorpo,
  renderizarCorpo
} from "../../helpers/variaveisDeTemplate";
import { logger } from "../../utils/logger";
import { obterMensagemDeCobranca } from "./CobrancaSettingsService";
import SendSmsService from "../SmsServices/SendSmsService";
import SendEmailService from "../EmailServices/SendEmailService";
import { urlDeDescadastro } from "../EmailServices/EmailOptOutService";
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
  | "sem_email"
  | "sem_conexao"
  | "sem_integracao"
  | "janela_fechada"
  | "recusado"
  | "descadastrado"
  | "erro";

export interface ResultadoDeCanal {
  ok: boolean;
  motivo?: MotivoFalhaCobranca;
  detalhe?: string;
}

export interface ResultadoDaCobranca {
  whatsapp?: ResultadoDeCanal;
  sms?: ResultadoDeCanal;
  email?: ResultadoDeCanal;
  chargeCount: number;
  lastChargedAt: Date | null;
  ticketId?: number;
  uuid?: string;
}

/**
 * Quais canais a cobrança tenta, e em que ordem.
 *
 * A ordem do array É a ordem de tentativa quando a etapa da régua pede
 * cascata — ver `enviarPelosCanais`.
 */
export type CanalDeCobranca = "email" | "whatsapp" | "sms";

export const CANAIS_DE_COBRANCA: CanalDeCobranca[] = [
  "email",
  "whatsapp",
  "sms"
];

/** O que o assunto do e-mail precisa saber e o texto da mensagem não carrega. */
export interface ContextoDoEmail {
  empresaNome?: string | null;
  descricao?: string | null;
  atraso?: number;
  /**
   * Assunto pronto, para quem reusa este despacho sem estar cobrando.
   *
   * A felicitação de aniversário passa por aqui: sem isto, o e-mail dela
   * chegaria com o assunto "Lembrete de pagamento".
   */
  assunto?: string | null;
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
  canais: { whatsapp?: boolean; sms?: boolean; email?: boolean };
  /** Cascata: para no primeiro canal que entregar. Ver `enviarPelosCanais`. */
  cascata?: boolean;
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
      /*
       * `email` faz parte da lista desde que o e-mail virou canal de cobrança.
       * Sem ele, `cobrarPorEmail` leria `undefined` e devolveria "sem_email"
       * para TODOS os contatos — inclusive os que têm endereço cadastrado.
       */
      { model: Contact, attributes: ["id", "name", "number", "email"] },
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
 * **Reexportado**, nao definido aqui: o envio da Ordem de Servico precisa da
 * mesma pergunta, e importa-la deste arquivo arrastaria a cadeia da cobranca
 * inteira — que puxa `libs/socket`, que puxa `config/auth`, e ele LANCA sem
 * `JWT_SECRET`. A regra mora em
 * `MessageServices/UltimaEntradaDoTicketService`; este nome fica de pe para
 * quem ja o importava daqui.
 */
export { ultimaEntradaDoTicket };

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
  template?: TemplateDaCobranca | null,
  /**
   * Usa o template SÓ quando a janela estiver fechada.
   *
   * É o modo da régua, e a diferença é dinheiro: dentro da janela de 24h a
   * mensagem de atendimento não abre conversa cobrada, enquanto o template abre
   * — então mandar template para quem escreveu hoje é pagar por algo que sairia
   * de graça. Numa régua isso não é o caso raro: o template é configurado uma
   * vez e valeria para todas as cobranças, inclusive as dos clientes ativos.
   *
   * No disparo MANUAL continua falso, e isso é deliberado: ali a pessoa
   * escolheu aquele template na tela, olhando para a conversa, e trocá-lo por
   * texto livre seria ignorar a escolha dela.
   */
  templateSoForaDaJanela = false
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

  /*
   * Com a janela ABERTA e o modo da régua, o texto livre vence o template
   * ainda que haja um configurado — ver `templateSoForaDaJanela`.
   */
  const usarTextoLivre =
    aberta && (!template?.name || templateSoForaDaJanela);

  try {
    if (usarTextoLivre) {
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
          renderizarCorpo(template.processedText, template.manualVariables),
        autor: AUTOR_SISTEMA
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

/**
 * Cobra por e-mail.
 *
 * O corpo é o MESMO texto dos outros canais (ver `emailDeCobranca`); o que o
 * e-mail acrescenta é assunto e rodapé de descadastro. O
 * `SendEmailService` já cuida do bloqueio, do `List-Unsubscribe` e da
 * tradução do erro do SMTP.
 */
const cobrarPorEmail = async (
  alvo: AlvoDaCobranca,
  texto: string,
  contexto?: ContextoDoEmail
): Promise<ResultadoDeCanal> => {
  if (!alvo.contactId || !alvo.contact) {
    return { ok: false, motivo: "sem_contato" };
  }

  const endereco = (alvo.contact.email || "").trim();

  /*
   * Sem endereço não é falha de envio: é falta de dado.
   *
   * A distinção decide o que a loja faz em seguida — e ela vai aparecer muito.
   * Medido em 2026-08-31: **9 dos 95.987 contatos têm e-mail**. Devolver
   * "recusado" mandaria procurar problema no servidor de e-mail quando o que
   * falta é o cadastro do cliente.
   */
  if (!endereco) return { ok: false, motivo: "sem_email" };

  const { assunto, texto: corpo, html } = montarEmailDeCobranca({
    texto,
    empresaNome: contexto?.empresaNome,
    descricao: contexto?.descricao,
    atraso: contexto?.atraso,
    assunto: contexto?.assunto,
    urlDeDescadastro: urlDeDescadastro(endereco, alvo.companyId)
  });

  const r = await SendEmailService({
    companyId: alvo.companyId,
    para: endereco,
    assunto,
    texto: corpo,
    html,
    origem: `cobranca — ${alvo.referencia}`
  });

  if (r.ok) return { ok: true };

  let motivo: MotivoFalhaCobranca = "recusado";
  if (r.motivo === "descadastrado") motivo = "descadastrado";
  else if (r.motivo === "endereco_invalido") motivo = "sem_email";
  else if (
    r.motivo === "sem_integracao" ||
    r.motivo === "desligada" ||
    r.motivo === "incompleta"
  ) {
    motivo = "sem_integracao";
  }

  return { ok: false, motivo, detalhe: r.detalhe };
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

  /*
   * `sem_conta` vira `sem_integracao`, o mesmo motivo que o e-mail já usava
   * para "esta empresa não conectou a conta". Ele substituiu o `sem_saldo` da
   * revenda, removida em 2026-09-02: "sem saldo" mandava o lojista procurar
   * dinheiro quando o que faltava era conectar a conta no provedor.
   */
  let motivo: MotivoFalhaCobranca = "recusado";
  if (r.motivo === "descadastrado") motivo = "descadastrado";
  else if (r.motivo === "sem_conta") motivo = "sem_integracao";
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
  template,
  contextoDoEmail,
  templateSoForaDaJanela = false,
  /**
   * **Cascata**: para no primeiro canal que entregar.
   *
   * É o modo da régua automática, escolhido em 2026-08-31 como configurável
   * por etapa. A economia é real e assimétrica: e-mail não custa nada, um
   * template de WhatsApp custa conversa iniciada pela empresa, e o SMS custa
   * segmento — cobrar pelos três quando o primeiro já entregou é pagar duas
   * vezes para incomodar três.
   *
   * Fora isso, receber a mesma cobrança em três lugares no mesmo minuto é o
   * que produz reclamação, e reclamação de e-mail derruba a reputação do
   * domínio da loja.
   *
   * O disparo MANUAL continua sem cascata (`false`): ali quem escolheu os
   * canais foi uma pessoa, olhando para a conversa, e ignorar a escolha dela
   * seria decidir por ela.
   */
  cascata = false
}: {
  alvo: AlvoDaCobranca;
  texto: string;
  canais: { whatsapp?: boolean; sms?: boolean; email?: boolean };
  whatsappId?: number | null;
  userId?: number | null;
  template?: TemplateDaCobranca | null;
  contextoDoEmail?: ContextoDoEmail;
  cascata?: boolean;
  /** Ver `cobrarPorWhatsapp`: é o modo da régua, e a diferença é dinheiro. */
  templateSoForaDaJanela?: boolean;
}): Promise<{
  whatsapp?: ResultadoDeCanal;
  sms?: ResultadoDeCanal;
  email?: ResultadoDeCanal;
  ticketId?: number;
  uuid?: string;
}> => {
  const saida: {
    whatsapp?: ResultadoDeCanal;
    sms?: ResultadoDeCanal;
    email?: ResultadoDeCanal;
    ticketId?: number;
    uuid?: string;
  } = {};

  /*
   * A ordem é a do `CANAIS_DE_COBRANCA` e não a das chaves do objeto: ordem de
   * propriedade de objeto é detalhe de quem montou o corpo da requisição, e na
   * cascata ela decidiria quanto a loja paga. Um lugar só decide, e é este.
   */
  for (const canal of CANAIS_DE_COBRANCA) {
    if (!canais[canal]) continue;

    if (canal === "email") {
      saida.email = await cobrarPorEmail(alvo, texto, contextoDoEmail);
      if (cascata && saida.email.ok) break;
      continue;
    }

    if (canal === "whatsapp") {
      const r = await cobrarPorWhatsapp(
        alvo,
        texto,
        whatsappId,
        userId,
        template,
        templateSoForaDaJanela
      );
      saida.whatsapp = { ok: r.ok, motivo: r.motivo, detalhe: r.detalhe };
      if (r.ticketId) saida.ticketId = r.ticketId;
      if (r.uuid) saida.uuid = r.uuid;
      if (cascata && r.ok) break;
      continue;
    }

    saida.sms = await cobrarPorSms(alvo, texto);
    if (cascata && saida.sms.ok) break;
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
  contactId,
  cascata
}: Request): Promise<ResultadoDaCobranca> => {
  if (!canais?.whatsapp && !canais?.sms && !canais?.email) {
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
      // `email` junto, senão trocar o cliente no modal derrubaria o canal de
      // e-mail para "sem_email" mesmo com endereço cadastrado.
      attributes: ["id", "name", "number", "email"]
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
      cascata,
      contextoDoEmail: {
        empresaNome: entry.company?.name,
        descricao: entry.description,
        atraso: diasEmAtraso(entry.dueDate)
      },
      whatsappId,
      userId,
      template
    })),
    chargeCount: entry.chargeCount || 0,
    lastChargedAt: entry.lastChargedAt || null
  };

  const algumSaiu = Boolean(
    resultado.whatsapp?.ok || resultado.sms?.ok || resultado.email?.ok
  );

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

  /*
   * A cobrança MANUAL também vira um disparo.
   *
   * Sem isto, o histórico da tela e o `GET /api/charges/history` mostrariam só
   * o que a régua mandou — e a pergunta que eles existem para responder ("o
   * cliente foi avisado?") ficaria pela metade justamente no caso em que uma
   * pessoa se lembra de ter mandado.
   *
   * `stepOffsetDays` fica NULO de propósito: a dedup da régua casa por
   * (lançamento, prazo da etapa), e carimbar um prazo aqui faria um disparo
   * manual bloquear uma etapa automática que ainda precisa sair.
   *
   * Nunca lança: um erro ao ANOTAR não pode desfazer uma cobrança que o
   * cliente já recebeu. Mesma regra do `RegistrarEventoDoTicketService`.
   */
  try {
    await ChargeDispatch.create({
      companyId,
      financialEntryId: entry.id,
      chargeRuleStepId: null,
      stepOffsetDays: null,
      stepName: null,
      origin: "manual",
      userId: userId || null,
      results: {
        ...(resultado.email ? { email: resultado.email } : {}),
        ...(resultado.whatsapp ? { whatsapp: resultado.whatsapp } : {}),
        ...(resultado.sms ? { sms: resultado.sms } : {})
      },
      delivered: algumSaiu,
      message: texto,
      daysOverdue: diasEmAtraso(entry.dueDate)
    } as any);
  } catch (err: any) {
    logger.warn(
      `[cobranca] falha ao registrar o disparo do lancamento ${entry.id}: ${err.message}`
    );
  }

  const diz = (r?: ResultadoDeCanal) => (r ? (r.ok ? "ok" : r.motivo) : "-");

  logger.info(
    `[cobranca] lancamento ${entry.id} (empresa ${companyId}) — ` +
      `whatsapp: ${diz(resultado.whatsapp)}, sms: ${diz(resultado.sms)}, ` +
      `email: ${diz(resultado.email)}`
  );

  return resultado;
};

export default EnviarCobrancaService;
