import { Op } from "sequelize";
import Setting from "../../models/Setting";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import formatBody from "../../helpers/Mustache";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import {
  canalTemJanela,
  janelaAberta
} from "../../helpers/janelaDeConversa";
import ultimaEntradaDoTicket from "../MessageServices/UltimaEntradaDoTicketService";
import {
  escolherSaudacao,
  saudacaoHabilitada
} from "../../helpers/saudacaoAoAceitar";
import { logger } from "../../utils/logger";

interface Request {
  ticket: Ticket;
  companyId: number;
  /** quem clicou em Aceitar — é o nome dele que vai na apresentação */
  userId?: number | null;
}

interface Resultado {
  enviada: boolean;
  motivo?:
    | "desligada"
    | "sem_texto"
    | "sem_atendente"
    | "grupo"
    | "janela_fechada"
    | "falhou";
}

/**
 * A apresentação que sai quando uma PESSOA aceita o atendimento.
 *
 * "Bom dia Maria! Meu nome é Hellen e vou prosseguir com seu atendimento" —
 * exatamente o que quatro empresas já mandavam digitando um atalho de resposta
 * rápida (516 mensagens medidas em 2026-09-25, 435 delas numa loja só). Ver
 * `helpers/saudacaoAoAceitar` para o levantamento que desenhou as regras.
 *
 * ## Por que o envio mora no BACKEND
 *
 * Porque no frontend ele já existia e alcançava um botão de três. O aceite tem
 * três portas — o card da lista, o cabeçalho da conversa e a gaveta do Kanban
 * —, e a versão herdada do atendechat vivia dentro de UMA delas, com o texto
 * cravado no bundle. Pendurado no `UpdateTicketService`, no mesmo `if` que já
 * decide o webhook do agente de IA e a linha do tempo, os três ganham a
 * saudação de graça e a próxima porta nasce coberta.
 *
 * ## `AUTOR_SISTEMA`, e não o atendente
 *
 * A mensagem leva o nome da pessoa, mas ela não a escreveu: saiu de uma
 * configuração, num clique que quer dizer "assumi este atendimento". É a mesma
 * família do aviso de O.S. e do encerramento automático, e o selo da conversa
 * escreve "Envio automático do sistema".
 *
 * Creditá-la ao atendente (`origin: "user"`) teria um custo que não é de
 * vocabulário: o relatório **celular × CRM** conta as respostas humanas por
 * `origin`, e cada aceite viraria uma "resposta pelo CRM". O indicador de
 * adoção do painel — que é sobre o que a operação decide coisas — passaria a
 * subir sozinho a cada clique em Aceitar.
 *
 * > **O que ele NÃO evita, e vale saber antes de ligar:** o "Tempo até a 1ª
 * > resposta" (`messageTimes`, no Dashboard e nos Relatórios) conta a primeira
 * > mensagem `fromMe` seja qual for a origem. Com a saudação ligada, esse
 * > tempo passa a medir o tempo até o ACEITE. Nas quatro empresas que já
 * > mandavam a saudação por resposta rápida isso já acontece hoje; nas outras,
 * > a mediana cai no dia em que o interruptor for ligado.
 */
const EnviarSaudacaoAoAceitarService = async ({
  ticket,
  companyId,
  userId
}: Request): Promise<Resultado> => {
  try {
    /*
     * Grupo não tem a quem se apresentar, e a Cloud API nem fala com grupo.
     * Era a única guarda que o código herdado do frontend já tinha.
     */
    if (ticket.isGroup) return { enviada: false, motivo: "grupo" };

    /*
     * Sem atendente não há apresentação possível — a frase inteira é sobre
     * quem assumiu. É o caso do rateio automático e da automação "Vincular
     * Responsável", que não mandam a bandeira, e também o de um aceite sem
     * `userId` chegando por algum caminho novo.
     */
    if (!userId) return { enviada: false, motivo: "sem_atendente" };

    /*
     * As duas chaves numa consulta só: a mesma tabela, o mesmo escopo, e a
     * segunda só interessa se a primeira estiver ligada.
     */
    const settings = await Setting.findAll({
      where: {
        companyId,
        key: { [Op.in]: ["sendGreetingAccepted", "greetingAcceptedMessage"] }
      },
      attributes: ["key", "value"]
    });

    const ligada = saudacaoHabilitada(
      settings.find(s => s.key === "sendGreetingAccepted")?.value
    );
    if (!ligada) return { enviada: false, motivo: "desligada" };

    const user = await User.findOne({
      where: { id: userId, companyId },
      attributes: ["id", "name", "acceptGreeting"]
    });

    /*
     * O `companyId` entra na BUSCA do usuário, não numa conferência depois:
     * um id de outra empresa devolveria o nome de alguém que não é desta loja
     * dentro de uma mensagem para o cliente dela.
     */
    if (!user) return { enviada: false, motivo: "sem_atendente" };

    const texto = escolherSaudacao(
      user.acceptGreeting,
      settings.find(s => s.key === "greetingAcceptedMessage")?.value
    );
    if (!texto) return { enviada: false, motivo: "sem_texto" };

    /*
     * A janela de 24h da Meta.
     *
     * Aceitar quase sempre acontece logo depois de o cliente escrever, então
     * ela quase sempre está aberta — mas um pendente parado há três dias
     * aceito hoje é texto livre recusado, e a recusa chegaria como erro no
     * meio de um aceite que deu certo. Conferimos antes para não gastar a
     * chamada, e o `catch` lá embaixo cobre a corrida de quem virar as 24h
     * entre esta leitura e o envio.
     *
     * Só o canal oficial tem janela; nos outros não há o que perguntar.
     */
    if (canalTemJanela(ticket.whatsapp?.channel)) {
      const ultima = await ultimaEntradaDoTicket(ticket.id, companyId);
      if (!janelaAberta(ultima)) {
        return { enviada: false, motivo: "janela_fechada" };
      }
    }

    const corpo = formatBody(texto, ticket.contact, { atendente: user.name });

    await SendWhatsAppMessage({
      body: corpo,
      ticket,
      autor: AUTOR_SISTEMA
    });

    return { enviada: true };
  } catch (err: any) {
    /*
     * NUNCA lança, e a garantia mora aqui e não em quem chama.
     *
     * Ele roda no fim do aceite, que já aconteceu: o atendimento está aberto,
     * o card já mudou de aba na tela de todo mundo e o agente de IA já foi
     * pausado. Um erro ao mandar a APRESENTAÇÃO não pode transformar isso num
     * 500 na cara de quem clicou. E como o `UpdateTicketService` o dispara sem
     * `await`, uma rejeição solta derrubaria o processo no Node — a mesma
     * armadilha já anotada no `retomarAgenteAoSairDaColuna`.
     */
    logger.warn(
      `[saudacao] nao mandei a saudacao do ticket ${ticket?.id}: ${err?.message}`
    );
    return { enviada: false, motivo: "falhou" };
  }
};

export default EnviarSaudacaoAoAceitarService;
