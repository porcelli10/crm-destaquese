jest.mock("../../../models/Courier", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Delivery", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/CourierPosition", () => ({
  __esModule: true,
  default: { create: jest.fn(), destroy: jest.fn().mockResolvedValue(0) }
}));
jest.mock("../DeliveryService", () => ({
  avisarTela: jest.fn(),
  carregarEntrega: jest.fn(),
  marcarChegando: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn() } }));

import Courier from "../../../models/Courier";
import Delivery from "../../../models/Delivery";
import CourierPosition from "../../../models/CourierPosition";
import { carregarEntrega, marcarChegando } from "../DeliveryService";
import ReceberPosicaoService from "../ReceberPosicaoService";

const agora = new Date();
const posicao = (lat: number, lng: number, recordedAt = agora) => ({
  token: "t",
  lat,
  lng,
  recordedAt,
  speedKmh: 20,
  bearing: 0,
  accuracy: 5,
  battery: 80
});

const motoboy = () => ({
  id: 3,
  companyId: 9,
  lastAt: null,
  update: jest.fn().mockResolvedValue(undefined)
});

beforeEach(() => jest.clearAllMocks());

describe("ReceberPosicaoService", () => {
  it("descarta (sem gravar) quando o motoboy não tem entrega em andamento", async () => {
    (Courier.findOne as jest.Mock).mockResolvedValue(motoboy());
    (Delivery.findAll as jest.Mock).mockResolvedValue([]);
    const r = await ReceberPosicaoService(posicao(-22.9, -43.1));
    expect(r).toEqual({ gravado: false, motivo: "sem entrega em andamento" });
    expect(CourierPosition.create).not.toHaveBeenCalled();
  });

  it("descarta identificador desconhecido", async () => {
    (Courier.findOne as jest.Mock).mockResolvedValue(null);
    const r = await ReceberPosicaoService(posicao(-22.9, -43.1));
    expect(r.gravado).toBe(false);
    expect(Delivery.findAll).not.toHaveBeenCalled();
  });

  it("descarta ponto gravado antes da saída (fila offline do app)", async () => {
    (Courier.findOne as jest.Mock).mockResolvedValue(motoboy());
    (Delivery.findAll as jest.Mock).mockResolvedValue([
      { id: 1, companyId: 9, status: "a_caminho", startedAt: agora, destLat: null, destLng: null }
    ]);
    const r = await ReceberPosicaoService(
      posicao(-22.9, -43.1, new Date(agora.getTime() - 10 * 60000))
    );
    expect(r.motivo).toBe("ponto anterior à saída");
    expect(CourierPosition.create).not.toHaveBeenCalled();
  });

  it("grava, atualiza a posição atual e marca 'chegando' dentro de 300 m", async () => {
    const m = motoboy();
    (Courier.findOne as jest.Mock).mockResolvedValue(m);
    const entrega = {
      id: 1,
      companyId: 9,
      status: "a_caminho",
      startedAt: new Date(agora.getTime() - 60000),
      destLat: -22.9068,
      destLng: -43.1729
    };
    (Delivery.findAll as jest.Mock).mockResolvedValue([entrega]);
    (carregarEntrega as jest.Mock).mockResolvedValue(entrega);
    (marcarChegando as jest.Mock).mockResolvedValue(null);

    const r = await ReceberPosicaoService(posicao(-22.9068, -43.1710));
    await new Promise(res => setImmediate(res));

    expect(r).toEqual({ gravado: true });
    expect(CourierPosition.create).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ lastLat: -22.9068, lastBattery: 80 }));
    expect(marcarChegando).toHaveBeenCalledWith(entrega, true);
  });

  it("longe do destino não marca 'chegando'", async () => {
    (Courier.findOne as jest.Mock).mockResolvedValue(motoboy());
    (Delivery.findAll as jest.Mock).mockResolvedValue([
      { id: 1, companyId: 9, status: "a_caminho", startedAt: agora, destLat: -22.9, destLng: -43.1 }
    ]);
    await ReceberPosicaoService(posicao(-23.5, -46.6));
    await new Promise(res => setImmediate(res));
    expect(marcarChegando).not.toHaveBeenCalled();
  });
});
