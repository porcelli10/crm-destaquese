/*
 * O cliente da Digital Vox, contra o formato dos PDFs que ela enviou.
 *
 * 1. HTTP 200 não é sucesso: `error: 1` / `reason` no corpo é recusa.
 * 2. src e dst vão no formato de discagem nacional (0 + DDD), ramal intacto.
 * 3. A ligação é achada no CDR pelo destino e pelo horário — não há id.
 */
jest.mock("axios", () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));

import axios from "axios";
import digitalVox, { acharRegistro, segundosDaGravacao, servidorDe } from "../digitalVox";

const mock = (fn: any) => fn as jest.Mock;

const cred = {
  clientId: "tok-123",
  clientSecret: "key-456",
  deviceId: "77",
  serverUrl: null
};

beforeEach(() => jest.clearAllMocks());

describe("digitalVox.ligar", () => {
  it("manda device_id, src e dst no formato do click2call", async () => {
    mock(axios.post).mockResolvedValue({ data: { error: 0, reason: "OK" } });

    const r = await digitalVox.ligar(cred, {
      origem: "1001",
      destino: "5511915656962",
      gravar: true
    });

    expect(r).toEqual({ externalId: null });
    const [url, corpo] = mock(axios.post).mock.calls[0];
    expect(url).toBe(
      "https://sip1.digitalvoxtelecom.com.br/api/click2call/tok-123/key-456"
    );
    expect(corpo).toEqual({ device_id: 77, src: "1001", dst: "011915656962" });
  });

  it("celular do atendente também vai no formato nacional", async () => {
    mock(axios.post).mockResolvedValue({ data: { reason: "OK" } });
    await digitalVox.ligar(cred, {
      origem: "5511912345678",
      destino: "5511915656962",
      gravar: false
    });
    expect(mock(axios.post).mock.calls[0][1].src).toBe("011912345678");
  });

  it("200 com reason de erro é recusa, com a frase em português", async () => {
    mock(axios.post).mockResolvedValue({ data: { error: 1, reason: "INVALID_SRC" } });
    await expect(
      digitalVox.ligar(cred, { origem: "1001", destino: "5511915656962", gravar: true })
    ).rejects.toThrow(/ramal\/celular do atendente foi recusado/);
  });

  it("sem device_id nem tenta", async () => {
    await expect(
      digitalVox.ligar({ ...cred, deviceId: null }, {
        origem: "1001",
        destino: "5511915656962",
        gravar: true
      })
    ).rejects.toThrow(/device_id/);
    expect(axios.post).not.toHaveBeenCalled();
  });
});

describe("digitalVox.testar", () => {
  it("TOKEN/KEY recusados voltam como erro", async () => {
    mock(axios.get).mockResolvedValue({ data: { error: 1, reason: "AUTH_INVALID" } });
    const r = await digitalVox.testar(cred, { urlDoAviso: null, callbackCode: null });
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/TOKEN ou a KEY/);
  });

  it("credencial boa sem device_id avisa em vez de dar ok limpo", async () => {
    mock(axios.get).mockResolvedValue({ data: { error: 0, reason: "OK", data: [] } });
    const r = await digitalVox.testar({ ...cred, deviceId: "" }, {
      urlDoAviso: null,
      callbackCode: null
    });
    expect(r.ok).toBe(true);
    expect(r.aviso).toMatch(/device_id/);
  });
});

describe("acharRegistro", () => {
  const ligacao = {
    origin: "1001",
    destination: "5521985699899",
    // 14:03:00 no Brasil
    createdAt: new Date("2026-09-29T17:03:00Z")
  };

  it("acha pelo destino e fica com o mais perto do clique", () => {
    const r = acharRegistro(
      [
        { destination: "5521985699899", calldate: "2026-09-29 13:00:00" }, // antes da janela
        { destination: "5521900000000", calldate: "2026-09-29 14:03:10" }, // outro número
        { destination: "021985699899", calldate: "2026-09-29 14:03:12", real_duration: "30" },
        { destination: "5521985699899", calldate: "2026-09-29 14:20:00" }
      ],
      ligacao
    );
    expect(r?.calldate).toBe("2026-09-29 14:03:12");
  });

  it("sem registro do destino devolve null (a ligação ainda não acabou)", () => {
    expect(acharRegistro([], ligacao)).toBeNull();
  });
});

describe("digitalVox.resultado", () => {
  it("duração real > 0 é atendida, com duração e preço", async () => {
    mock(axios.get).mockResolvedValue({
      data: {
        error: 0,
        reason: "OK",
        data: [
          {
            destination: "5521985699899",
            calldate: "2026-09-29 14:03:12",
            real_duration: "95",
            total_price: "0,30000"
          }
        ]
      }
    });
    const r = await digitalVox.resultado!(cred, {
      origin: "1001",
      destination: "5521985699899",
      createdAt: new Date("2026-09-29T17:03:00Z")
    });
    expect(r).toEqual({ atendida: true, durationSec: 95, cost: 0.3 });
  });

  it("o CDR real só traz `duration` (sem real_duration) e ainda assim é atendida", async () => {
    mock(axios.get).mockResolvedValue({
      data: {
        error: 0,
        reason: "OK",
        data: [
          {
            calldate: "2026-09-29 19:16:21",
            source: "54121",
            destination: "5517996633794",
            duration: "30",
            total_price: "0,00000"
          }
        ]
      }
    });
    const r = await digitalVox.resultado!(cred, {
      origin: "softphone",
      destination: "5517996633794",
      createdAt: new Date("2026-09-29T22:16:21Z")
    });
    expect(r).toEqual({ atendida: true, durationSec: 30, cost: 0 });
  });
});

describe("servidorDe", () => {
  it("padrão, esquema e barra final", () => {
    expect(servidorDe(cred)).toBe("https://sip1.digitalvoxtelecom.com.br");
    expect(servidorDe({ ...cred, serverUrl: "sip.nextbilling.com.br/" })).toBe(
      "https://sip.nextbilling.com.br"
    );
  });
});

describe("segundosDaGravacao (a duração real; o CDR traz a cobrada)", () => {
  it("MP3 de 8 kbps: 1 KB ≈ 1 s — as gravações reais de 2026-09-29", () => {
    expect(segundosDaGravacao("2,60 Kb")).toBe(3);
    expect(segundosDaGravacao("3,94 Kb")).toBe(4);
    expect(segundosDaGravacao("1,20 Mb")).toBe(1258);
    expect(segundosDaGravacao("400 bytes")).toBe(1);
  });

  it("tamanho ilegível devolve null (fica a duração do relatório)", () => {
    expect(segundosDaGravacao(undefined)).toBeNull();
    expect(segundosDaGravacao("")).toBeNull();
    expect(segundosDaGravacao("2,60 parsecs")).toBeNull();
  });
});

describe("digitalVox.acharGravacao", () => {
  it("devolve o record_id e a duração real pelo tamanho", async () => {
    mock(axios.get).mockResolvedValue({
      data: {
        error: 0,
        reason: "OK",
        data: [
          {
            record_id: 85808,
            calldate: "2026-09-29 19:16:21",
            destination: "5517996633794",
            duration: 30,
            size: "2,60 Kb"
          }
        ]
      }
    });
    const r = await digitalVox.acharGravacao!(cred, {
      origin: "softphone",
      destination: "5517996633794",
      createdAt: new Date("2026-09-29T22:16:21Z")
    });
    expect(r).toEqual({ ref: "85808", durationSec: 3 });
  });
});
