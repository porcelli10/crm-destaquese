import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import axios from "axios";
import { Op } from "sequelize";
import { addMinutes } from "date-fns";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import ManterUmaEtiquetaPorGrupo from "../TagServices/ManterUmaEtiquetaPorGrupoService";
import Schedule from "../../models/Schedule";
import ShowTicketService from "../TicketServices/ShowTicketService";
import UpdateTicketService from "../TicketServices/UpdateTicketService";
import SetTicketKanbanColumnService from "../TicketServices/SetTicketKanbanColumnService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal from "../TemplateServices/EnviarTemplatePeloCanal";
import variaveisDoTemplateParaOTicket from "../TemplateServices/VariaveisDoTemplateParaOTicketService";
import formatBody from "../../helpers/Mustache";
import SendSmsService from "../SmsServices/SendSmsService";
import DispararEventoMetaService from "../MetaAdsServices/DispararEventoMetaService";
import EnviarContatoParaPublicoService from "../MetaAdsServices/EnviarContatoParaPublicoService";
import AvisarNoPainelService from "../TicketServices/AvisarNoPainelService";
import AgendarFunilService from "../MessageFunnelServices/AgendarFunilService";
import ControlarAgenteDeIaService from "../TicketServices/ControlarAgenteDeIaService";
import CriarOsPelaAutomacaoService from "../ServiceOrderServices/CriarOsPelaAutomacaoService";
import RegistrarExecucaoService from "./RegistrarExecucaoService";
import { AcaoExecutada } from "../../models/KanbanAutomationRun";
import { ehTelefoneBrasileiro } from "../../helpers/numeroBrasileiro";
import { reagirAEtiquetasDoAtendimento } from "../TicketServices/EtiquetaQuePausaAgenteService";

const MAX_DELAY_MS = 5 * 60 * 1000; // teto de segurança para o "Aguardar"
const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, Math.min(Math.max(ms, 0), MAX_DELAY_MS)));

interface Origem {
  /** Nome da automação, para o popup dizer de onde veio a atribuição. */
  automacao?: string | null;
  /** Id da automação e da coluna, para o REGISTRO de execução. */
  automationId?: number | null;
  tagId?: number | null;
  /** "on_enter" | "on_leave" | "idle" — o que disparou. */
  event?: string | null;
  /** Nome da coluna, para o aviso de painel dizer para onde o card foi. */
  coluna?: string | null;
  /** Quem moveu o card, quando foi uma pessoa. Não é avisada do próprio clique. */
  actionUserId?: number | null;
  /**
   * O prazo estourado, por extenso ("2 horas"), quando quem disparou foi o
   * gatilho de TEMPO. É o que faz o alerta dizer "está há 2 horas em
   * Orçamento" em vez de só "card parado" — e vem de quem mediu, porque só
   * ele sabe qual prazo venceu.
   */
  prazo?: string | null;
}

/**
 * Executa, em ordem, uma lista de ações de automação sobre um ticket.
 * Ações suportadas: message, sms, template, funnel, webhook, add_tag,
 * remove_tag, move_column, assign_user, notify, agent_pause, agent_resume, agent_followup,
 * delay, create_activity, create_service_order, close_ticket, meta_audience, meta_event.
 * As demais
 * (creative, conversion, ai_agent, duplicate) ficam registradas como
 * "em breve".
 * Best-effort: uma ação que falha não interrompe as demais.
 */
const ExecuteAutomationActionsService = async (
  actions: any[],
  ticketId: number,
  companyId: number,
  origem: Origem = {}
): Promise<void> => {
  if (!Array.isArray(actions) || !actions.length) return;

  let ticket = await ShowTicketService(ticketId, companyId);

  /*
   * O que cada ação fez, na ordem em que rodaram.
   *
   * A fila é best-effort — uma ação que falha NÃO interrompe as seguintes —,
   * e até aqui isso só existia no log do container, que some. É esta lista
   * que a gaveta "Execuções de Automação" abre no chevron, e é ela que
   * distingue "rodou tudo" de "rodou metade".
   */
  const resultados: AcaoExecutada[] = [];

  for (const a of actions) {
    let acaoOk = true;
    let acaoMotivo: string | undefined;

    try {
      switch (a.type) {
        case "message":
          if (a.body) {
            await SendWhatsAppMessage({
              body: formatBody(a.body, ticket.contact),
              ticket,
              autor: AUTOR_SISTEMA
            });
          }
          break;

        case "template":
          if (a.templateName) {
            /*
             * As variáveis `{{n}}` são resolvidas contra ESTE atendimento: o
             * nome do contato ou um campo do card ("Valor da promoção"). Sem
             * isto, template com variável era recusado pela Meta (132000).
             * Variável que ficaria vazia é falha registrada, não envio.
             */
            const variaveis = await variaveisDoTemplateParaOTicket(
              a.templateVariables,
              ticket
            );
            if (!variaveis.ok) {
              throw new Error(`template não enviado: ${variaveis.motivo}`);
            }
            const params = {
              ticket,
              templateName: a.templateName,
              languageCode: a.languageCode || "pt_BR",
              components: variaveis.components || a.components,
              previewBody: a.previewBody,
              autor: AUTOR_SISTEMA
            };
            await EnviarTemplatePeloCanal(params);
          }
          break;

        /*
         * SMS.
         *
         * Diferente de toda outra ação daqui, esta CUSTA DINHEIRO por
         * execução — e quem paga é o cliente, na conta dele no provedor
         * (BYOA). Medido em 26/08/2026: 284 cards entram em alguma coluna por
         * dia. Uma automação numa coluna movimentada é R$ 28 a R$ 34 por dia
         * na rota da Comtele, e o DOBRO se o texto tiver acento: um único
         * caractere fora do GSM-03.38 joga a mensagem para UCS-2, onde o
         * segmento cai de 160 para 70 caracteres.
         *
         * Nada disso é decidido aqui. `SendSmsService` é a implementação
         * única do envio: ele confere o descadastro ANTES de qualquer coisa
         * (Anatel e LGPD), recusa quando a empresa não conectou conta no
         * provedor, e nunca lança.
         */
        case "sms":
          if (a.body) {
            const numero = ticket.contact?.number || "";

            /*
             * `Contact.number` nem sempre é telefone: no Instagram Direct ele
             * guarda o IGSID, 17 dígitos. A validação do `SendSmsService` só
             * exige 10, então o IGSID passaria — e o provedor cobraria a
             * tentativa de mandar SMS para um número que não existe.
             */
            if (!ehTelefoneBrasileiro(numero)) {
              logger.warn(
                `[automacao] SMS não enviado: ${numero} não tem cara de ` +
                  `telefone brasileiro (ticket ${ticket.id})`
              );
              break;
            }

            const resultado = await SendSmsService({
              companyId,
              numero,
              texto: formatBody(a.body, ticket.contact),
              // Aparece no extrato, para o SMS da automação não se confundir
              // com o de campanha na hora de explicar uma fatura.
              origem: `automacao-kanban${
                origem.automacao ? `:${origem.automacao}` : ""
              }`
            });

            /*
             * O resultado vai para o log SEMPRE, e não só na falha: sem envio
             * bem-sucedido registrado, "mandei e não chegou" não tem por onde
             * começar — foi o que custou uma tarde em 25/08. Quem responde de
             * verdade é a aba Entregas, que consulta o provedor.
             */
            if (resultado.ok) {
              logger.info(
                `[automacao] SMS enviado para ${numero} (ticket ${ticket.id}, ` +
                  `${resultado.segmentos} segmento(s), id ${resultado.idExterno})`
              );
            } else {
              logger.warn(
                `[automacao] SMS recusado para ${numero} (ticket ${ticket.id}): ` +
                  `${resultado.motivo}${
                    resultado.detalhe ? ` — ${resultado.detalhe}` : ""
                  }`
              );
            }
          }
          break;

        case "webhook":
          if (a.webhookUrl) {
            await axios.post(
              a.webhookUrl,
              {
                event: "kanban.automation",
                ticketId: ticket.id,
                ticketUuid: ticket.uuid,
                number: ticket.contact?.number,
                contactName: ticket.contact?.name,
                companyId
              },
              { timeout: 15000 }
            );
          }
          break;

        case "add_tag":
          if (a.tagId) {
            const exists = await TicketTag.findOne({
              where: { ticketId: ticket.id, tagId: a.tagId }
            });
            if (!exists) {
              await TicketTag.create({
                ticketId: ticket.id,
                tagId: a.tagId
              } as any);
              // Uma etiqueta por grupo (Setting gruposDeEtiquetaExclusivos). Nunca lança.
              const tiradasPeloGrupo = await ManterUmaEtiquetaPorGrupo({
                ticketId: ticket.id,
                companyId,
                adicionadas: [Number(a.tagId)]
              });
              await reagirAEtiquetasDoAtendimento({
                ticketId: ticket.id,
                companyId,
                adicionadas: [a.tagId],
                removidas: tiradasPeloGrupo
              });
            }
          }
          break;

        case "remove_tag":
          if (a.tagId) {
            const tiradas = await TicketTag.destroy({
              where: { ticketId: ticket.id, tagId: a.tagId }
            });
            if (tiradas > 0) {
              await reagirAEtiquetasDoAtendimento({
                ticketId: ticket.id,
                companyId,
                removidas: [a.tagId]
              });
            }
          }
          break;

        case "move_column":
          /*
           * Passa pelo `SetTicketKanbanColumnService`, nunca por `TicketTag`
           * cru — e isto foi uma correção, não um estilo.
           *
           * Este `case` era uma CÓPIA da troca de coluna: lia as colunas do
           * quadro, apagava as outras e criava a de destino. Fazia o card
           * mudar de lugar e mais nada — sem linha do tempo, sem carimbar o
           * `pipelineId`, sem o aviso de entrada no Suporte e sem a devolução
           * para a fila que a coluna Suporte passou a fazer em 2026-09-02.
           *
           * O sintoma medido no dia: das 7 entradas na coluna Suporte depois
           * daquele deploy, **6 viraram `pending` e uma ficou `open`** — a
           * única movida por automação. O card aparecia na coluna e não na aba
           * Suporte de Atendimentos, e não havia erro em lugar nenhum.
           *
           * É exatamente a divergência que o comentário do
           * `SetTicketKanbanColumnService` já prometia evitar: duas
           * implementações discordam no que é silencioso.
           *
           * Ele NÃO dispara automações (quem chama decide), então chamá-lo
           * daqui não cria laço.
           */
          if (a.targetTagId) {
            await SetTicketKanbanColumnService({
              ticketId: ticket.id,
              tagId: Number(a.targetTagId),
              companyId,
              // A automação não tem pessoa por trás: quem move é o sistema, e
              // a linha do tempo escreve isso em vez de chutar um nome.
              actionUserId: null,
              via: "automation"
            });
          }
          break;

        case "assign_user":
          if (a.userId) {
            /*
             * Passa pelo `UpdateTicketService`, nunca por `ticket.update`.
             *
             * O update cru fazia três coisas erradas de uma vez, todas
             * silenciosas: (1) não mexia no status, então o ticket ficava
             * em `pending` com o nome do atendente pendurado e NÃO
             * aparecia na aba Equipe dele — na prática ele era marcado, e
             * não chamado; (2) não disparava `ticket.assigned`, o evento
             * que PAUSA o agente de IA, então o robô seguia respondendo
             * por cima da pessoa que acabara de receber a conversa; (3)
             * não deixava marcador na linha do tempo, e depois ninguém
             * explicava por que aquele atendimento era de quem era.
             *
             * Só promove `pending -> open`. Atendimento já aberto troca de
             * dono e mais nada, e `closed` NÃO é reaberto: automação de
             * coluna ressuscitando atendimento encerrado é surpresa cara,
             * e quem quer retomar reabre na tela.
             */
            const status = ticket.status === "pending" ? "open" : undefined;
            await UpdateTicketService({
              ticketData: { userId: Number(a.userId), status },
              ticketId: ticket.id,
              companyId,
              actionOrigin: "system",
              avisoDeAtribuicao: {
                ativo: a.notify !== false,
                automacao: origem.automacao ?? null
              }
            });
            // As ações seguintes leem o ticket; sem recarregar, uma
            // mensagem logo abaixo sairia com o estado anterior.
            ticket = await ShowTicketService(ticketId, companyId);
          }
          break;

        case "delay":
          await sleep((Number(a.seconds) || 0) * 1000);
          // recarrega o ticket após a espera (estado pode ter mudado)
          ticket = await ShowTicketService(ticketId, companyId);
          break;

        case "create_activity":
          await Schedule.create({
            body: a.body || "Atividade (automação)",
            sendAt: addMinutes(new Date(), Number(a.minutes) || 60),
            contactId: ticket.contactId,
            ticketId: ticket.id,
            companyId,
            status: "PENDENTE"
          } as any);
          break;

        case "meta_audience": {
          /*
           * O lead entra num público personalizado da Meta, para remarketing.
           *
           * O público é escolhido NA AÇÃO, de uma lista que vem da conta de
           * anúncios — o CRM não cria público: quem organiza a conta é o
           * marketing, no Gerenciador de Públicos, e criar por aqui espalharia
           * públicos órfãos numa conta que não é nossa.
           *
           * O serviço nunca lança: alimentar um público não pode derrubar o
           * template que vem depois nem o movimento do card. O motivo da
           * recusa vai para o log com a frase pronta.
           */
          const r = await EnviarContatoParaPublicoService({
            ticketId: ticket.id,
            companyId,
            audienceId: String(a.audienceId || "")
          });

          if (!r.enviado) {
            logger.warn(
              `KanbanAutomation: lead do ticket ${ticket.id} não entrou no público da Meta — ${r.motivo}`
            );
          }
          break;
        }

        case "meta_event": {
          /*
           * Devolve um evento de conversão à Meta (Purchase, LeadSubmitted…)
           * para os pixels escolhidos na ação. Ação que não fez nada é FALHA
           * na gaveta de execuções: o motivo mais comum é o atendimento não
           * ter vindo de anúncio, e "rodou" esconderia isso.
           */
          const r = await DispararEventoMetaService({
            ticketId: ticket.id,
            companyId,
            eventName: String(a.eventName || ""),
            configIds: Array.isArray(a.configIds) ? a.configIds : [],
            value: a.value,
            currency: a.currency,
            automationId: origem.automationId ?? null
          });

          if (!r.enviado) {
            acaoOk = false;
            acaoMotivo = r.motivo;
            logger.warn(
              `KanbanAutomation: evento ${a.eventName} do ticket ${ticket.id} não foi à Meta — ${r.motivo}`
            );
          }
          break;
        }

        case "funnel": {
          /*
           * O funil de mensagens: o card entrou, e AQUELE lead entra numa
           * sequencia cadastrada em Administracao › Funis de mensagem.
           *
           * Nao confundir com o `delay` logo abaixo, que e um `sleep`
           * DENTRO da execucao — ele segura o processo e so serve para
           * separar duas mensagens por alguns segundos. Aqui cada passo vira
           * um job com `delay` proprio, entao "o SMS daqui a duas horas"
           * passa a existir.
           *
           * O `tagId` vai junto porque e ele que a guarda usa depois: card
           * que saiu da coluna encerra o que ainda nao disparou.
           *
           * > Substituiu a acao `cadence`, que guardava os passos no JSON
           * > desta mesma automacao. Ela nao dava para reusar (8 empresas
           * > repetiam as mesmas 3 automacoes a mao), so aceitava UM passo
           * > por canal, e vivia so nos jobs do Redis. Zero automacoes a
           * > usavam em producao quando foi trocada.
           */
          const agendados = await AgendarFunilService({
            companyId,
            ticket,
            tagId: origem.tagId ?? null,
            funnelId: Number(a.funnelId),
            automacao: origem.automacao ?? null
          });

          /*
           * Zero passos conta como FALHA no registro de execucao, e nao como
           * sucesso silencioso: um funil desligado, apagado, sem passo ativo
           * ou cujo contato nao tem telefone nem e-mail nao fez nada, e a
           * gaveta de execucoes tem de dizer isso. E a mesma regua do
           * `agent_pause` respondendo `despachado: false`.
           */
          if (!agendados) {
            throw new Error(
              "nenhum passo agendado: funil desligado, sem passo ativo, ja andando neste card, ou contato sem telefone/e-mail"
            );
          }

          break;
        }

        case "notify": {
          /*
           * Só avisa. Não atribui, não muda status, não pausa o agente.
           *
           * Era isso que faltava: até aqui o popup só existia de carona no
           * `assign_user`, e quem queria apenas ser avisado tinha de aceitar
           * junto a troca de dono, a ida para a aba Equipe e o
           * `ticket.assigned` que PAUSA o agente de IA. São coisas diferentes,
           * e agora são ações diferentes.
           *
           * `userIds` é lista; `userId` sozinho é aceito porque é o formato
           * que a mão escreve ao copiar a ação de atribuir ao lado.
           */
          const escolhidos: (number | string)[] = Array.isArray(a.userIds)
            ? [...a.userIds]
            : a.userId
            ? [a.userId]
            : [];

          /*
           * "O responsável pelo atendimento" (2026-10-30): quem está com o
           * ticket AGORA, decidido na hora do disparo. É o destinatário certo
           * do gatilho "Cliente sem resposta da equipe" — fixar nomes na
           * automação avisaria quem não está com aquele cliente.
           */
          if (a.paraResponsavel === true && ticket.userId) {
            escolhidos.push(ticket.userId);
          }

          // O gatilho "cliente sem resposta" fala da ESPERA do cliente, não do
          // tempo do card na coluna: o texto padrão de prazo ("Card há 10 min
          // em…") diria a coisa errada.
          const esperaDoCliente = origem.event === "client_waiting";
          const mensagemPadrao = esperaDoCliente
            ? `O cliente respondeu e está sem resposta da equipe há ${origem.prazo ?? "alguns minutos"}`
            : null;

          await AvisarNoPainelService({
            ticketId: ticket.id,
            companyId,
            userIds: escolhidos,
            mensagem: a.body || mensagemPadrao,
            coluna: origem.coluna ?? null,
            automacao: origem.automacao ?? null,
            actionUserId: origem.actionUserId ?? null,
            // "No meio da tela": o alerta vira um diálogo que exige fechar,
            // em vez da faixa que sai sozinha. É escolha de QUEM CONFIGURA a
            // ação, não do gatilho — um aviso de entrada na coluna pode ser
            // tão urgente quanto um SLA estourado, e o contrário também.
            central: a.central === true,
            prazo: esperaDoCliente ? null : origem.prazo ?? null
          });
          break;
        }

        case "return_to_agent": {
          /*
           * "Devolver ao agente" (2026-10-30): tira o atendimento da equipe
           * (`open` → `pending`, sem dono) e o agente de IA assume.
           *
           * É a saída do gatilho "Cliente sem resposta da equipe": quem orçou
           * não respondeu em X minutos, e o cliente que acabou de falar do
           * orçamento não pode ficar esperando. Ao contrário do "Retomar o
           * agente", que não vale em atendimento aceito, aqui a devolução é
           * VISÍVEL: o atendimento sai da aba Equipe e a linha do tempo diz por
           * quê.
           *
           * Passa pelo `UpdateTicketService` — é ele que despacha o
           * `ticket.returned` (o agente retoma e responde o que o cliente deixou
           * pendente) e emite o socket que move o card de aba. A coluna vai
           * junto (`devolucaoAoAgente.coluna`): é ela que faz o agente importar
           * a fala do atendente e saber o preço que foi passado.
           */
          if (ticket.status !== "open") {
            acaoOk = false;
            acaoMotivo = "o atendimento não estava com a equipe";
            break;
          }

          const naoLidas = Number(ticket.unreadMessages || 0);
          const resultado: any = await UpdateTicketService({
            ticketData: { status: "pending", userId: null },
            ticketId: ticket.id,
            companyId,
            actionUserId: null,
            actionOrigin: "system",
            devolucaoAoAgente: {
              motivo: origem.event === "client_waiting" ? "cliente_sem_resposta" : "automacao",
              coluna: origem.coluna ?? null
            }
          });

          if (!resultado?.ticket || resultado.ticket.status !== "pending") {
            throw new Error("o atendimento não foi devolvido — veja o log do backend");
          }

          // O UpdateTicketService zera o contador ao mexer no ticket; o
          // cliente que falou continua sem resposta, e o badge é o sinal disso.
          if (naoLidas > 0) {
            await Ticket.update(
              { unreadMessages: naoLidas },
              { where: { id: ticket.id, companyId }, silent: true }
            );
            await EmitTicketUpdate(ticket.id, companyId);
          }

          ticket = resultado.ticket;
          break;
        }

        case "agent_pause":
        case "agent_resume": {
          /*
           * Cala (ou solta) o agente de IA NAQUELE contato.
           *
           * Dois tipos e uma implementacao so: no catalogo eles precisam ser
           * duas linhas — "Pausar" e "Retomar" sao a acao que se procura, e
           * um seletor dentro da acao esconderia metade dela atras de um
           * clique. No codigo sao a mesma chamada com a rota trocada.
           *
           * A ordem vai para o agente da CONEXAO daquele atendimento, nunca
           * para a empresa inteira: a Ritech tem dois agentes, e pausar o
           * errado cala um contato que nao e dele e deixa o certo
           * respondendo.
           */
          const r = await ControlarAgenteDeIaService({
            ticketId: ticket.id,
            companyId,
            acao: a.type === "agent_pause" ? "pausar" : "retomar",
            automacao: origem.automacao ?? null,
            coluna: origem.coluna ?? null
          });

          if (!r.despachado) {
            acaoOk = false;
            acaoMotivo = r.motivo;
            // O card se move e o robo continua respondendo — o pior desfecho
            // para quem montou uma coluna chamada "Pausar IA". O servico ja
            // logou o detalhe; aqui fica o rastro no vocabulario da automacao.
            logger.warn(
              `KanbanAutomation: "${a.type}" nao alcancou agente nenhum no ticket ${ticket.id} — ${r.motivo}`
            );
          }
          break;
        }

        case "send_to_support": {
          /*
           * Manda o atendimento para o SUPORTE (aba Suporte: pending + etiqueta
           * "Suporte"), pelo ÚNICO caminho que faz isso direito — o
           * EnviarParaSuporteService (2026-11-12). "Adicionar Tag" com a
           * etiqueta Suporte só pendurava a etiqueta: o ticket não voltava para
           * a fila nem avisava ninguém. Pedido da IBTECH: a coluna "3 -
           * AGUARDANDO CLIENTE" terminava os 3 dias sem interação só pausando a
           * IA, e o cliente ficava pendente na FixIA, que a equipe não olha.
           *
           * Atendimento ACEITO fica com quem aceitou (`manterAceito`): a
           * automação não tira o cliente de quem já está falando com ele.
           * Não mexe no agente de IA — para calá-lo, some "Pausar o agente".
           * Import tardio: o serviço puxa o UpdateTicketService (ciclo de carga).
           */
          try {
            const EnviarParaSuporteService = (
              await import("../TicketServices/EnviarParaSuporteService")
            ).default;
            const r = await EnviarParaSuporteService({
              ticketId: ticket.id,
              companyId,
              manterAceito: true
            });
            if (r.mantidoComAEquipe) {
              acaoMotivo = "atendimento aceito pela equipe — ficou com quem aceitou";
            }
          } catch (err: any) {
            acaoOk = false;
            acaoMotivo = `não foi para o Suporte: ${err?.message || err}`;
            logger.warn(
              `KanbanAutomation: "send_to_support" falhou no ticket ${ticket.id} — ${err?.message || err}`
            );
          }
          break;
        }

        case "satisfaction_survey": {
          /*
           * Pesquisa de satisfação antes do pedido de avaliação no Google
           * (2026-11-27): template com Excelente / Boa / Pode melhorar. Quem
           * responde ao toque é o CRM (link do Google, ou Suporte no "Pode
           * melhorar") — ver ResponderPesquisaDeSatisfacaoService.
           */
          // Import tardio, como o do Suporte: o serviço puxa models e o envio de
          // template, e as suítes desta fila mockam serviço a serviço.
          const EnviarPesquisaPorColunaService = (
            await import("../SatisfactionSurveyServices/EnviarPesquisaPorColunaService")
          ).default;
          const r = await EnviarPesquisaPorColunaService({
            ticket,
            companyId,
            acao: a,
            automationId: origem.automationId ?? null,
            // "Ao SAIR": o card já não está na coluna — a agendada não confere.
            tagId: origem.event === "on_leave" ? null : origem.tagId ?? null
          });
          if (r.agendadaPara) {
            // "N dias depois": agendar É o sucesso desta ação.
            const { rotuloDoMomento } = await import("../../helpers/pesquisaPorColuna");
            acaoMotivo = `agendada para ${rotuloDoMomento(r.agendadaPara)}`;
          } else if (!r.enviada) {
            acaoOk = false;
            acaoMotivo = r.motivo;
          }
          break;
        }

        case "agent_followup": {
          /*
           * Liga a cadência de follow-up do agente de IA naquele contato
           * (pedido de 2026-10-30). Quem cutuca, quando e com que texto é a
           * aba Follow-up do painel do agente — o CRM só dá a ordem, pelo
           * mesmo canal de evento do pausar/retomar.
           *
           * Vale também para atendimento ACEITO, ao contrário do "Retomar": é
           * o caso de uso (o vendedor larga o lead que sumiu numa coluna e o
           * agente assume as cutucadas). Se o cliente responder, quem decide
           * se volta ao vendedor é a config do follow-up no agente.
           */
          const r = await ControlarAgenteDeIaService({
            ticketId: ticket.id,
            companyId,
            acao: "followup",
            automacao: origem.automacao ?? null,
            coluna: origem.coluna ?? null
          });

          if (!r.despachado) {
            acaoOk = false;
            acaoMotivo = r.motivo;
            logger.warn(
              `KanbanAutomation: "agent_followup" nao alcancou agente nenhum no ticket ${ticket.id} — ${r.motivo}`
            );
          }
          break;
        }

        case "create_service_order": {
          /*
           * Abre uma O.S. amarrada ao atendimento — o pedido de 2026-09-11:
           * "quando o cliente for para a coluna Agendado, criar a O.S.".
           *
           * O serviço nunca lança e devolve o motivo: O.S. em andamento já
           * existe (arrastou e voltou), atendimento sem contato, ou a falha
           * de verdade. "Não criei porque já tinha a nº 12" não é falha da
           * automação, mas é o que a gaveta de execuções precisa mostrar —
           * senão a pessoa procura a segunda O.S. que nunca existiu.
           */
          const r = await CriarOsPelaAutomacaoService({
            ticketId: ticket.id,
            contactId: ticket.contactId,
            companyId,
            status: a.status ?? null,
            reportedIssue: a.reportedIssue ?? a.body ?? null,
            automacao: origem.automacao ?? null
          });

          if (!r.criada) {
            acaoOk = false;
            acaoMotivo = r.motivo;
          }
          break;
        }

        case "close_ticket": {
          /*
           * Finaliza o atendimento quando o card entra na coluna — o pedido
           * de 2026-09-15: a coluna "Fechado" encerrando o ticket sozinha,
           * com o MOTIVO escolhido na automação.
           *
           * Passa pelo `UpdateTicketService`, nunca por `ticket.update`. É
           * ele que grava o motivo (vínculo + nome copiado + observação),
           * manda a mensagem de encerramento e a avaliação configuradas na
           * conexão, tira o card da coluna Suporte, carimba a linha do tempo
           * e despacha `ticket.closed` — o evento que RETOMA o agente de IA.
           * Um update cru fecharia o status e deixaria o robô pausado
           * naquele contato para sempre, o mesmo defeito que o fechamento
           * por inatividade já teve.
           *
           * `actionUserId` vai nulo: ninguém apertou botão nenhum. Isso
           * também é o que faz o resolvedor de motivo NÃO exigir um — a
           * exigência é para quem clicou; quem escolhe aqui é a automação,
           * e a tela pede o motivo quando a empresa o exige.
           */
          if (ticket.status === "closed") {
            // Contar como "rodou" faria a gaveta dizer que finalizou um
            // atendimento que já estava assim. Mesma régua da O.S. em
            // andamento: ação que não fez nada diz por quê.
            acaoOk = false;
            acaoMotivo = "o atendimento já estava finalizado";
            break;
          }

          let resultado: any;
          try {
            resultado = await UpdateTicketService({
              ticketData: {
                status: "closed",
                closeReasonId: a.closeReasonId ? Number(a.closeReasonId) : null,
                closeNote: a.closeNote ?? null
              },
              ticketId: ticket.id,
              companyId,
              actionUserId: null,
              actionOrigin: "system"
            });
          } catch (err: any) {
            // O motivo é resolvido FORA do try do UpdateTicketService, então
            // um id inválido sobe como AppError com a chave crua. Traduzida
            // aqui, porque é a gaveta de execuções que vai mostrar.
            const chave = String(err?.message || "");
            if (chave === "ERR_CLOSE_REASON_NOT_FOUND") {
              throw new Error(
                "o motivo de finalização escolhido não existe mais — edite a automação"
              );
            }
            if (chave === "ERR_CLOSE_REASON_INACTIVE") {
              throw new Error(
                "o motivo de finalização escolhido foi desativado — edite a automação"
              );
            }
            throw err;
          }

          /*
           * O `UpdateTicketService` ENGOLE o próprio erro e devolve
           * `undefined`. Sem conferir, um atendimento que continuou aberto
           * seria contado como finalizado — foi assim que um script relatou
           * "3 movidos, 0 falhas" com os três parados.
           */
          if (!resultado?.ticket) {
            throw new Error(
              "o atendimento não foi finalizado — veja o log do backend"
            );
          }

          // As ações seguintes leem o ticket, e é daqui que sai o motivo
          // gravado para o registro.
          ticket = await ShowTicketService(ticketId, companyId);

          if (ticket.status !== "closed") {
            /*
             * O UpdateTicketService não fechou. Era o caminho da avaliação
             * herdada (`userRating`), que segurava o ticket até a nota e saiu
             * em 20/10/2026. Se acontecer de novo, não é sucesso: a ação foi
             * pedida e o atendimento continua aberto.
             */
            acaoOk = false;
            acaoMotivo = "o atendimento continua aberto depois de finalizar";
          } else if (ticket.closeReason) {
            acaoMotivo = `motivo: ${ticket.closeReason}`;
          }
          break;
        }

        default:
          // Não é sucesso: a ação foi montada e não fez nada. Contar como OK
          // faria a gaveta dizer "rodou" para um passo que nunca existiu.
          acaoOk = false;
          acaoMotivo = "ação ainda não implementada";
          logger.info(
            `KanbanAutomation: ação "${a.type}" ainda não implementada (ticket ${ticket.id})`
          );
      }
    } catch (err: any) {
      acaoOk = false;
      acaoMotivo =
        err?.response?.data?.message || err?.message || String(err);
      Sentry.captureException(err);
      logger.error(
        `KanbanAutomation ação "${a.type}" falhou: ${acaoMotivo}`
      );
    }

    resultados.push({
      type: String(a?.type ?? "?"),
      ok: acaoOk,
      ...(acaoMotivo ? { motivo: String(acaoMotivo).slice(0, 500) } : {})
    });
  }

  /*
   * O registro vem ANTES do emit, e nunca lança (o serviço engole o próprio
   * erro). Depois do emit também funcionaria; antes, uma falha de rede no
   * socket não custa o registro do que acabou de acontecer.
   */
  await RegistrarExecucaoService({
    ticketId,
    companyId,
    automationId: origem.automationId ?? null,
    tagId: origem.tagId ?? null,
    automationName: origem.automacao ?? null,
    columnName: origem.coluna ?? null,
    event: origem.event ?? null,
    acoes: resultados
  });

  // Atualiza Kanban e lista de atendimentos em tempo real após as ações.
  await EmitTicketUpdate(ticketId, companyId);
};

export default ExecuteAutomationActionsService;
