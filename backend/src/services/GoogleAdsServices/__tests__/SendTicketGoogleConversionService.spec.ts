jest.mock("../../../helpers/colunaDoCard", () => ({ __esModule: true, cardNaColunaDeFechamento: jest.fn(), cardNaColunaDeAgendamento: jest.fn() }));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/GoogleAdsCredential", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../helpers/KanbanClosedColumn", () => ({
  __esModule: true,
  getClosedTagId: jest.fn()
}));
jest.mock("../googleAdsApi", () => ({
  __esModule: true,
  googleAdsConfigurado: jest.fn(() => true),
  obterAccessToken: jest.fn(async () => "tok"),
  enviarConversao: jest.fn(async () => ({ ok: true })),
  explicarFalhaHttp: jest.fn(() => "falha http")
}));
jest.mock("../acessoGoogleAds", () => ({
  __esModule: true,
  acessoDaEmpresa: jest.fn()
}));

import SendTicketGoogleConversionService from "../SendTicketGoogleConversionService";

import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import TicketOrigin from "../../../models/TicketOrigin";
import GoogleAdsCredential from "../../../models/GoogleAdsCredential";
import { getClosedTagId } from "../../../helpers/KanbanClosedColumn";
import {
  googleAdsConfigurado,
  enviarConversao
} from "../googleAdsApi";
import { acessoDaEmpresa } from "../acessoGoogleAds";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;
const TICKET = 5000;

const credencial = () => ({
  refreshToken: "rt",
  customerId: "1234567890",
  loginCustomerId: null,
  conversionActionId: "999",
  currencyCode: "BRL",
  update: jest.fn()
});

const origem = (extra: any = {}) => ({
  id: 1,
  clickId: "Cj0KCQ_GCLID",
  conversionSentAt: null,
  createdAt: new Date(),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(googleAdsConfigurado).mockReturnValue(true);
  mock(Ticket.findOne).mockResolvedValue({ id: TICKET, value: 500 });
  mock(getClosedTagId).mockResolvedValue(7);
  mock(TicketTag.findOne).mockResolvedValue({ id: 1 });
  mock(TicketOrigin.findOne).mockResolvedValue(origem());
  // Uma linha reservada = ganhamos a corrida.
  mock(TicketOrigin.update).mockResolvedValue([1]);
  mock(GoogleAdsCredential.findOne).mockResolvedValue(credencial());
  mock(enviarConversao).mockResolvedValue({ ok: true, requestId: "req-1" });
  mock(acessoDaEmpresa).mockResolvedValue({
    refreshToken: "rt",
    loginCustomerId: null,
    daAgencia: false
  });
});

describe("quando NÃO envia", () => {
  const casos: Array<[string, () => void]> = [
    [
      "servidor sem o client OAuth do Google Ads",
      () => mock(googleAdsConfigurado).mockReturnValue(false)
    ],
    [
      "coluna de fechamento não configurada",
      () => mock(getClosedTagId).mockResolvedValue(null)
    ],
    [
      "card fora da coluna de fechamento",
      () => mock(TicketTag.findOne).mockResolvedValue(null)
    ],
    [
      "sem valor lançado",
      () => mock(Ticket.findOne).mockResolvedValue({ id: TICKET, value: 0 })
    ],
    [
      "atendimento sem gclid (veio por frase)",
      () => mock(TicketOrigin.findOne).mockResolvedValue(origem({ clickId: null }))
    ],
    [
      "empresa sem conta de anúncios escolhida",
      () => mock(GoogleAdsCredential.findOne).mockResolvedValue(null)
    ],
    [
      "nenhum login: nem a empresa nem a agência conectaram",
      () => mock(acessoDaEmpresa).mockResolvedValue(null)
    ],
    [
      "conectado mas sem ação de conversão escolhida",
      () =>
        mock(GoogleAdsCredential.findOne).mockResolvedValue({
          ...credencial(),
          conversionActionId: null
        })
    ]
  ];

  it.each(casos)("%s", async (_nome, preparar) => {
    preparar();

    const r = await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r.enviado).toBe(false);
    expect(enviarConversao).not.toHaveBeenCalled();
  });

  it("clique com mais de 90 dias — o Google recusaria com erro ambíguo", async () => {
    // Conferimos ANTES para o motivo na tela ser o verdadeiro: passado o
    // prazo, o Google responde CLICK_NOT_FOUND, indistinguível de gclid
    // inválido.
    const antigo = new Date();
    antigo.setDate(antigo.getDate() - 120);
    mock(TicketOrigin.findOne).mockResolvedValue(origem({ createdAt: antigo }));

    const r = await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r.enviado).toBe(false);
    expect((r as any).motivo).toContain("90");
    expect(enviarConversao).not.toHaveBeenCalled();
  });

  it("conversão já enviada não reenvia", async () => {
    mock(TicketOrigin.findOne).mockResolvedValue(
      origem({ conversionSentAt: new Date() })
    );

    await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(enviarConversao).not.toHaveBeenCalled();
  });

  it("perdeu a corrida da reserva e desiste", async () => {
    // Dois caminhos disparam ao mesmo tempo (lançar o valor já move o card).
    // Quem não conseguir marcar não envia — sem isso, a mesma venda seria
    // contada duas vezes, e evento de conversão não se apaga.
    mock(TicketOrigin.update).mockResolvedValue([0]);

    await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(enviarConversao).not.toHaveBeenCalled();
  });
});

describe("quando envia", () => {
  it("reserva ANTES de enviar", async () => {
    await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    const [valores, opcoes] = mock(TicketOrigin.update).mock.calls[0];
    expect(valores.conversionSentAt).toBeInstanceOf(Date);
    // A condição é o que fecha a corrida.
    expect(opcoes.where).toEqual(
      expect.objectContaining({ conversionSentAt: null })
    );
  });

  it("manda gclid, valor, moeda e um orderId por ticket", async () => {
    const r = await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r).toEqual({ enviado: true, valor: 500 });

    const [args] = mock(enviarConversao).mock.calls[0];
    expect(args.gclid).toBe("Cj0KCQ_GCLID");
    expect(args.valor).toBe(500);
    expect(args.moeda).toBe("BRL");
    // O Google deduplica por (ação, orderId) — é uma segunda rede, além da
    // nossa reserva.
    expect(args.orderId).toBe(`ticket-${TICKET}`);
  });
});

describe("quando a recusa chega", () => {
  it("DEVOLVE a reserva, senão a venda nunca chegaria ao Google", async () => {
    mock(enviarConversao).mockResolvedValue({
      ok: false,
      erro: "o Google não reconheceu este clique"
    });

    const r = await SendTicketGoogleConversionService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r.enviado).toBe(false);

    const ultima = mock(TicketOrigin.update).mock.calls.slice(-1)[0];
    expect(ultima[0].conversionSentAt).toBeNull();
    expect(ultima[0].conversionError).toBeTruthy();
  });

  it("nunca lança — falar com o Google não derruba o CRM", async () => {
    mock(enviarConversao).mockRejectedValue(new Error("rede fora"));

    await expect(
      SendTicketGoogleConversionService({ ticketId: TICKET, companyId: EMPRESA })
    ).resolves.toEqual(expect.objectContaining({ enviado: false }));
  });
});

describe("login da agência e o número do envio (Data Manager, 09/11/2026)", () => {
  it("com o login da agência, a conta do cliente é acessada pelo MCC", async () => {
    mock(acessoDaEmpresa).mockResolvedValue({
      refreshToken: "rt-agencia",
      loginCustomerId: "7665947037",
      daAgencia: true
    });

    await SendTicketGoogleConversionService({ ticketId: TICKET, companyId: EMPRESA });

    const [args] = mock(enviarConversao).mock.calls[0];
    expect(args.loginCustomerId).toBe("7665947037");
    expect(args.customerId).toBe("1234567890");
  });

  it("guarda o requestId: o resultado do Google só sai depois", async () => {
    const cred = credencial();
    mock(GoogleAdsCredential.findOne).mockResolvedValue(cred);

    await SendTicketGoogleConversionService({ ticketId: TICKET, companyId: EMPRESA });

    expect(cred.update).toHaveBeenCalledWith(
      expect.objectContaining({ lastRequestId: "req-1", lastRequestStatus: "PROCESSING", lastError: null })
    );
  });
});
