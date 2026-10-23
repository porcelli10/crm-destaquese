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

/*
 * Criar um CARROSSEL grava a mídia de cada card pela posição — o envio exige a
 * mídia de todos e a Meta não devolve a amostra. Lista desalinhada não grava
 * nada: poria a foto de um produto no card de outro.
 */
const transacao = { t: true };
jest.mock("../../models/TemplateMedia", () => ({
  __esModule: true,
  default: {
    upsert: jest.fn(),
    destroy: jest.fn(),
    bulkCreate: jest.fn(),
    sequelize: { transaction: jest.fn(async (fn: any) => fn({ t: true })) }
  }
}));

import Whatsapp from "../../models/Whatsapp";
import TemplateMedia from "../../models/TemplateMedia";
import { createOfficialTemplate } from "../../services/WABAServices/whatsappOfficialApi";
import { create } from "../OfficialTemplateController";

const carrossel = (n: number) => ({
  type: "CAROUSEL",
  cards: Array.from({ length: n }, () => ({
    components: [{ type: "HEADER", format: "VIDEO" }]
  }))
});

const req = (body: any) =>
  ({
    user: { companyId: 9 },
    body: {
      whatsappId: 7,
      name: "vitrine",
      category: "MARKETING",
      language: "pt_BR",
      ...body
    }
  } as any);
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
    channel: "official",
    officialWabaId: "w1"
  });
  (createOfficialTemplate as jest.Mock).mockResolvedValue({ id: "t1" });
});

describe("criar carrossel", () => {
  it("grava uma mídia por card, na ordem, trocando as anteriores", async () => {
    await create(
      req({
        components: [{ type: "BODY", text: "Oi" }, carrossel(2)],
        cardFileNames: ["a.jpg", "../b.jpg"]
      }),
      res()
    );
    expect(TemplateMedia.destroy).toHaveBeenCalledWith(
      expect.objectContaining({ transaction: transacao })
    );
    const linhas = (TemplateMedia.bulkCreate as jest.Mock).mock.calls[0][0];
    expect(linhas).toEqual([
      expect.objectContaining({ cardIndex: 0, fileName: "a.jpg", format: "VIDEO", companyId: 9 }),
      expect.objectContaining({ cardIndex: 1, fileName: "b.jpg" })
    ]);
  });

  it("lista que não bate com os cards não grava nada", async () => {
    await create(
      req({
        components: [{ type: "BODY", text: "Oi" }, carrossel(3)],
        cardFileNames: ["a.jpg", "b.jpg"]
      }),
      res()
    );
    expect(TemplateMedia.bulkCreate).not.toHaveBeenCalled();
  });

  it("template comum não mexe nas mídias de card", async () => {
    await create(req({ components: [{ type: "BODY", text: "Oi" }] }), res());
    expect(TemplateMedia.destroy).not.toHaveBeenCalled();
  });
});
