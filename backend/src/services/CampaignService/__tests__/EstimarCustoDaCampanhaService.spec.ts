/*
 * O custo estimado do disparo, montado a partir da conexão, do template e dos
 * números da Meta. O que se protege: a empresa do token (não estimar na conta
 * de outro cliente), a degradação honesta quando a Meta não responde, e o
 * "custo null, nunca zero" quando falta tarifa.
 *
 * `toThrow(AppError)` não funciona neste projeto (AppError não estende Error),
 * então o caso de erro usa `.catch(e => e)` + `toBeInstanceOf`.
 */
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  listOfficialTemplates: jest.fn(),
  getPricingAnalytics: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import EstimarCustoDaCampanhaService from "../EstimarCustoDaCampanhaService";
import Whatsapp from "../../../models/Whatsapp";
import Setting from "../../../models/Setting";
import {
  listOfficialTemplates,
  getPricingAnalytics
} from "../../WABAServices/whatsappOfficialApi";
import AppError from "../../../errors/AppError";

const acharWhatsapp = Whatsapp.findOne as unknown as jest.Mock;
const acharSetting = Setting.findOne as unknown as jest.Mock;
const listarTemplates = listOfficialTemplates as unknown as jest.Mock;
const pricing = getPricingAnalytics as unknown as jest.Mock;

const conexao = { id: 7, companyId: 3, officialWabaId: "W", officialAccessToken: "T" };

beforeEach(() => {
  jest.clearAllMocks();
  acharWhatsapp.mockResolvedValue(conexao);
  listarTemplates.mockResolvedValue([
    { name: "promo_natal", category: "MARKETING" },
    { name: "aviso_os", category: "UTILITY" }
  ]);
  acharSetting.mockResolvedValue(null);
  pricing.mockResolvedValue({ data: [] });
});

const chamar = (over: any = {}) =>
  EstimarCustoDaCampanhaService({
    companyId: 3,
    whatsappId: 7,
    templateName: "promo_natal",
    contatos: 1000,
    ...over
  });

it("confere a conexão contra a EMPRESA do token", async () => {
  await chamar();
  expect(acharWhatsapp).toHaveBeenCalledWith({
    where: { id: 7, companyId: 3 }
  });
});

it("lança quando a conexão não é da empresa", async () => {
  acharWhatsapp.mockResolvedValue(null);
  const erro = await chamar().catch(e => e);
  expect(erro).toBeInstanceOf(AppError);
});

it("usa a tarifa configurada da CATEGORIA do template escolhido", async () => {
  // Marketing configurado 0,30; utility 0,04 — o template é marketing.
  acharSetting.mockImplementation(({ where }: any) =>
    where.key === "campaignRateMarketing" ? { value: "0,30" } : { value: "0,04" }
  );
  const r = await chamar();
  expect(r.categoria).toBe("marketing");
  expect(r.categoriaRotulo).toBe("Marketing");
  expect(r.tarifa).toBeCloseTo(0.3, 6);
  expect(r.custo).toBeCloseTo(300, 4);
  expect(r.fonte).toBe("configurada");
});

it("troca o preço quando o template é de outra categoria", async () => {
  acharSetting.mockImplementation(({ where }: any) =>
    where.key === "campaignRateMarketing" ? { value: "0,30" } : { value: "0,04" }
  );
  const r = await chamar({ templateName: "aviso_os" });
  expect(r.categoria).toBe("utility");
  expect(r.custo).toBeCloseTo(40, 4);
});

it("a tarifa vem SEMPRE da Empresa 1, nunca da empresa do token", async () => {
  acharSetting.mockResolvedValue({ value: "0,3217" });
  const r = await chamar();
  expect(acharSetting).toHaveBeenCalledWith({
    where: { companyId: 1, key: "campaignRateMarketing" }
  });
  expect(r.fonte).toBe("configurada");
  expect(r.custo).toBeCloseTo(321.7, 4);
  // com a tarifa da plataforma, nem pergunta à Meta
  expect(pricing).not.toHaveBeenCalled();
});

it("sem tarifa da plataforma, usa o que a Meta cobrou", async () => {
  pricing.mockResolvedValue({
    data: [{ pricing_category: "MARKETING", cost: 68, volume: 1000, currency: "BRL" }]
  });
  const r = await chamar();
  expect(r.fonte).toBe("meta");
  expect(r.custo).toBeCloseTo(68, 4);
});

it("sem configurada e sem histórico: cai na referência do Brasil, nunca null", async () => {
  const r = await chamar();
  // marketing: 0,0625 x 1000 = 62,50, automático, sem ninguém configurar nada.
  expect(r.fonte).toBe("referencia");
  expect(r.tarifa).toBeCloseTo(0.0625, 6);
  expect(r.custo).toBeCloseTo(62.5, 4);
});

it("template desconhecido não precifica — devolve só a contagem", async () => {
  const r = await chamar({ templateName: "nao_existe" });
  expect(r.categoriaRotulo).toBeNull();
  expect(r.custo).toBeNull();
  expect(r.contatos).toBe(1000);
});

it("falha no pricing_analytics não derruba a estimativa", async () => {
  acharSetting.mockResolvedValue({ value: "0,30" });
  pricing.mockRejectedValue(new Error("Graph 500"));
  const r = await chamar();
  expect(r.custo).toBeCloseTo(300, 4); // segue com o configurado
  expect(r.tarifaReal).toBeNull();
});

it("falha ao listar templates não derruba — cai em contagem só", async () => {
  listarTemplates.mockRejectedValue(new Error("Graph 500"));
  const r = await chamar();
  expect(r.categoriaRotulo).toBeNull();
  expect(r.custo).toBeNull();
});
