jest.mock("../../../models/SatisfactionSurvey", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  sendOfficialText: jest.fn()
}));
jest.mock("../../TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/AvisarNoPainelService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/ControlarAgenteDeIaService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/Mustache", () => ({
  __esModule: true,
  default: (texto: string) => texto
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import SatisfactionSurvey from "../../../models/SatisfactionSurvey";
import Ticket from "../../../models/Ticket";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import { sendOfficialText } from "../../WABAServices/whatsappOfficialApi";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import EnviarParaSuporteService from "../../TicketServices/EnviarParaSuporteService";
import AvisarNoPainelService from "../../TicketServices/AvisarNoPainelService";
import ControlarAgenteDeIaService from "../../TicketServices/ControlarAgenteDeIaService";
import ResponderPesquisaDeSatisfacaoService from "../ResponderPesquisaDeSatisfacaoService";

const mock = (fn: any) => fn as jest.Mock;
const LINK = "https://g.page/r/abc/review";
const EMPRESA = 7;
const contato = { id: 50, number: "5511999999999" } as any;
const whatsapp = { id: 3 } as any;

const pesquisaDaColuna = (config: any = { googleUrl: LINK }) => {
  const p = {
    id: 11,
    ticketId: 900,
    userId: null,
    escala: "3",
    config: JSON.stringify(config),
    update: jest.fn()
  };
  mock(SatisfactionSurvey.findOne).mockResolvedValue(p);
  return p;
};

// O botão de resposta rápida do TEMPLATE chega como type "button".
const botao = (texto: string) => ({
  id: "wamid.RESP",
  type: "button",
  button: { text: texto, payload: texto }
});

const responder = (msg: any) =>
  ResponderPesquisaDeSatisfacaoService({
    companyId: EMPRESA,
    whatsapp,
    contact: contato,
    msg
  });

beforeEach(() => {
  jest.clearAllMocks();
  mock(SatisfactionSurvey.update).mockResolvedValue([1]);
  mock(sendOfficialText).mockResolvedValue("wamid.RESPOSTA");
  mock(EnviarParaSuporteService).mockResolvedValue({ entrou: true });
  mock(Ticket.findOne).mockResolvedValue({ id: 900, status: "pending", userId: null });
});

describe("pesquisa da coluna (Excelente / Boa / Pode melhorar)", () => {
  it("Excelente: grava 3, manda o link do Google e não vai ao Suporte", async () => {
    pesquisaDaColuna();

    expect(await responder(botao("Excelente"))).toEqual({ consumida: true });
    expect(mock(SatisfactionSurvey.update).mock.calls[0][0].rate).toBe(3);
    expect(mock(sendOfficialText).mock.calls[0][0].body).toContain(LINK);
    // O link registrado, para o relatório contar.
    expect(
      mock(SatisfactionSurvey.update).mock.calls.some(c => c[0].googleLinkSentAt)
    ).toBe(true);
    expect(EnviarParaSuporteService).not.toHaveBeenCalled();
    expect(ControlarAgenteDeIaService).not.toHaveBeenCalled();
  });

  it("Pode melhorar: desculpas + link (link para todos), Suporte e agente pausado", async () => {
    pesquisaDaColuna();

    expect(await responder(botao("Pode melhorar"))).toEqual({ consumida: true });
    expect(mock(SatisfactionSurvey.update).mock.calls[0][0].rate).toBe(1);
    expect(mock(sendOfficialText).mock.calls[0][0].body).toContain(LINK);
    expect(EnviarParaSuporteService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 900, companyId: EMPRESA })
    );
    expect(ControlarAgenteDeIaService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 900, acao: "pausar" })
    );
  });

  it("Pode melhorar com link só para satisfeitos: sem link", async () => {
    pesquisaDaColuna({ googleUrl: LINK, linkParaTodos: false });

    await responder(botao("Pode melhorar"));
    expect(mock(sendOfficialText).mock.calls[0][0].body).not.toContain(LINK);
  });

  it("só Excelente recebe o link: Boa leva o texto próprio, sem link, e vai ao Suporte", async () => {
    pesquisaDaColuna({ googleUrl: LINK, linkPara: "excelente" });

    expect(await responder(botao("Boa"))).toEqual({ consumida: true });
    expect(mock(sendOfficialText).mock.calls[0][0].body).not.toContain(LINK);
    expect(EnviarParaSuporteService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 900, companyId: EMPRESA })
    );
  });

  it("link para as positivas: Boa leva o link e não vai ao Suporte", async () => {
    pesquisaDaColuna({ googleUrl: LINK, linkPara: "positivas" });

    await responder(botao("Boa"));
    expect(mock(sendOfficialText).mock.calls[0][0].body).toContain(LINK);
    expect(EnviarParaSuporteService).not.toHaveBeenCalled();
  });

  it("atendimento FECHADO volta para a fila antes de ir ao Suporte", async () => {
    pesquisaDaColuna();
    mock(Ticket.findOne).mockResolvedValue({ id: 900, status: "closed", userId: null });

    await responder(botao("Pode melhorar"));
    expect(mock(UpdateTicketService).mock.calls[0][0].ticketData).toEqual({
      status: "pending",
      userId: null
    });
    expect(EnviarParaSuporteService).toHaveBeenCalled();
  });

  it("atendimento com a equipe: fica com ela e quem aceitou é avisado", async () => {
    pesquisaDaColuna();
    mock(Ticket.findOne).mockResolvedValue({ id: 900, status: "open", userId: 40 });
    mock(EnviarParaSuporteService).mockResolvedValue({
      entrou: false,
      mantidoComAEquipe: true
    });

    await responder(botao("Pode melhorar"));
    const aviso = mock(AvisarNoPainelService).mock.calls[0][0];
    expect(aviso.userIds).toEqual([40]);
    expect(aviso.central).toBe(true);
  });

  it("mensagem que não é botão encerra a pesquisa e segue o caminho normal", async () => {
    const p = pesquisaDaColuna();

    expect(
      await responder({ id: "w", type: "text", text: { body: "10 e o tablet deu problema" } })
    ).toEqual({ consumida: false });
    expect(p.update).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: expect.any(Date) })
    );
    expect(CreateMessageService).not.toHaveBeenCalled();
    expect(sendOfficialText).not.toHaveBeenCalled();
  });

  it("dois toques não gravam duas respostas", async () => {
    pesquisaDaColuna();
    mock(SatisfactionSurvey.update).mockResolvedValue([0]);

    expect(await responder(botao("Boa"))).toEqual({ consumida: false });
    expect(sendOfficialText).not.toHaveBeenCalled();
  });
});
