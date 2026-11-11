jest.mock("../../../models/GestaoClickIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOrCreate: jest.fn() }
}));
jest.mock("../../../models/StockIntegration", () => ({
  __esModule: true,
  default: { create: jest.fn() }
}));
jest.mock("../../GestaoClickServices/GestaoClickIntegrationService", () => ({
  salvar: jest.fn()
}));
jest.mock("../../GestaoClickServices/gestaoClickClient", () => ({
  BASE_PADRAO: "https://api.beteltecnologia.com"
}));
jest.mock("../../ServiceOrderServices/fonteDaConsultaDeOs", () => ({
  CHAVE_DA_FONTE: "consultaDeOsPeloAgente",
  fonteDaConsultaDeOs: jest.fn()
}));
jest.mock("../StockIntegrationService", () => ({
  PROVIDER_GESTAOCLICK: "gestaoclick",
  buscarIntegracao: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn() } }));

import GestaoClickIntegration from "../../../models/GestaoClickIntegration";
import Product from "../../../models/Product";
import Setting from "../../../models/Setting";
import StockIntegration from "../../../models/StockIntegration";
import * as GCService from "../../GestaoClickServices/GestaoClickIntegrationService";
import { fonteDaConsultaDeOs } from "../../ServiceOrderServices/fonteDaConsultaDeOs";
import { buscarIntegracao } from "../StockIntegrationService";
import {
  listaDeTexto,
  salvarEstoqueGestaoClick
} from "../EstoqueGestaoClickService";

const gcFind = GestaoClickIntegration.findOne as jest.Mock;
const fonte = fonteDaConsultaDeOs as jest.Mock;
const findOrCreate = Setting.findOrCreate as jest.Mock;
const buscar = buscarIntegracao as jest.Mock;
const criar = StockIntegration.create as jest.Mock;
const salvarGC = GCService.salvar as jest.Mock;

describe("listaDeTexto", () => {
  it("aceita vírgula, ponto e vírgula e quebra de linha, sem repetidos", () => {
    expect(listaDeTexto("Acessório, Capas;\nacessório\n  KD-22C ")).toEqual([
      "Acessório",
      "Capas",
      "KD-22C"
    ]);
  });
  it("vazio vira null (desligado)", () => {
    expect(listaDeTexto("")).toBeNull();
    expect(listaDeTexto([" ", null])).toBeNull();
    expect(listaDeTexto(undefined)).toBeNull();
  });
  it("aceita array", () => {
    expect(listaDeTexto(["A", "a", "B"])).toEqual(["A", "B"]);
  });
});

describe("salvarEstoqueGestaoClick", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Product.findAll as jest.Mock).mockResolvedValue([]);
    buscar.mockResolvedValue(null);
    criar.mockResolvedValue({});
  });

  it("conectar pelo Estoque NÃO muda onde o agente procura a O.S.", async () => {
    gcFind.mockResolvedValue(null);
    fonte.mockResolvedValue({ fonte: "crm", escolhida: null, padrao: "crm" });
    const update = jest.fn();
    findOrCreate.mockResolvedValue([{ update }, true]);

    await salvarEstoqueGestaoClick({
      companyId: 5,
      accessToken: "tok",
      secretToken: "seg"
    });

    expect(salvarGC).toHaveBeenCalled();
    const where = findOrCreate.mock.calls[0][0];
    expect(where.where).toEqual({ companyId: 5, key: "consultaDeOsPeloAgente" });
    expect(where.defaults.value).toBe("crm");
  });

  it("empresa com escolha gravada não é tocada", async () => {
    gcFind.mockResolvedValue(null);
    fonte.mockResolvedValue({ fonte: "crm", escolhida: "crm", padrao: "crm" });
    await salvarEstoqueGestaoClick({ companyId: 5, accessToken: "t", secretToken: "s" });
    expect(findOrCreate).not.toHaveBeenCalled();
  });

  it("sem credencial nenhuma, recusa", async () => {
    gcFind.mockResolvedValue(null);
    await expect(
      salvarEstoqueGestaoClick({ companyId: 5, updatePrices: true }).catch(e => e)
    ).resolves.toHaveProperty("message");
    expect(salvarGC).not.toHaveBeenCalled();
  });

  it("só as opções: não chama o GestãoClick nem mexe na fonte", async () => {
    gcFind.mockResolvedValue({ accessToken: "tok", baseUrl: "https://x" });
    const update = jest.fn();
    buscar.mockResolvedValue({ update });
    fonte.mockResolvedValue({ fonte: "gestaoclick", escolhida: null, padrao: "gestaoclick" });

    await salvarEstoqueGestaoClick({
      companyId: 5,
      stockGroups: "Acessório\nCapas",
      updatePrices: false
    });

    expect(salvarGC).not.toHaveBeenCalled();
    expect(findOrCreate).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      updatePrices: false,
      stockGroups: ["Acessório", "Capas"]
    });
  });

  it("primeira vez cria o interruptor do catálogo ligado", async () => {
    gcFind.mockResolvedValue({ accessToken: "tok", baseUrl: "https://x" });
    await salvarEstoqueGestaoClick({ companyId: 5, stockCodes: "" });
    expect(criar.mock.calls[0][0]).toMatchObject({
      companyId: 5,
      provider: "gestaoclick",
      active: true,
      stockCodes: null
    });
  });
});
