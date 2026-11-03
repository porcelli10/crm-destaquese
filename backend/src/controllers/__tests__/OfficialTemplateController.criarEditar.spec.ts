/*
 * Criar o mesmo template em várias conexões de uma vez, e editar um template
 * existente (2026-11-03).
 */
jest.mock("../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../services/TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WABAServices/SendTemplateMessageOfficial", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WABAServices/whatsappOfficialApi", () => ({
  __esModule: true,
  listOfficialTemplates: jest.fn(),
  createOfficialTemplate: jest.fn(),
  editOfficialTemplate: jest.fn()
}));
jest.mock("../../models/TemplateMedia", () => ({
  __esModule: true,
  default: { upsert: jest.fn().mockResolvedValue({}), destroy: jest.fn(), bulkCreate: jest.fn() }
}));
jest.mock("../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock("../../services/IaSolutionServices/SendTemplateMessageIaSolution", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/IaSolutionServices/iaSolutionApi", () => ({
  __esModule: true,
  listIaSolutionTemplates: jest.fn(),
  syncIaSolutionTemplates: jest.fn(),
  createIaSolutionTemplate: jest.fn()
}));
jest.mock("../../services/TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../services/ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock(
  "../../services/TicketServices/AssumirTicketAoEnviarTemplateService",
  () => ({ __esModule: true, default: jest.fn() })
);


import Whatsapp from "../../models/Whatsapp";
import TemplateMedia from "../../models/TemplateMedia";
import {
  listOfficialTemplates,
  createOfficialTemplate,
  editOfficialTemplate
} from "../../services/WABAServices/whatsappOfficialApi";
import { create, edit } from "../OfficialTemplateController";

const mock = (fn: any) => fn as jest.Mock;
const res = () => {
  const r: any = {};
  r.status = jest.fn(() => r);
  r.json = jest.fn(() => r);
  return r;
};
const conexao = (id: number, waba: string, extra: any = {}) => ({
  id,
  name: `Conexão ${id}`,
  companyId: 9,
  channel: "official",
  officialWabaId: waba,
  ...extra
});
const CORPO = {
  name: "boas_vindas",
  category: "UTILITY",
  language: "pt_BR",
  components: [{ type: "BODY", text: "Olá" }]
};

describe("criar template em várias conexões", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(createOfficialTemplate).mockResolvedValue({ id: "1" });
  });

  it("cria uma vez por WABA: a segunda conexão da mesma conta não pede de novo à Meta", async () => {
    const porId: any = { 1: conexao(1, "A"), 2: conexao(2, "A"), 3: conexao(3, "B") };
    mock(Whatsapp.findByPk).mockImplementation(async (id: any) => porId[Number(id)]);
    const r = res();
    await create({ user: { companyId: 9 }, body: { ...CORPO, whatsappIds: [1, 2, 3] } } as any, r);

    expect(createOfficialTemplate).toHaveBeenCalledTimes(2);
    const { resultados } = r.json.mock.calls[0][0];
    expect(resultados).toEqual([
      expect.objectContaining({ whatsappId: 1, ok: true, mesmaContaDe: null }),
      expect.objectContaining({ whatsappId: 2, ok: true, mesmaContaDe: 1 }),
      expect.objectContaining({ whatsappId: 3, ok: true, mesmaContaDe: null })
    ]);
  });

  it("uma conexão que falha não impede as outras, e diz por quê", async () => {
    const porId: any = { 1: conexao(1, "A"), 2: conexao(2, "B", { companyId: 99 }) };
    mock(Whatsapp.findByPk).mockImplementation(async (id: any) => porId[Number(id)]);
    const r = res();
    await create({ user: { companyId: 9 }, body: { ...CORPO, whatsappIds: [1, 2] } } as any, r);

    const { resultados, message } = r.json.mock.calls[0][0];
    expect(resultados[0].ok).toBe(true);
    expect(resultados[1]).toEqual(expect.objectContaining({ whatsappId: 2, ok: false }));
    expect(message).toContain("1 de 2");
  });

  it("a mídia do envio é gravada para CADA conexão, inclusive a da mesma conta", async () => {
    const porId: any = { 1: conexao(1, "A"), 2: conexao(2, "A") };
    mock(Whatsapp.findByPk).mockImplementation(async (id: any) => porId[Number(id)]);
    await create(
      {
        user: { companyId: 9 },
        body: {
          ...CORPO,
          components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Olá" }],
          headerFileName: "foto.jpg",
          whatsappIds: [1, 2]
        }
      } as any,
      res()
    );
    expect(TemplateMedia.upsert).toHaveBeenCalledTimes(2);
  });
});

describe("editar template", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(Whatsapp.findByPk).mockResolvedValue(conexao(1, "A"));
    mock(editOfficialTemplate).mockResolvedValue({ success: true });
  });

  const pedido = (body: any, templateId = "77") =>
    ({ user: { companyId: 9 }, params: { whatsappId: "1", templateId }, body } as any);

  it("aprovado: manda os componentes e NÃO a categoria", async () => {
    mock(listOfficialTemplates).mockResolvedValue([
      { id: "77", name: "boas_vindas", language: "pt_BR", category: "UTILITY", status: "APPROVED" }
    ]);
    await edit(pedido({ components: CORPO.components, category: "MARKETING" }), res());
    expect(editOfficialTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: "77", components: CORPO.components, category: undefined })
    );
  });

  it("reprovado: a categoria pode mudar", async () => {
    mock(listOfficialTemplates).mockResolvedValue([
      { id: "77", name: "boas_vindas", language: "pt_BR", category: "UTILITY", status: "REJECTED" }
    ]);
    await edit(pedido({ components: CORPO.components, category: "MARKETING" }), res());
    expect(editOfficialTemplate).toHaveBeenCalledWith(expect.objectContaining({ category: "MARKETING" }));
  });

  it("template que não é desta conta é recusado sem falar com a Meta", async () => {
    mock(listOfficialTemplates).mockResolvedValue([{ id: "1", name: "outro", status: "APPROVED" }]);
    const erro = await edit(pedido({ components: CORPO.components }), res()).catch(e => e);
    expect(erro.statusCode).toBe(404);
    expect(editOfficialTemplate).not.toHaveBeenCalled();
  });

  it("conexão iaSolution não edita", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue(conexao(1, "A", { channel: "iasolution" }));
    const erro = await edit(pedido({ components: CORPO.components }), res()).catch(e => e);
    expect(erro.statusCode).toBe(400);
  });
});
