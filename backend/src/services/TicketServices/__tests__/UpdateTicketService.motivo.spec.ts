/*
 * O motivo de finalização, no caminho de verdade: o `UpdateTicketService`.
 *
 * O que se prova aqui é o que os testes do resolver não alcançam — que a
 * recusa SOBE, em vez de ser engolida. O `catch` deste serviço loga e devolve
 * `undefined`; um `AppError` que caísse nele viraria um 500 sem explicação no
 * painel, com o atendimento não finalizado e o atendente sem saber por quê.
 */
const ticketFake = {
  id: 77,
  uuid: "uuid-77",
  status: "open",
  queueId: 3,
  userId: 9,
  contact: { number: "5511999999999", name: "Cliente" },
  user: { id: 9 },
  companyId: 1,
  isGroup: false
};

jest.mock("../ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ update: jest.fn(), save: jest.fn() }))
}));
jest.mock("../DispatchTicketAcceptedWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../RemoverEtiquetaDeSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// Tem suíte própria; aqui só se prova QUANDO a finalização o chama.
jest.mock("../MoverParaFechamentoAoGanharService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ movedToColumn: null })
}));
jest.mock("../../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ enviada: false })
}));
jest.mock("../DispatchAutomationWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WhatsappService/ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 1, complationMessage: "" }))
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/wbotMessageListener", () => ({
  verifyMessage: jest.fn()
}));
jest.mock("../../../helpers/GetTicketWbot", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/CheckContactOpenTickets", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/SetTicketMessagesAsRead", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../libs/socket", () => {
  const cadeia: any = { to: () => cadeia, emit: () => cadeia };
  return { getIO: () => cadeia };
});
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  // Avaliação desligada: com ela ligada o serviço manda a pergunta ao cliente
  // e retorna antes, que é outro caminho.
  default: { findOne: jest.fn(async () => null) }
}));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(async () => ({ id: 1 })) }
}));
jest.mock("../../../models/TicketCloseReason", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), count: jest.fn() }
}));

import UpdateTicketService from "../UpdateTicketService";
import ShowTicketService from "../ShowTicketService";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import TicketCloseReason from "../../../models/TicketCloseReason";
import AppError from "../../../errors/AppError";
import { logger } from "../../../utils/logger";
import MoverParaFechamentoAoGanharService from "../MoverParaFechamentoAoGanharService";

const moverAoGanhar = MoverParaFechamentoAoGanharService as unknown as jest.Mock;

const mostrarTicket = ShowTicketService as unknown as jest.Mock;
const lerSetting = ListSettingsServiceOne as unknown as jest.Mock;
const buscarMotivo = (TicketCloseReason as any).findOne as jest.Mock;
const contarMotivos = (TicketCloseReason as any).count as jest.Mock;

// O `update` ignora `undefined`, como o do Sequelize.
const ticketAberto = () => {
  const t: any = {
    ...ticketFake,
    update: jest.fn(async (dados: any) => {
      Object.entries(dados).forEach(([campo, valor]) => {
        if (valor !== undefined) t[campo] = valor;
      });
      return t;
    }),
    reload: jest.fn(async () => t),
    save: jest.fn()
  };
  return t;
};

// A configuração de transferência é lida no meio do serviço; só a da exigência
// e a da caixa de fechamento interessam aqui. A caixa nasce DESLIGADA.
const settings = (exigencia?: string, caixa = "disabled") =>
  lerSetting.mockImplementation(async ({ key }: any) => {
    if (key === "closeReasonRequired")
      return exigencia === undefined ? undefined : { value: exigencia };
    if (key === "caixaMoverFechamentoAoFinalizar") return { value: caixa };
    return { value: "disabled" };
  });

const erroDe = (promessa: Promise<any>) => promessa.catch(e => e);

describe("UpdateTicketService — motivo de finalização", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(logger, "error").mockImplementation(() => logger as any);
    contarMotivos.mockResolvedValue(3);
    settings(undefined);
  });

  it("grava o vínculo, o nome COPIADO e a observação no atendimento", async () => {
    const ticket = ticketAberto();
    mostrarTicket.mockResolvedValue(ticket);
    buscarMotivo.mockResolvedValue({
      id: 7,
      companyId: 1,
      name: "Orçamento recusado",
      active: true
    });

    await UpdateTicketService({
      ticketData: {
        status: "closed",
        closeReasonId: 7,
        closeNote: "cliente achou caro"
      },
      ticketId: 77,
      companyId: 1,
      actionUserId: "40"
    });

    expect(ticket.update).toHaveBeenCalledWith(
      expect.objectContaining({
        closeReasonId: 7,
        closeReason: "Orçamento recusado",
        closeNote: "cliente achou caro"
      })
    );
    expect(ticket.status).toBe("closed");
    // Finalizou com motivo: o serviço que leva o ganho para a coluna de
    // fechamento é chamado com o motivo DESTA finalização e quem finalizou.
    expect(moverAoGanhar).toHaveBeenCalledWith({
      ticket: { id: 77, pipelineId: null, closeReasonId: 7 },
      companyId: 1,
      actionUserId: 40,
      forcar: false
    });
  });

  it("caixa LIGADA e MARCADA move com qualquer motivo (aqui, uma perda)", async () => {
    settings(undefined, "enabled");
    mostrarTicket.mockResolvedValue(ticketAberto());
    buscarMotivo.mockResolvedValue({ id: 8, companyId: 1, name: "Desistiu", active: true });

    await UpdateTicketService({
      ticketData: { status: "closed", closeReasonId: 8 },
      ticketId: 77,
      companyId: 1,
      actionUserId: "40",
      moverParaFechamento: true
    });

    expect(moverAoGanhar).toHaveBeenCalledWith(
      expect.objectContaining({ forcar: true, actionUserId: 40 })
    );
  });

  it("caixa LIGADA e DESMARCADA não move nem com motivo", async () => {
    settings(undefined, "enabled");
    mostrarTicket.mockResolvedValue(ticketAberto());
    buscarMotivo.mockResolvedValue({ id: 7, companyId: 1, name: "Venda", active: true });

    await UpdateTicketService({
      ticketData: { status: "closed", closeReasonId: 7 },
      ticketId: 77,
      companyId: 1,
      actionUserId: "40",
      moverParaFechamento: false
    });

    expect(moverAoGanhar).not.toHaveBeenCalled();
  });

  it("caixa DESLIGADA ignora a marcação e volta ao pré-caixa: o GANHO move, com forcar false", async () => {
    // A caixa nasce off (o beforeEach já põe disabled). Mesmo o cliente mandando
    // moverParaFechamento:true, o servidor ignora e cai na regra de 06/11.
    mostrarTicket.mockResolvedValue(ticketAberto());
    buscarMotivo.mockResolvedValue({ id: 7, companyId: 1, name: "Venda", active: true });

    await UpdateTicketService({
      ticketData: { status: "closed", closeReasonId: 7 },
      ticketId: 77,
      companyId: 1,
      actionUserId: "40",
      moverParaFechamento: true
    });

    expect(moverAoGanhar).toHaveBeenCalledWith(
      expect.objectContaining({ forcar: false, actionUserId: 40 })
    );
  });

  it("caixa DESLIGADA ignora o desmarcar: o GANHO continua movendo (a IBTECH depende disso)", async () => {
    mostrarTicket.mockResolvedValue(ticketAberto());
    buscarMotivo.mockResolvedValue({ id: 7, companyId: 1, name: "Venda", active: true });

    await UpdateTicketService({
      ticketData: { status: "closed", closeReasonId: 7 },
      ticketId: 77,
      companyId: 1,
      actionUserId: "40",
      moverParaFechamento: false
    });

    expect(moverAoGanhar).toHaveBeenCalledWith(
      expect.objectContaining({ forcar: false })
    );
  });

  it("finalizar SEM motivo não tenta mover o card para o fechamento", async () => {
    // O card pode carregar o "Ganho" de um atendimento anterior; o fechamento
    // automático de hoje não pode promovê-lo a venda de novo.
    const ticket = { ...ticketAberto(), closeReasonId: 7 };
    mostrarTicket.mockResolvedValue(ticket);

    await UpdateTicketService({
      ticketData: { status: "closed" },
      ticketId: 77,
      companyId: 1
    });

    expect(moverAoGanhar).not.toHaveBeenCalled();
  });

  it("a recusa SOBE — não é engolida pelo catch, e o ticket não fecha", async () => {
    // Este é o ponto do arquivo. Dentro do `try`, o `AppError` viraria um log e
    // um `undefined` de retorno: 500 no painel e atendimento aberto, sem
    // ninguém saber que faltou o motivo.
    const ticket = ticketAberto();
    mostrarTicket.mockResolvedValue(ticket);

    const erro = await erroDe(
      UpdateTicketService({
        ticketData: { status: "closed" },
        ticketId: 77,
        companyId: 1,
        actionUserId: "40"
      })
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_CLOSE_REASON_REQUIRED");
    expect(ticket.update).not.toHaveBeenCalled();
    expect(ticket.status).toBe("open");
  });

  it("o fechamento automático não precisa de motivo", async () => {
    // O job de inatividade chama sem `actionUserId`. Exigir dele derrubaria a
    // limpeza da fila ticket a ticket, com o erro no log e a fila crescendo.
    const ticket = ticketAberto();
    mostrarTicket.mockResolvedValue(ticket);

    await UpdateTicketService({
      ticketData: { status: "closed" },
      ticketId: 77,
      companyId: 1
    });

    expect(ticket.status).toBe("closed");
    expect(buscarMotivo).not.toHaveBeenCalled();
  });

  it("não pergunta nada quando o status alvo não é finalizar", async () => {
    // Devolver para a fila, aceitar, transferir: o motivo não entra na conta, e
    // uma consulta a mais em cada uma dessas ações seria peso sem uso.
    const ticket = ticketAberto();
    mostrarTicket.mockResolvedValue(ticket);

    await UpdateTicketService({
      ticketData: { status: "pending", userId: null },
      ticketId: 77,
      companyId: 1,
      actionUserId: "40"
    });

    expect(contarMotivos).not.toHaveBeenCalled();
    expect(buscarMotivo).not.toHaveBeenCalled();
  });
});
