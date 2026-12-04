jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({ __esModule: true, default: jest.fn() }));
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

import Ticket from "../../../models/Ticket";
import User from "../../../models/User";
import TravaDeDonoDoTicketService from "../TravaDeDonoDoTicketService";

const findOne = Ticket.findOne as jest.Mock;
const findByPk = User.findByPk as jest.Mock;

const base = { ticketId: 10, companyId: 9, actionUserId: 2, actionProfile: "user" };

describe("TravaDeDonoDoTicketService", () => {
  beforeEach(() => {
    findOne.mockReset();
    findByPk.mockReset().mockResolvedValue({ name: "Ana" });
    (ListSettingsServiceOne as jest.Mock).mockReset().mockResolvedValue({ value: "enabled" });
  });

  it("sem a chave gravada (padrão) deixa puxar", async () => {
    (ListSettingsServiceOne as jest.Mock).mockResolvedValue(null);
    findOne.mockResolvedValue({ id: 10, userId: 5 });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: 2 })).resolves.toBeUndefined();
  });

  it("empresa com a trava desligada deixa puxar", async () => {
    (ListSettingsServiceOne as jest.Mock).mockResolvedValue({ value: "disabled" });
    findOne.mockResolvedValue({ id: 10, userId: 5 });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: 2 })).resolves.toBeUndefined();
  });

  it("recusa atendente pegando ticket de outro", async () => {
    findOne.mockResolvedValue({ id: 10, userId: 5 });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: 2 })).rejects.toMatchObject({
      statusCode: 403
    });
  });

  it("recusa repassar ticket de outro para um terceiro", async () => {
    findOne.mockResolvedValue({ id: 10, userId: 5 });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: 7 })).rejects.toBeDefined();
  });

  it("libera ticket sem dono", async () => {
    findOne.mockResolvedValue({ id: 10, userId: null });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: 2 })).resolves.toBeUndefined();
  });

  it("libera o próprio dono transferindo", async () => {
    findOne.mockResolvedValue({ id: 10, userId: 2 });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: 7 })).resolves.toBeUndefined();
  });

  it("libera admin puxando para si", async () => {
    findOne.mockResolvedValue({ id: 10, userId: 5 });
    await expect(
      TravaDeDonoDoTicketService({ ...base, actionProfile: "admin", novoUserId: 2 })
    ).resolves.toBeUndefined();
    expect(findOne).not.toHaveBeenCalled();
  });

  it("libera admin repassando para um terceiro", async () => {
    await expect(
      TravaDeDonoDoTicketService({ ...base, actionProfile: "admin", novoUserId: 7 })
    ).resolves.toBeUndefined();
    expect(findOne).not.toHaveBeenCalled();
  });

  it("não olha nada quando o corpo não muda o dono (finalizar, devolver só status)", async () => {
    await expect(TravaDeDonoDoTicketService({ ...base })).resolves.toBeUndefined();
    expect(findOne).not.toHaveBeenCalled();
  });

  it("aceita o mesmo dono no corpo", async () => {
    findOne.mockResolvedValue({ id: 10, userId: 5 });
    await expect(TravaDeDonoDoTicketService({ ...base, novoUserId: "5" })).resolves.toBeUndefined();
  });
});
