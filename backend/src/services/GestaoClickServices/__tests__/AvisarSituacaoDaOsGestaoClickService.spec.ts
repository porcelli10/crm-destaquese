jest.mock("../gestaoClickClient", () => ({ chamarGestaoClick: jest.fn() }));
jest.mock("../../../helpers/FindContactByNumber", () => jest.fn());
jest.mock("../../../libs/cache", () => ({ get: jest.fn(), set: jest.fn() }));
jest.mock("../../../models/GestaoClickIntegration", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../FinancialServices/EnviarCobrancaService", () => ({ resolverConexao: jest.fn() }));
jest.mock("../../MessageServices/UltimaEntradaDoTicketService", () => ({ ultimaEntradaDoTicket: jest.fn() }));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => jest.fn());
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => jest.fn());
jest.mock("../../TicketServices/ShowTicketService", () => jest.fn());
jest.mock("../../WbotServices/SendWhatsAppMessage", () => jest.fn());
jest.mock("../../TagServices/EtiquetarAtendimentoService", () => jest.fn());
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));

import { chamarGestaoClick } from "../gestaoClickClient";
import { get as lerCache, set as gravarCache } from "../../../libs/cache";
import GestaoClickIntegration from "../../../models/GestaoClickIntegration";
import Contact from "../../../models/Contact";
import { resolverConexao } from "../../FinancialServices/EnviarCobrancaService";
import { ultimaEntradaDoTicket } from "../../MessageServices/UltimaEntradaDoTicketService";
import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import EtiquetarAtendimentoService from "../../TagServices/EtiquetarAtendimentoService";
import AvisarSituacaoDaOsGestaoClickService from "../AvisarSituacaoDaOsGestaoClickService";

const chamar = chamarGestaoClick as jest.Mock;
const ler = lerCache as jest.Mock;
const gravar = gravarCache as jest.Mock;
const integ = GestaoClickIntegration as any;
const contato = Contact as any;
const enviar = SendWhatsAppMessage as unknown as jest.Mock;
const template = EnviarTemplatePeloCanal as unknown as jest.Mock;
const ultima = ultimaEntradaDoTicket as jest.Mock;

const PRONTO = "4178585";
const agoraBrt = () => {
  const d = new Date(Date.now() - 3 * 3600e3 - 5 * 60e3); // 5 min atrás, em BRT
  return d.toISOString().slice(0, 19).replace("T", " ");
};
const os = (id: string, modificado = agoraBrt()) => ({
  id,
  codigo: `19${id}`,
  cliente_id: "63370980",
  nome_cliente: "KAUÃ SODRÉ",
  situacao_id: PRONTO,
  nome_situacao: "Aparelho Pronto",
  modificado_em: modificado,
  hash: "abc",
  equipamentos: [{ equipamento: { marca: "Samsung", modelo: "A03" } }]
});

const integracao = (avisos: any[]) => ({ companyId: 87, osRegras: { avisos } });
const AVISO = { situacaoId: PRONTO, mensagem: "Olá, {{cliente}}! Seu {{equipamento}} está pronto." };

/** Uma data BRT de `h` horas atrás, no formato do GestãoClick. */
const brtHaHoras = (h: number) => {
  const d = new Date(Date.now() - 3 * 3600e3 - h * 3600e3);
  return d.toISOString().slice(0, 19).replace("T", " ");
};

let cache: Record<string, string>;

beforeEach(() => {
  jest.resetAllMocks();
  cache = {};
  ler.mockImplementation(async (k: string) => cache[k] ?? null);
  gravar.mockImplementation(async (k: string, v: string) => {
    cache[k] = v;
  });
  integ.update.mockResolvedValue(undefined);
  contato.findOne.mockResolvedValue({ id: 5, update: jest.fn() });
  (resolverConexao as jest.Mock).mockResolvedValue({ id: 3 });
  (FindOrCreateTicketService as unknown as jest.Mock).mockResolvedValue({ id: 9 });
  (ShowTicketService as unknown as jest.Mock).mockResolvedValue({ id: 9, whatsapp: { channel: "official" } });
  ultima.mockResolvedValue(new Date());
});

describe("AvisarSituacaoDaOsGestaoClickService", () => {
  it("empresa sem aviso ligado nem consulta o GestãoClick", async () => {
    integ.findAll.mockResolvedValue([{ companyId: 87, osRegras: { precos: true } }]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(chamar).not.toHaveBeenCalled();
  });

  it("1ª rodada SEMEIA: marca tudo que já está na situação e não manda nada", async () => {
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    chamar.mockResolvedValue({ data: [os("1"), os("2")], meta: {} });

    await AvisarSituacaoDaOsGestaoClickService();

    expect(enviar).not.toHaveBeenCalled();
    expect(cache[`gestaoclick:aviso-semeado:87:${PRONTO}`]).toBeTruthy();
    expect(cache[`gestaoclick:aviso:87:${PRONTO}:1`]).toBe("semeada");
  });

  it("depois de semeada, a O.S. que ENTROU na situação avisa uma vez só", async () => {
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    cache[`gestaoclick:aviso:87:${PRONTO}:1`] = "semeada";
    chamar.mockResolvedValue({ data: [os("1"), os("2")], meta: {} });

    await AvisarSituacaoDaOsGestaoClickService();
    await AvisarSituacaoDaOsGestaoClickService();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0].body).toBe("Olá, Kauã! Seu Samsung A03 está pronto.");
    expect(enviar.mock.calls[0][0].autor).toEqual({ origin: "system" });
  });

  it("O.S. que não foi mexida há pouco não avisa (cinto contra a rajada)", async () => {
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    chamar.mockResolvedValue({ data: [os("3", "2026-09-01 10:00:00")], meta: {} });

    await AvisarSituacaoDaOsGestaoClickService();

    expect(enviar).not.toHaveBeenCalled();
    expect(cache[`gestaoclick:aviso:87:${PRONTO}:3`]).toBe("vista");
  });

  it("janela fechada usa o template; sem template não manda texto", async () => {
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    ultima.mockResolvedValue(new Date(Date.now() - 48 * 3600e3));
    chamar.mockResolvedValue({ data: [os("4")], meta: {} });

    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(enviar).not.toHaveBeenCalled();
    expect(template).not.toHaveBeenCalled();

    delete cache[`gestaoclick:aviso:87:${PRONTO}:4`];
    integ.findAll.mockResolvedValue([
      integracao([{ ...AVISO, template: { nome: "aparelho_pronto", variaveis: ["cliente", "numero"] } }])
    ]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(template).toHaveBeenCalledTimes(1);
    expect(template.mock.calls[0][0].templateName).toBe("aparelho_pronto");
    expect(template.mock.calls[0][0].components[0].parameters.map((p: any) => p.text)).toEqual(["Kauã", "194"]);
  });

  it("sem contato no CRM não cria nada e não manda", async () => {
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    contato.findOne.mockResolvedValue(null);
    chamar
      .mockResolvedValueOnce({ data: [os("5")], meta: {} })
      .mockResolvedValueOnce({ data: { celular: "" } });

    await AvisarSituacaoDaOsGestaoClickService();

    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });

  describe("pós-venda com atraso (atrasoDias/atrasoHoras)", () => {
    const POSVENDA = {
      situacaoId: PRONTO,
      mensagem: "Oi, {{cliente}}! Tudo certo com o {{equipamento}}?",
      atrasoDias: 1
    };

    it("O.S. retirada há 2h ainda AGUARDA: não manda e não marca (vai reavaliar depois)", async () => {
      integ.findAll.mockResolvedValue([integracao([POSVENDA])]);
      cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
      chamar.mockResolvedValue({ data: [os("8", brtHaHoras(2))], meta: {} });

      await AvisarSituacaoDaOsGestaoClickService();

      expect(enviar).not.toHaveBeenCalled();
      expect(cache[`gestaoclick:aviso:87:${PRONTO}:8`]).toBeUndefined();
    });

    it("passado 1 dia (25h), manda o pós-venda uma vez e marca a O.S.", async () => {
      integ.findAll.mockResolvedValue([integracao([POSVENDA])]);
      cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
      chamar.mockResolvedValue({ data: [os("9", brtHaHoras(25))], meta: {} });

      await AvisarSituacaoDaOsGestaoClickService();
      await AvisarSituacaoDaOsGestaoClickService();

      expect(enviar).toHaveBeenCalledTimes(1);
      expect(enviar.mock.calls[0][0].body).toBe("Oi, Kauã! Tudo certo com o Samsung A03?");
      expect(cache[`gestaoclick:aviso:87:${PRONTO}:9`]).toBe("vista");
    });

    it("retirada há 31h (passou da folga) não manda pós-venda atrasado, só marca", async () => {
      integ.findAll.mockResolvedValue([integracao([POSVENDA])]);
      cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
      chamar.mockResolvedValue({ data: [os("10", brtHaHoras(31))], meta: {} });

      await AvisarSituacaoDaOsGestaoClickService();

      expect(enviar).not.toHaveBeenCalled();
      expect(cache[`gestaoclick:aviso:87:${PRONTO}:10`]).toBe("vista");
    });
  });

  it("falha no envio não derruba a rodada nem é repetida", async () => {
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    chamar.mockResolvedValue({ data: [os("6"), os("7")], meta: {} });
    enviar.mockRejectedValueOnce(new Error("meta recusou")).mockResolvedValue(undefined);

    await AvisarSituacaoDaOsGestaoClickService();
    await AvisarSituacaoDaOsGestaoClickService();

    expect(enviar).toHaveBeenCalledTimes(2);
  });
});

describe("pós-venda de balcão (criarContato)", () => {
  const criar = CreateOrUpdateContactService as unknown as jest.Mock;
  const balcao = (celular: string) => {
    contato.findOne.mockResolvedValue(null);
    (FindContactByNumber as unknown as jest.Mock).mockResolvedValue(null);
    chamar.mockImplementation(async (_i: any, _m: string, rota: string) =>
      rota.startsWith("clientes/")
        ? { data: { nome: "MARIA DA SILVA", celular } }
        : { data: [os("7")], meta: {} }
    );
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    criar.mockResolvedValue({ id: 77, update: jest.fn().mockResolvedValue(undefined) });
  };

  it("desligado (padrão): cliente que não é contato é pulado, nada é criado", async () => {
    balcao("(11)99521-9399");
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(criar).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it("ligado: cria o contato pelo celular do GestãoClick e manda o template", async () => {
    balcao("(11)99521-9399");
    ultima.mockResolvedValue(null);
    integ.findAll.mockResolvedValue([
      integracao([{ ...AVISO, criarContato: true, template: { nome: "pos_venda", variaveis: ["cliente"] } }])
    ]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(criar).toHaveBeenCalledWith(
      expect.objectContaining({ number: "5511995219399", name: "MARIA DA SILVA", companyId: 87, isGroup: false })
    );
    expect(template).toHaveBeenCalledTimes(1);
  });

  it("ligado, mas o cadastro só tem telefone fixo: não cria", async () => {
    balcao("(11)4744-7713");
    integ.findAll.mockResolvedValue([integracao([{ ...AVISO, criarContato: true }])]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(criar).not.toHaveBeenCalled();
  });
});

describe("etiqueta do aviso (tag) — Pós Venda, Rei do Celular 11/11", () => {
  const etiquetar = EtiquetarAtendimentoService as unknown as jest.Mock;
  beforeEach(() => {
    cache[`gestaoclick:aviso-semeado:87:${PRONTO}`] = "1";
    chamar.mockResolvedValue({ data: [os("7")], meta: {} });
  });

  it("aviso com tag: etiqueta o ticket depois que a mensagem sai", async () => {
    integ.findAll.mockResolvedValue([integracao([{ ...AVISO, tag: " Pós Venda " }])]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(etiquetar).toHaveBeenCalledWith({ ticketId: 9, companyId: 87, nome: "Pós Venda" });
  });

  it("também quando sai pelo template (janela fechada)", async () => {
    ultima.mockResolvedValue(new Date(Date.now() - 48 * 3600e3));
    integ.findAll.mockResolvedValue([
      integracao([{ ...AVISO, tag: "Pós Venda", template: { nome: "pos_venda_os", variaveis: ["cliente"] } }])
    ]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(template).toHaveBeenCalledTimes(1);
    expect(etiquetar).toHaveBeenCalledWith({ ticketId: 9, companyId: 87, nome: "Pós Venda" });
  });

  it("sem tag configurada, não etiqueta (como sempre foi)", async () => {
    integ.findAll.mockResolvedValue([integracao([AVISO])]);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(etiquetar).not.toHaveBeenCalled();
  });

  it("não saiu nada (sem contato ou janela fechada sem template): não etiqueta", async () => {
    integ.findAll.mockResolvedValue([integracao([{ ...AVISO, tag: "Pós Venda" }])]);
    contato.findOne.mockResolvedValue(null);
    (FindContactByNumber as unknown as jest.Mock).mockResolvedValue(null);
    await AvisarSituacaoDaOsGestaoClickService();
    expect(etiquetar).not.toHaveBeenCalled();

    delete cache[`gestaoclick:aviso:87:${PRONTO}:7`];
    contato.findOne.mockResolvedValue({ id: 5, update: jest.fn() });
    ultima.mockResolvedValue(new Date(Date.now() - 48 * 3600e3));
    await AvisarSituacaoDaOsGestaoClickService();
    expect(template).not.toHaveBeenCalled();
    expect(etiquetar).not.toHaveBeenCalled();
  });
});
