import { logger } from "../../utils/logger";
import Contact from "../../models/Contact";
import ServiceOrder from "../../models/ServiceOrder";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { telefoneDaOs } from "./telefoneDaOs";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";

/**
 * Para QUEM o CRM fala quando manda uma Ordem de Serviço.
 *
 * ## O buraco que isto fecha
 *
 * Falar com o cliente exige um **ticket** — é ele que carrega a conexão, ou
 * seja, o canal. Até 2026-09-10 a busca tinha três degraus (ticket informado →
 * ticket de origem da O.S. → último atendimento do contato) e desistia quando
 * os três eram nulos, com `ERR_SERVICE_ORDER_NO_TICKET_TO_SEND` — a chave crua
 * na tela, porque nem tradução ela tinha.
 *
 * O que ninguém tinha notado é que esse é o caso NORMAL: o `ServiceOrderModal`
 * tinha só "Nome" e "Telefone" como texto livre, então **a O.S. do balcão
 * nascia sem contato e sem ticket**. Medido na produção naquele dia: **27 das
 * 30 O.S. da base inteira**, e todas as 15 da Leo Cell, a empresa que usa o
 * módulo. Seis tentativas de envio falharam em 72 h.
 *
 * E o `customerPhone` estava ali, preenchido, e nunca era usado.
 *
 * ## O quarto degrau, e por que ele é o telefone
 *
 * Metade dos telefones **já existe como contato** — 7 dos 13 na Leo Cell. A
 * O.S. simplesmente não estava amarrada a ele. Então o quarto degrau não é
 * "criar contato": é procurar pelo telefone **por todas as grafias do 9º
 * dígito** (`FindContactByNumber`) e criar só quando de fato não existe.
 *
 * A busca tolerante não é luxo: o contato do Rodrigo está gravado como
 * `558387143679` e o telefone da O.S. dele é `5583987143679`. Busca exata não
 * acharia, e o CRM criaria um SEGUNDO contato para a mesma pessoa — o defeito
 * que já obrigou a mesclar 43 pares à mão em 2026-07-17 e 137 em 2026-08-31.
 *
 * ## Quem CRIA e quem só PROCURA
 *
 * O envio (uma pessoa clicou num botão) cria o CONTATO. O aviso automático de
 * mudança de status **só procura**, e a diferença não é preciosismo: criar
 * cadastro é um efeito que ninguém pediu ao trocar um status, e o aviso é texto
 * livre — que a janela de 24h recusa de qualquer forma num contato que nunca
 * escreveu. Criar contato para uma mensagem que não sai é pior do que não
 * avisar.
 *
 * ## O ATENDIMENTO não é criado aqui, e isso é o ponto
 *
 * `FindOrCreateTicketService` abre o ticket em `pending`, ou seja **na fila
 * FixIA**. Criá-lo junto com o contato encheria a fila de cards de gente que
 * entrou na loja e nunca escreveu — e na maioria dos casos para nada, porque
 * sem template a mensagem não sai mesmo.
 *
 * Então: aqui só se PROCURA atendimento. Quem decide abrir um é o envio, depois
 * de confirmar que tem por onde mandar — e chama `abrirAtendimentoParaOs`.
 * Contato sem atendimento é, por construção, contato com a **janela fechada**:
 * nunca houve mensagem nenhuma.
 */
export interface DestinoDaOs {
  ticketId?: number;
  contactId?: number;
  /** Por que não deu, quando não deu — para a frase na tela e para o log. */
  motivo?: "sem_telefone" | "telefone_incompleto" | "sem_atendimento";
}

// A régua do telefone mora em `./telefoneDaOs` desde 2026-09-18 (a criação da
// O.S. passou a usá-la). Reexportada para quem já importava daqui.
export { telefoneDaOs };

/**
 * A conexão por onde falar, quando não há atendimento de onde tirá-la.
 *
 * Uma só na empresa (15 das 16): é ela. Mais de uma — hoje só a Ritech, com
 * Varejo e Atacado — a mais recente CONECTADA, porque **a O.S. não tem campo
 * nenhum que diga por qual número o cliente veio**. Recusar obrigaria o balcão a
 * escolher uma conexão que ele não sabe qual é; quem quiser outra manda pelo
 * "Enviar" de dentro do atendimento certo, que informa o `ticketId` e nem chega
 * neste degrau.
 */
const conexaoParaEnviar = async (
  companyId: number
): Promise<Whatsapp | null> => {
  const conectada = await Whatsapp.findOne({
    where: { companyId, status: "CONNECTED" },
    order: [["updatedAt", "DESC"]]
  });

  if (conectada) return conectada;

  /*
   * Nenhuma conectada ainda não é motivo para desistir aqui: seguindo, o erro
   * que chega na tela é o que a Meta respondeu — mais específico do que um "sem
   * conexão" nosso, e é ele que diz se o problema é token, número ou janela.
   */
  return Whatsapp.findOne({
    where: { companyId },
    order: [["updatedAt", "DESC"]]
  });
};

const ultimoTicketDoContato = async (
  contactId: number,
  companyId: number
): Promise<number | undefined> => {
  const ultimo = await Ticket.findOne({
    where: { contactId, companyId },
    order: [["updatedAt", "DESC"]],
    attributes: ["id"]
  });

  return ultimo?.id;
};

/**
 * Abre o atendimento para mandar a O.S., quando o contato ainda não tem nenhum.
 *
 * Fica separado do resolvedor de propósito — ver o comentário do topo: o ticket
 * nasce em `pending`, na fila FixIA, e só vale a pena existir quando há de fato
 * uma mensagem para sair.
 */
export const abrirAtendimentoParaOs = async (
  contactId: number,
  companyId: number
): Promise<number | undefined> => {
  const contato = await Contact.findOne({ where: { id: contactId, companyId } });

  if (!contato) return undefined;

  const conexao = await conexaoParaEnviar(companyId);

  if (!conexao) return undefined;

  const ticket = await FindOrCreateTicketService(
    contato,
    conexao.id,
    0,
    companyId
  );

  logger.info(
    `[O.S.] atendimento ${ticket.id} aberto para o contato ${contactId} (empresa ${companyId})`
  );

  return ticket.id;
};

/**
 * Reabre, para a O.S., o atendimento FECHADO ou que só existe pelo histórico
 * importado — o mesmo ticket, em `pending`, sem a marca de importação.
 *
 * Oficial TI 27/10/2026: O.S. de balcão de cliente que já tinha conversado
 * (contato importado em 02/10, ticket fechado de julho) era mandada por esse
 * ticket e ele continuava fechado — nenhum card no Kanban para a loja marcar
 * como finalizado, enquanto a O.S. de telefone novo ganhava o seu pelo
 * `abrirAtendimentoParaOs`. Decisão do Fabio no dia: o card que existe, inclusive
 * finalizado ou de histórico, é reaproveitado e volta ao funil.
 *
 * Passa pelo `FindOrCreateTicketService` com a conexão DO PRÓPRIO ticket para
 * que seja ele o achado e reaberto (motivo de finalização limpo, tracking
 * reiniciado), e não um ticket novo em outra conexão.
 */
export const reabrirAtendimentoParaOs = async (
  ticket: Pick<Ticket, "id" | "contactId" | "whatsappId">,
  companyId: number
): Promise<number> => {
  const contato = await Contact.findOne({
    where: { id: ticket.contactId, companyId }
  });

  if (!contato || !ticket.whatsappId) return ticket.id;

  const reaberto = await FindOrCreateTicketService(
    contato,
    ticket.whatsappId,
    0,
    companyId
  );

  logger.info(
    `[O.S.] atendimento ${ticket.id} reaberto no funil como ${reaberto.id} para o contato ${ticket.contactId} (empresa ${companyId})`
  );

  return reaberto.id;
};

const ResolverDestinoDaOsService = async ({
  serviceOrder,
  companyId,
  ticketId,
  criarContato = false
}: {
  serviceOrder: ServiceOrder;
  companyId: number;
  ticketId?: number;
  /** Só o CONTATO. O atendimento é sempre `abrirAtendimentoParaOs`. */
  criarContato?: boolean;
}): Promise<DestinoDaOs> => {
  // 1º degrau: quem chamou disse por qual atendimento falar.
  if (ticketId) return { ticketId, contactId: serviceOrder.contactId };

  // 2º: o atendimento de onde a O.S. nasceu.
  if (serviceOrder.ticketId) {
    return {
      ticketId: serviceOrder.ticketId,
      contactId: serviceOrder.contactId
    };
  }

  // 3º: o contato já vinculado — o atendimento mais recente dele.
  if (serviceOrder.contactId) {
    const ultimo = await ultimoTicketDoContato(
      serviceOrder.contactId,
      companyId
    );
    if (ultimo) return { ticketId: ultimo, contactId: serviceOrder.contactId };
  }

  // 4º: o telefone digitado no balcão.
  const { numero, motivo } = telefoneDaOs(serviceOrder.customerPhone);

  if (!numero) return { motivo, contactId: serviceOrder.contactId };

  let contato: Contact | null = await FindContactByNumber(numero, companyId);

  if (!contato) {
    if (!criarContato) return { motivo: "sem_atendimento" };

    const conexao = await conexaoParaEnviar(companyId);

    /*
     * `CreateOrUpdateContactService` e não `CreateContactService`: é ele que tem
     * a regra do 9º dígito e a trava que **nunca sobrescreve nome posto por
     * atendente**. Um contato que já se chama "Luciana X Walter" não passa a se
     * chamar "Luciana Conceição" porque alguém digitou assim no balcão.
     */
    contato = await CreateOrUpdateContactService({
      name: serviceOrder.customerName || numero,
      number: numero,
      isGroup: false,
      companyId,
      whatsappId: conexao?.id
    });
  }

  const ultimo = await ultimoTicketDoContato(contato.id, companyId);

  /*
   * Atendimento que existe é REAPROVEITADO, inclusive fechado — é o que o 3º
   * degrau já fazia desde 2026-07-27. Aqui ele volta como está: o resolvedor
   * também serve ao aviso de status, que é só leitura. Quem reabre o fechado
   * (ou de histórico) é o ENVIO, com `reabrirAtendimentoParaOs` — desde
   * 28/10/2026, para a O.S. ter card no Kanban.
   */
  if (ultimo) return { ticketId: ultimo, contactId: contato.id };

  /*
   * Contato achado (ou criado) e sem atendimento nenhum. Não abrimos um aqui:
   * quem faz isso é `abrirAtendimentoParaOs`, e só depois de o envio confirmar
   * que tem por onde mandar. O `contactId` volta preenchido de propósito — é ele
   * que a O.S. grava, e é o que faz o aviso de status alcançar este cliente
   * quando ele finalmente escrever.
   */
  return { motivo: "sem_atendimento", contactId: contato.id };
};

export default ResolverDestinoDaOsService;
