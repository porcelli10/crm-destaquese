/*
 * A listagem de templates devolve os APROVADOS por padrão — é o que o modal de
 * envio, o disparo para número novo e o seletor do funil sempre receberam, e
 * nenhum deles tem o que fazer com um template que a Meta recusa. A tela de
 * Templates pede `?situacao=todas` para ver também os em análise e os
 * reprovados, com o motivo.
 *
 * O que estes testes travam: o padrão continua sendo "só aprovados" (um
 * chamador antigo não pode passar a receber template que não pode enviar), e
 * `todas` devolve a lista inteira, inclusive o `rejected_reason`.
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
  createOfficialTemplate: jest.fn()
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
import {
  listOfficialTemplates
} from "../../services/WABAServices/whatsappOfficialApi";
import { syncIaSolutionTemplates } from "../../services/IaSolutionServices/iaSolutionApi";
import { index, sync } from "../OfficialTemplateController";

const LISTA = [
  { name: "aprovado", status: "APPROVED", language: "pt_BR", components: [] },
  { name: "pendente", status: "PENDING", language: "pt_BR", components: [] },
  {
    name: "reprovado",
    status: "REJECTED",
    language: "pt_BR",
    rejected_reason: "INVALID_FORMAT",
    components: []
  }
];

const req = (query: Record<string, string> = {}, params = { whatsappId: "7" }) =>
  ({ params, query, user: { companyId: 9 } } as any);

const res = () => {
  const r: any = {};
  r.json = jest.fn(() => r);
  return r;
};

beforeEach(() => {
  jest.clearAllMocks();
  (Whatsapp.findByPk as jest.Mock).mockResolvedValue({
    id: 7,
    companyId: 9,
    channel: "official"
  });
  (listOfficialTemplates as jest.Mock).mockResolvedValue(LISTA);
  (syncIaSolutionTemplates as jest.Mock).mockResolvedValue(LISTA);
});

describe("GET /official-templates/:whatsappId", () => {
  it("sem parâmetro devolve só os aprovados — o contrato de quem vai enviar", async () => {
    const r = res();
    await index(req(), r);

    const devolvidos = r.json.mock.calls[0][0].map((t: any) => t.name);
    expect(devolvidos).toEqual(["aprovado"]);
  });

  it("com situacao=todas devolve a lista inteira, com o motivo da recusa", async () => {
    const r = res();
    await index(req({ situacao: "todas" }), r);

    const devolvidos = r.json.mock.calls[0][0];
    expect(devolvidos.map((t: any) => t.name)).toEqual([
      "aprovado",
      "pendente",
      "reprovado"
    ]);
    expect(devolvidos[2].rejected_reason).toBe("INVALID_FORMAT");
  });

  it("um valor desconhecido de situacao cai no padrão, nunca em 'todas'", async () => {
    const r = res();
    await index(req({ situacao: "tudo" }), r);

    expect(r.json.mock.calls[0][0]).toHaveLength(1);
  });

  it("conexão de outra empresa é recusada antes de consultar a Meta", async () => {
    (Whatsapp.findByPk as jest.Mock).mockResolvedValue({
      id: 7,
      companyId: 21,
      channel: "official"
    });

    const erro = await index(req({ situacao: "todas" }), res()).catch(e => e);

    expect(erro.message).toBe("ERR_NO_WAPP_FOUND");
    expect(listOfficialTemplates).not.toHaveBeenCalled();
  });
});

describe("POST /official-templates/:whatsappId/sync", () => {
  it("respeita o mesmo parâmetro da listagem", async () => {
    const r = res();
    await sync(req({ situacao: "todas" }), r);
    expect(r.json.mock.calls[0][0]).toHaveLength(3);

    const r2 = res();
    await sync(req(), r2);
    expect(r2.json.mock.calls[0][0]).toHaveLength(1);
  });

  it("no iasolution o sync força a busca no Hub, e o filtro vale igual", async () => {
    (Whatsapp.findByPk as jest.Mock).mockResolvedValue({
      id: 7,
      companyId: 9,
      channel: "iasolution"
    });

    const r = res();
    await sync(req({ situacao: "todas" }), r);

    expect(syncIaSolutionTemplates).toHaveBeenCalled();
    expect(listOfficialTemplates).not.toHaveBeenCalled();
    expect(r.json.mock.calls[0][0]).toHaveLength(3);
  });
});
