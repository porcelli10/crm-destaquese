/*
 * O que este arquivo trava: `/api/os` despacha pela FONTE da empresa, o
 * padrão deixa a RaphaTech no InforOS sem ninguém configurar nada, e a
 * escolha só aceita valores da lista.
 */
jest.mock("../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findOrCreate: jest.fn(), destroy: jest.fn() }
}));
jest.mock("../../models/MaposIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../models/GestaoClickIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../services/GestaoClickServices/ConsultarOsGestaoClickService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../services/ServiceOrderServices/ConsultarOsDoCrmService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/MaposServices/BuscarOsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/ServiceOrderServices/AbrirOsNativaService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/ServiceOrderServices/criarOsPeloAgente", () => ({
  __esModule: true,
  criarOsPeloAgenteLigado: jest.fn()
}));

import { consultarViaApi, gravarFonte } from "../OsApiController";
import { fonteDaConsultaDeOs } from "../../services/ServiceOrderServices/fonteDaConsultaDeOs";
import Setting from "../../models/Setting";
import MaposIntegration from "../../models/MaposIntegration";
import Whatsapp from "../../models/Whatsapp";
import ConsultarOsDoCrmService from "../../services/ServiceOrderServices/ConsultarOsDoCrmService";
import BuscarOsService from "../../services/MaposServices/BuscarOsService";

const mock = (fn: any) => fn as jest.Mock;

const res = () => {
  const r: any = {};
  r.status = jest.fn(() => r);
  r.json = jest.fn(() => r);
  return r;
};

const req = (extra: any = {}): any => ({
  user: { id: 1, companyId: 10, profile: "admin" },
  params: { whatsappId: 5 },
  query: { telefone: "5531999990000", numero: "386" },
  body: {},
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({ id: 5, companyId: 10 });
  mock(Setting.findOne).mockResolvedValue(null);
  mock(MaposIntegration.findOne).mockResolvedValue(null);
  mock(ConsultarOsDoCrmService).mockResolvedValue({ ok: true, os: { numero: 386 } });
  mock(BuscarOsService).mockResolvedValue({ ok: true, os: { numero: 386 } });
});

describe("fonteDaConsultaDeOs — o padrão", () => {
  it("sem escolha e sem InforOS ativo: CRM", async () => {
    expect(await fonteDaConsultaDeOs(10)).toEqual({
      fonte: "crm",
      escolhida: null,
      padrao: "crm"
    });
  });

  // A RaphaTech: a única com InforOS. Nada configurado, e ela continua lá.
  it("sem escolha e com InforOS ATIVO: InforOS", async () => {
    mock(MaposIntegration.findOne).mockResolvedValue({ id: 1 });

    expect(await fonteDaConsultaDeOs(10)).toEqual({
      fonte: "inforos",
      escolhida: null,
      padrao: "inforos"
    });
    expect(mock(MaposIntegration.findOne).mock.calls[0][0].where).toEqual({
      companyId: 10,
      active: true
    });
  });

  it("a escolha gravada vence o padrão", async () => {
    mock(MaposIntegration.findOne).mockResolvedValue({ id: 1 });
    mock(Setting.findOne).mockResolvedValue({ value: "crm" });

    expect(await fonteDaConsultaDeOs(10)).toEqual({
      fonte: "crm",
      escolhida: "crm",
      padrao: "inforos"
    });
  });

  it("valor inválido gravado é ignorado, não cai em nada inventado", async () => {
    mock(Setting.findOne).mockResolvedValue({ value: "mapos" });

    expect((await fonteDaConsultaDeOs(10)).fonte).toBe("crm");
  });
});

describe("GET /api/os despacha pela fonte", () => {
  it("CRM: chama o serviço do CRM, e o InforOS não é tocado", async () => {
    const r = res();
    await consultarViaApi(req(), r);

    expect(ConsultarOsDoCrmService).toHaveBeenCalledWith({
      companyId: 10,
      numero: "386",
      telefone: "5531999990000"
    });
    expect(BuscarOsService).not.toHaveBeenCalled();
    expect(r.json).toHaveBeenCalledWith({ ok: true, fonte: "crm", os: { numero: 386 } });
  });

  it("InforOS: chama o serviço do InforOS, e o CRM não é tocado", async () => {
    mock(MaposIntegration.findOne).mockResolvedValue({ id: 1 });
    const r = res();
    await consultarViaApi(req(), r);

    expect(BuscarOsService).toHaveBeenCalledWith({
      companyId: 10,
      numero: "386",
      telefone: "5531999990000"
    });
    expect(ConsultarOsDoCrmService).not.toHaveBeenCalled();
    expect(r.json).toHaveBeenCalledWith({ ok: true, fonte: "inforos", os: { numero: 386 } });
  });

  it("a frase do InforOS sai com a mesma mensagem da rota antiga", async () => {
    mock(MaposIntegration.findOne).mockResolvedValue({ id: 1 });
    mock(BuscarOsService).mockResolvedValue({ ok: false, motivo: "erro_no_inforos" });
    const r = res();
    await consultarViaApi(req(), r);

    expect(r.json).toHaveBeenCalledWith({
      ok: false,
      fonte: "inforos",
      motivo: "erro_no_inforos",
      mensagem:
        "Não consegui consultar o sistema da loja agora. Tente de novo em alguns minutos."
    });
  });

  it("sem telefone é 400, antes de consultar qualquer fonte", async () => {
    const r = res();
    await consultarViaApi(req({ query: { numero: "386" } }), r);

    expect(r.status).toHaveBeenCalledWith(400);
    expect(ConsultarOsDoCrmService).not.toHaveBeenCalled();
    expect(BuscarOsService).not.toHaveBeenCalled();
  });
});

describe("PUT /os-consulta/fonte", () => {
  it("grava só valor da lista", async () => {
    mock(Setting.findOrCreate).mockResolvedValue([
      { value: "inforos", update: jest.fn() }
    ]);
    await gravarFonte(req({ body: { fonte: "inforos" } }), res());

    expect(mock(Setting.findOrCreate).mock.calls[0][0].where).toEqual({
      companyId: 10,
      key: "consultaDeOsPeloAgente"
    });
  });

  it("valor fora da lista é recusado, não gravado", async () => {
    const erro: any = await gravarFonte(req({ body: { fonte: "mapos" } }), res()).catch(
      e => e
    );

    expect(erro.statusCode).toBe(400);
    expect(Setting.findOrCreate).not.toHaveBeenCalled();
  });

  it("nulo volta ao padrão (apaga a escolha)", async () => {
    await gravarFonte(req({ body: { fonte: null } }), res());

    expect(Setting.destroy).toHaveBeenCalledWith({
      where: { companyId: 10, key: "consultaDeOsPeloAgente" }
    });
  });

  it("só admin", async () => {
    const erro: any = await gravarFonte(
      req({ user: { id: 2, companyId: 10, profile: "user" }, body: { fonte: "crm" } }),
      res()
    ).catch(e => e);

    expect(erro.statusCode).toBe(403);
  });
});
