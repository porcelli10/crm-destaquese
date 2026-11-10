jest.mock("../pixelDaConexao", () => ({ __esModule: true, pixelDaConexao: () => require("../../../models/MetaConversionConfig").default.findOne() }));
// Models e HTTP mockados: nada aqui fala com banco nem com a Meta de verdade.
jest.mock("../RegistrarConversaoMetaService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/colunaDoCard", () => ({ __esModule: true, cardNaColunaDeFechamento: jest.fn(), cardNaColunaDeAgendamento: jest.fn() }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketReferral", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/MetaCredential", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/MetaAdAccount", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/MetaConversionConfig", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../metaConversionsApi", () => ({
  __esModule: true,
  modoDeEnvio: (v: any) => (String(v || "").toLowerCase() === "crm" ? "crm" : "whatsapp"), nomeDoEventoNoModo: (n: string, m: string) => (m === "crm" && n === "LeadSubmitted" ? "CompleteRegistration" : n), obterOuCriarDataset: jest.fn(),
  enviarEvento: jest.fn(),
  explicarErro: (e: any) => String(e)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import SendTicketConversionService from "../SendTicketConversionService";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import TicketReferral from "../../../models/TicketReferral";
import Whatsapp from "../../../models/Whatsapp";
import Setting from "../../../models/Setting";
import Pipeline from "../../../models/Pipeline";
import MetaAdAccount from "../../../models/MetaAdAccount";
import MetaCredential from "../../../models/MetaCredential";
import MetaConversionConfig from "../../../models/MetaConversionConfig";
import { obterOuCriarDataset, enviarEvento } from "../metaConversionsApi";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 3;
const TICKET = 500;
const CLID = "ARAqTdQ_CLID_EXEMPLO";
const WABA = "1426100655886090";

const referralFake = (extra: any = {}) => ({
  id: 77,
  ticketId: TICKET,
  ctwaClid: CLID,
  sourceId: "120210000",
  conversionSentAt: null,
  update: jest.fn(),
  ...extra
});

describe("SendTicketConversionService — devolver a venda à Meta", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(Ticket.findOne).mockResolvedValue({
      id: TICKET,
      companyId: COMPANY,
      value: 899.9,
      whatsappId: 10
    });
    // O funil do card, com a coluna de fechamento dele.
    mock(Pipeline.findOne).mockResolvedValue({ id: 5, closedTagId: 7 });
    mock(TicketTag.findOne).mockResolvedValue({ ticketId: TICKET, tagId: 7 });
    mock(TicketReferral.findOne).mockResolvedValue(referralFake());
    mock(TicketReferral.update).mockResolvedValue([1]);
    mock(Whatsapp.findByPk).mockResolvedValue({
      id: 10,
      officialWabaId: WABA,
      metaDatasetId: null,
      update: jest.fn()
    });
    mock(MetaAdAccount.findOne).mockResolvedValue({
      id: 1,
      currency: "BRL",
      credential: { accessToken: "TOKEN_ADS" }
    });
    mock(MetaConversionConfig.findOne).mockResolvedValue(null);
    mock(obterOuCriarDataset).mockResolvedValue("DATASET_1");
    mock(enviarEvento).mockResolvedValue({ events_received: 1 });
  });

  describe("destino próprio (dataset + token do Gerenciador de Eventos)", () => {
    const configFake = (extra: any = {}) => ({
      id: 1,
      datasetId: "1795077248031420",
      accessToken: "TOKEN_PIXEL",
      active: true,
      update: jest.fn(),
      ...extra
    });

    it("prefere o dataset próprio e nem toca no token de Anúncios", async () => {
      mock(MetaConversionConfig.findOne).mockResolvedValue(configFake());

      const res = await SendTicketConversionService({
        ticketId: TICKET,
        companyId: COMPANY
      });

      expect(res).toEqual({ enviado: true, valor: 899.9 });
      expect(enviarEvento).toHaveBeenCalledWith(
        "1795077248031420",
        "TOKEN_PIXEL",
        expect.objectContaining({ ctwaClid: CLID, wabaId: WABA })
      );
      // não cria dataset na WABA quando já sabe para onde mandar
      expect(obterOuCriarDataset).not.toHaveBeenCalled();
    });

    it("funciona mesmo sem integração de Anúncios conectada", async () => {
      mock(MetaConversionConfig.findOne).mockResolvedValue(configFake());
      mock(MetaAdAccount.findOne).mockResolvedValue(null);
      mock(MetaCredential.findOne).mockResolvedValue(null);

      const res = await SendTicketConversionService({
        ticketId: TICKET,
        companyId: COMPANY
      });

      expect(res).toEqual({ enviado: true, valor: 899.9 });
      expect(enviarEvento).toHaveBeenCalled();
    });

    it("guarda o sinal de vida no sucesso e o erro na falha", async () => {
      const config = configFake();
      mock(MetaConversionConfig.findOne).mockResolvedValue(config);

      await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });
      expect(config.update).toHaveBeenCalledWith(
        expect.objectContaining({ lastEventAt: expect.any(Date), lastError: null })
      );

      jest.clearAllMocks();
      const config2 = configFake();
      mock(MetaConversionConfig.findOne).mockResolvedValue(config2);
      mock(TicketReferral.findOne).mockResolvedValue(referralFake());
      mock(TicketReferral.update).mockResolvedValue([1]);
      mock(Ticket.findOne).mockResolvedValue({
        id: TICKET,
        companyId: COMPANY,
        value: 899.9,
        whatsappId: 10
      });
      mock(Pipeline.findOne).mockResolvedValue({ id: 5, closedTagId: 7 });
      mock(TicketTag.findOne).mockResolvedValue({ ticketId: TICKET, tagId: 7 });
      mock(Whatsapp.findByPk).mockResolvedValue({
        id: 10,
        officialWabaId: WABA,
        metaDatasetId: null,
        update: jest.fn()
      });
      mock(enviarEvento).mockRejectedValue(new Error("recusado"));

      await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });
      expect(config2.update).toHaveBeenCalledWith(
        expect.objectContaining({ lastError: expect.any(String) })
      );
    });

    it("desligado no switch, volta ao caminho da WABA", async () => {
      // `active: false` não entra no findOne (where active: true) — o serviço
      // não deve inventar um destino desligado.
      mock(MetaConversionConfig.findOne).mockResolvedValue(null);

      await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

      expect(obterOuCriarDataset).toHaveBeenCalled();
      expect(enviarEvento).toHaveBeenCalledWith(
        "DATASET_1",
        "TOKEN_ADS",
        expect.anything()
      );
    });
  });

  it("envia Purchase com valor, ctwa_clid e WABA quando tudo está no lugar", async () => {
    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({ enviado: true, valor: 899.9 });
    expect(enviarEvento).toHaveBeenCalledWith(
      "DATASET_1",
      "TOKEN_ADS",
      expect.objectContaining({
        eventName: "Purchase",
        ctwaClid: CLID,
        wabaId: WABA,
        value: 899.9,
        currency: "BRL"
      })
    );
  });

  it("reserva o envio ANTES de chamar a Meta (não duplica)", async () => {
    await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

    // a trava é um UPDATE condicionado a conversionSentAt nulo
    expect(TicketReferral.update).toHaveBeenCalledWith(
      expect.objectContaining({ conversionSentAt: expect.any(Date) }),
      expect.objectContaining({
        where: expect.objectContaining({ conversionSentAt: null })
      })
    );
  });

  it("não envia de novo se outro caminho já reservou", async () => {
    mock(TicketReferral.update).mockResolvedValue([0]);

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({ enviado: false, motivo: "conversão já enviada" });
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("não envia conversão já enviada antes", async () => {
    mock(TicketReferral.findOne).mockResolvedValue(
      referralFake({ conversionSentAt: new Date() })
    );

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({ enviado: false, motivo: "conversão já enviada" });
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("card sem valor não vira Purchase de R$ 0", async () => {
    mock(Ticket.findOne).mockResolvedValue({
      id: TICKET,
      companyId: COMPANY,
      value: 0,
      whatsappId: 10
    });

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({ enviado: false, motivo: "sem valor lançado" });
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("sem valor no card, usa o VALOR MÉDIO configurado", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: TICKET, companyId: COMPANY, value: 0, whatsappId: 10 });
    mock(MetaConversionConfig.findOne).mockResolvedValue({ datasetId: "DS", accessToken: "TK", active: true, defaultValue: "350.00", update: jest.fn() });

    const res = await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

    expect(res).toEqual({ enviado: true, valor: 350 });
    expect(enviarEvento).toHaveBeenCalledWith("DS", "TK", expect.objectContaining({ value: 350 }));
  });

  it("coluna não marcada no funil, mas de fechamento pela régua do relatório: envia", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { cardNaColunaDeFechamento } = require("../../../helpers/colunaDoCard");
    mock(Pipeline.findOne).mockResolvedValue({ id: 5, closedTagId: null });
    mock(cardNaColunaDeFechamento).mockResolvedValue(true);

    const res = await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

    expect(res).toEqual({ enviado: true, valor: 899.9 });
  });

  it("card fora da coluna de fechamento não envia", async () => {
    mock(TicketTag.findOne).mockResolvedValue(null);

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({
      enviado: false,
      motivo: "card não está na coluna de fechamento"
    });
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("atendimento que não veio de anúncio não envia", async () => {
    mock(TicketReferral.findOne).mockResolvedValue(
      referralFake({ ctwaClid: null })
    );

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res.enviado).toBe(false);
    expect(res).toHaveProperty("motivo");
    expect((res as any).motivo).toMatch(/não veio de anúncio/);
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("sem integração de Anúncios conectada, não envia", async () => {
    mock(MetaAdAccount.findOne).mockResolvedValue(null);
    mock(MetaCredential.findOne).mockResolvedValue(null);

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res.enviado).toBe(false);
    expect((res as any).motivo).toMatch(/sem destino/);
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("registra no log quando o card fecha e a conversão não sai", async () => {
    // O silêncio foi o que fez o primeiro teste em produção parecer defeito:
    // card fechado, nada enviado, nenhuma explicação em lugar nenhum.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { logger } = require("../../../utils/logger");
    mock(TicketReferral.findOne).mockResolvedValue(referralFake({ ctwaClid: null }));

    await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining("a conversão não saiu")
    );
  });

  it("card fora da coluna de fechamento NÃO polui o log", async () => {
    // Este caminho roda a cada movimento de card no Kanban.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { logger } = require("../../../utils/logger");
    mock(TicketTag.findOne).mockResolvedValue(null);

    await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

    expect(logger.info).not.toHaveBeenCalled();
  });

  it("conexão sem WABA (canal não oficial) não envia", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 10, officialWabaId: null });

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({
      enviado: false,
      motivo: "conexão sem WABA (canal não oficial)"
    });
  });

  it("falha ao falar com a Meta libera a trava para tentar de novo", async () => {
    mock(enviarEvento).mockRejectedValue(new Error("timeout"));

    const res = await SendTicketConversionService({
      ticketId: TICKET,
      companyId: COMPANY
    });

    expect(res).toEqual({ enviado: false, motivo: "falha ao falar com a Meta" });
    // último update devolve conversionSentAt para null
    const ultimo = mock(TicketReferral.update).mock.calls.pop();
    expect(ultimo[0]).toEqual({ conversionSentAt: null });
  });

  it("reaproveita o dataset já guardado na conexão", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue({
      id: 10,
      officialWabaId: WABA,
      metaDatasetId: "DATASET_JA_EXISTE",
      update: jest.fn()
    });

    await SendTicketConversionService({ ticketId: TICKET, companyId: COMPANY });

    expect(obterOuCriarDataset).not.toHaveBeenCalled();
    expect(enviarEvento).toHaveBeenCalledWith(
      "DATASET_JA_EXISTE",
      "TOKEN_ADS",
      expect.anything()
    );
  });
});
