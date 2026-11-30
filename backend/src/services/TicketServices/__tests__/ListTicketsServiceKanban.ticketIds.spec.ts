/*
 * `ticketIds`: a atualização em tempo real do quadro pede só os cards que
 * mudaram. O que importa é que ela EMPILHE — o recorte do atendente, o funil e
 * o status continuam valendo, senão um card que o quadro completo esconde
 * voltaria pela porta dos fundos.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
// Sem conexão padrão: o recorte por conexão do atendente não entra.
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn(async () => ({ id: 6 }))
}));

import { Op } from "sequelize";
import ListTicketsServiceKanban from "../ListTicketsServiceKanban";
import Ticket from "../../../models/Ticket";

const buscar = Ticket.findAndCountAll as unknown as jest.Mock;

const chamar = async (extra: any = {}) => {
  buscar.mockResolvedValue({ count: 0, rows: [] });
  await ListTicketsServiceKanban({
    companyId: 1,
    userId: 7,
    queueIds: [],
    pageNumber: "1",
    ...extra
  } as any);
  return buscar.mock.calls[0][0].where as any;
};

const condicaoDeId = (where: any) =>
  (where[Op.and] || []).find((c: any) => c && "id" in c);

beforeEach(() => jest.clearAllMocks());

it("sem ticketIds o quadro não ganha filtro por id", async () => {
  const where = await chamar();
  expect(condicaoDeId(where)).toBeUndefined();
  expect(where.id).toBeUndefined();
});

it("com ticketIds filtra pelos ids, empilhado em Op.and", async () => {
  const where = await chamar({ ticketIds: [10, 20] });
  expect(condicaoDeId(where).id[Op.in]).toEqual([10, 20]);
});

it("os outros filtros continuam valendo: empresa, status e funil", async () => {
  const where = await chamar({ ticketIds: [10], dateFrom: "2026-09-01" });

  expect(where.companyId).toBe(1);
  expect(where.status[Op.in]).toEqual(["pending", "open", "closed"]);
  expect(where.importedHistory).toBe(false);

  const condicoes = where[Op.and];
  // funil padrão (6 ou nulo) e o período seguem na lista, ao lado do id
  expect(condicoes.some((c: any) => c && c[Op.or])).toBe(true);
  expect(condicoes.some((c: any) => c && "createdAt" in c)).toBe(true);
});
