jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), create: jest.fn() }
}));
jest.mock("../HandleOfficialWebhook", () => ({
  __esModule: true,
  downloadAndStoreMedia: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import GravarMensagemDoHistorico, {
  interpretarMensagem,
  MIDIA_NAO_SINCRONIZADA
} from "../GravarMensagemDoHistorico";
import Message from "../../../models/Message";
import { downloadAndStoreMedia } from "../HandleOfficialWebhook";

const mock = (fn: any) => fn as jest.Mock;

const TELEFONE_DA_EMPRESA = "5511999990000";
const TELEFONE_DO_CLIENTE = "5511888887777";

const base = {
  ticket: { id: 70 } as any,
  contact: { id: 12 } as any,
  whatsapp: { id: 3 } as any,
  companyId: 5,
  telefoneDaEmpresa: TELEFONE_DA_EMPRESA
};

const texto = (extra: any = {}) => ({
  id: "wamid.ABC",
  from: TELEFONE_DO_CLIENTE,
  timestamp: "1739230955",
  type: "text",
  text: { body: "bom dia" },
  ...extra
});

const gravou = () => mock(Message.create).mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  mock(Message.findByPk).mockResolvedValue(null);
  mock(Message.create).mockResolvedValue({});
  mock(downloadAndStoreMedia).mockResolvedValue("arquivo.jpeg");
});

describe("o que não pode acontecer com mensagem que já existe", () => {
  it("id repetido é pulado, e NUNCA sobrescrito", async () => {
    /*
     * O histórico cobre os últimos dias, que já estão no banco. Um upsert
     * sobrescreveria `ack` e `origin` de mensagem real pelo status histórico —
     * um envio que falhou voltaria a parecer entregue.
     */
    mock(Message.findByPk).mockResolvedValue({ id: "wamid.ABC" });

    const r = await GravarMensagemDoHistorico({ ...base, msg: texto() });

    expect(r).toBe(false);
    expect(mock(Message.create)).not.toHaveBeenCalled();
  });
});

describe("quem enviou", () => {
  it("mensagem vinda do número da empresa é fromMe", async () => {
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ from: TELEFONE_DA_EMPRESA })
    });

    expect(gravou().fromMe).toBe(true);
  });

  it("compara só os dígitos — formatação da Meta não decide autoria", async () => {
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ from: `+${TELEFONE_DA_EMPRESA}` })
    });

    expect(gravou().fromMe).toBe(true);
  });

  it("enviada pelo histórico é marcada como digitada no celular", async () => {
    /*
     * É a única autoria que se pode afirmar: essas mensagens saíram do app do
     * WhatsApp Business, não do CRM.
     */
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ from: TELEFONE_DA_EMPRESA })
    });

    expect(gravou().origin).toBe("phone");
  });

  it("recebida não leva autoria — quem escreveu foi o cliente", async () => {
    await GravarMensagemDoHistorico({ ...base, msg: texto() });

    expect(gravou().origin).toBeUndefined();
    expect(gravou().fromMe).toBe(false);
  });
});

describe("a data é a do histórico, não a de agora", () => {
  it("createdAt vem do timestamp da mensagem", async () => {
    /*
     * O ListMessagesService ordena por createdAt. Gravando com a data de hoje,
     * seis meses de conversa apareceriam como se tivessem acontecido agora.
     */
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ timestamp: "1739230955" })
    });

    expect(gravou().createdAt).toEqual(new Date(1739230955 * 1000));
    expect(gravou().updatedAt).toEqual(new Date(1739230955 * 1000));
  });

  it("nasce lida — histórico não acende contador de pendência", async () => {
    await GravarMensagemDoHistorico({ ...base, msg: texto() });

    expect(gravou().read).toBe(true);
  });
});

describe("ack pela mesma escala do sistema", () => {
  it.each([
    ["READ", 4],
    ["PLAYED", 4],
    ["DELIVERED", 3],
    ["SENT", 2],
    ["PENDING", 1],
    ["ERROR", 0]
  ])("history_context %s vira ack %i", async (status, esperado) => {
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({
        from: TELEFONE_DA_EMPRESA,
        history_context: { status }
      })
    });

    expect(gravou().ack).toBe(esperado);
  });
});

describe("mídia", () => {
  it("media_placeholder é gravado como tal, não como balão vazio", async () => {
    const r = await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ type: MIDIA_NAO_SINCRONIZADA, text: undefined })
    });

    expect(r).toBe(true);
    expect(gravou().mediaType).toBe(MIDIA_NAO_SINCRONIZADA);
    expect(mock(downloadAndStoreMedia)).not.toHaveBeenCalled();
  });

  it("mídia recente é baixada e vira arquivo", async () => {
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({
        type: "image",
        text: undefined,
        image: { id: "media-1", caption: "a tela quebrada" }
      })
    });

    expect(gravou().mediaUrl).toBe("arquivo.jpeg");
    expect(gravou().mediaType).toBe("image");
    expect(gravou().body).toBe("a tela quebrada");
  });

  it("download que falha vira placeholder, não mensagem em branco", async () => {
    mock(downloadAndStoreMedia).mockResolvedValue(null);

    const r = await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ type: "image", text: undefined, image: { id: "media-1" } })
    });

    expect(r).toBe(true);
    expect(gravou().mediaType).toBe(MIDIA_NAO_SINCRONIZADA);
    expect(gravou().mediaUrl).toBeUndefined();
  });

  it("figurinha é imagem, como no webhook normal", async () => {
    await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ type: "sticker", text: undefined, sticker: { id: "s1" } })
    });

    expect(gravou().mediaType).toBe("image");
  });
});

describe("o que não vira mensagem", () => {
  it("tipo desconhecido sem corpo e sem mídia é descartado", async () => {
    const r = await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ type: "reaction", text: undefined })
    });

    expect(r).toBe(false);
    expect(mock(Message.create)).not.toHaveBeenCalled();
  });

  it("mensagem sem id é descartada", async () => {
    const r = await GravarMensagemDoHistorico({
      ...base,
      msg: texto({ id: undefined })
    });

    expect(r).toBe(false);
  });
});

describe("interpretarMensagem", () => {
  it("localização vira link do mapa", () => {
    const r = interpretarMensagem({
      id: "x",
      from: "1",
      timestamp: "1",
      type: "location",
      location: { latitude: -23.5, longitude: -46.6 }
    } as any);

    expect(r.body).toContain("-23.5,-46.6");
  });

  it("resposta de botão vira o título escolhido", () => {
    const r = interpretarMensagem({
      id: "x",
      from: "1",
      timestamp: "1",
      type: "interactive",
      interactive: { button_reply: { title: "Sim" } }
    } as any);

    expect(r.body).toBe("Sim");
  });
});
