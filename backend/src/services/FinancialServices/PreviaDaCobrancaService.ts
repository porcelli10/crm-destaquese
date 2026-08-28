import { Op } from "sequelize";

import SmsIntegration from "../../models/SmsIntegration";
import Whatsapp from "../../models/Whatsapp";
import { contarSms } from "../../helpers/smsSegments";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import {
  VARIAVEIS_DE_COBRANCA,
  renderizarCobranca
} from "../../helpers/mensagemDeCobranca";
import { estaBloqueado } from "../SmsServices/SmsOptOutService";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import { obterMensagemDeCobranca } from "./CobrancaSettingsService";
import {
  carregarLancamento,
  resolverConexao,
  ultimaEntradaDoTicket
} from "./EnviarCobrancaService";
import Ticket from "../../models/Ticket";

/**
 * O que o modal de cobranca precisa saber ANTES de alguem clicar em enviar.
 *
 * Ele existe para que nenhuma das tres recusas previsiveis aconteca depois do
 * clique: janela fechada (template obrigatorio), numero descadastrado do SMS e
 * empresa sem conta de SMS conectada. Descobrir isso no erro custaria uma
 * cobranca que o cliente nao recebeu e um lojista procurando defeito na
 * conexao.
 *
 * **Nunca lanca por indisponibilidade.** Canal fora do ar vira um `disponivel:
 * false` com motivo, nao um 400 — o outro canal continua servindo, e a tela
 * precisa poder explicar os dois.
 */

export interface PreviaDeCanalSms {
  disponivel: boolean;
  motivo?: "sem_integracao" | "sem_numero" | "descadastrado";
  segmentos: number;
  caracteres: number;
  alfabeto: "gsm" | "unicode";
  /**
   * Os caracteres fora do GSM-03.38 que dobraram a conta, sem repetir.
   *
   * E o que permite a tela dizer "tire o c-cedilha e a mensagem custa metade"
   * em vez de so mostrar o dobro do preco sem explicacao — um unico acento
   * derruba o segmento de 160 para 70 caracteres.
   */
  forcaramUnicode: string[];
}

export interface PreviaDeCanalWhatsapp {
  disponivel: boolean;
  motivo?: "sem_conexao" | "muitas_conexoes";
  conexaoId: number | null;
  conexaoNome: string | null;
  canal: string | null;
  temJanela: boolean;
  janelaAberta: boolean;
  ultimaEntrada: Date | null;
  /** janela fechada num canal que TEM janela: so sai template */
  precisaTemplate: boolean;
  conexoes: { id: number; name: string }[];
}

const previaDoSms = async (
  companyId: number,
  numero: string | null | undefined,
  texto: string
): Promise<PreviaDeCanalSms> => {
  const contagem = contarSms(texto);

  const base = {
    segmentos: contagem.segmentos,
    caracteres: contagem.caracteres,
    alfabeto: contagem.alfabeto,
    forcaramUnicode: contagem.forcaramUnicode
  };

  /*
   * Sem conta propria conectada o SMS nao sai.
   *
   * A revenda (creditos da Destaque-se) continua no codigo, mas o botao de
   * liberar credito saiu em 25/08 e nao ha mais como abastecer aquele saldo —
   * na pratica ela sempre falha por "sem saldo", uma frase que manda o lojista
   * procurar dinheiro quando o que falta e conectar a conta. Aqui a tela diz o
   * que realmente falta.
   */
  const integracao = await SmsIntegration.findOne({
    where: { companyId, active: true },
    attributes: ["id", "apiKey"]
  });

  if (!integracao?.apiKey) {
    return { ...base, disponivel: false, motivo: "sem_integracao" };
  }

  if (!numero) return { ...base, disponivel: false, motivo: "sem_numero" };

  if (await estaBloqueado(numero, companyId)) {
    return { ...base, disponivel: false, motivo: "descadastrado" };
  }

  return { ...base, disponivel: true };
};

const previaDoWhatsapp = async (
  companyId: number,
  contactId: number | null,
  escolhida?: number | null
): Promise<PreviaDeCanalWhatsapp> => {
  const conexoes = await Whatsapp.findAll({
    where: { companyId, channel: { [Op.in]: CANAIS_COM_TEMPLATE } },
    attributes: ["id", "name"],
    order: [["name", "ASC"]]
  });

  const lista = conexoes.map(c => ({ id: c.id, name: c.name }));

  const vazio: PreviaDeCanalWhatsapp = {
    disponivel: false,
    conexaoId: null,
    conexaoNome: null,
    canal: null,
    temJanela: false,
    janelaAberta: false,
    ultimaEntrada: null,
    precisaTemplate: false,
    conexoes: lista
  };

  let whatsapp: Whatsapp;

  try {
    whatsapp = await resolverConexao(companyId, contactId, escolhida);
  } catch {
    /*
     * A previa NAO propaga o erro do resolvedor: ela devolve as opcoes para a
     * tela desenhar o seletor. Lancar aqui deixaria o modal sem abrir, e a
     * pessoa sem saber que bastava escolher o numero.
     */
    return {
      ...vazio,
      motivo: lista.length ? "muitas_conexoes" : "sem_conexao"
    };
  }

  /*
   * A janela e do ATENDIMENTO daquele contato naquela conexao, e por isso a
   * busca e escopada pelas duas coisas. Sem atendimento nenhum, nao ha entrada
   * para medir: janela FECHADA, que e o caso normal de quem nunca escreveu.
   */
  const ticket = contactId
    ? await Ticket.findOne({
        where: { contactId, companyId, whatsappId: whatsapp.id },
        order: [["updatedAt", "DESC"]],
        attributes: ["id"]
      })
    : null;

  const ultimaEntrada = ticket
    ? await ultimaEntradaDoTicket(ticket.id, companyId)
    : null;

  const temJanela = canalTemJanela(whatsapp.channel);
  const aberta = temJanela ? janelaAberta(ultimaEntrada) : true;

  return {
    disponivel: true,
    conexaoId: whatsapp.id,
    conexaoNome: whatsapp.name,
    canal: whatsapp.channel,
    temJanela,
    janelaAberta: aberta,
    ultimaEntrada,
    precisaTemplate: temJanela && !aberta,
    conexoes: lista
  };
};

const PreviaDaCobrancaService = async ({
  entryId,
  companyId,
  whatsappId,
  mensagem
}: {
  entryId: number | string;
  companyId: number;
  whatsappId?: number | null;
  /** texto em edicao; sem ele vale o modelo gravado da empresa */
  mensagem?: string | null;
}) => {
  const entry = await carregarLancamento(entryId, companyId);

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

  const [sms, whatsapp] = await Promise.all([
    previaDoSms(companyId, entry.contact?.number, texto),
    previaDoWhatsapp(companyId, entry.contactId || null, whatsappId)
  ]);

  return {
    entry: {
      id: entry.id,
      type: entry.type,
      description: entry.description,
      amount: entry.amount,
      dueDate: entry.dueDate,
      paidAt: entry.paidAt,
      chargeCount: entry.chargeCount || 0,
      lastChargedAt: entry.lastChargedAt || null
    },
    contato: entry.contact
      ? {
          id: entry.contact.id,
          name: entry.contact.name,
          number: entry.contact.number
        }
      : null,
    modelo,
    mensagem: texto,
    variaveis: VARIAVEIS_DE_COBRANCA,
    sms,
    whatsapp
  };
};

export default PreviaDaCobrancaService;
