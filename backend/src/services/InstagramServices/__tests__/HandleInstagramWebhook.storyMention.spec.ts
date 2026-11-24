/*
 * Menção em story do Instagram (cliente reposta o story da loja marcando-a).
 *
 * Levantado em 2026-11-24 (Py Play, sorteio no Instagram): a menção chegava
 * como "image" com corpo vazio, o arquivo era vídeo, o agente de IA não lia a
 * mídia e respondia "Estou com um probleminha para ver o seu vídeo…" a quem só
 * participou do sorteio. 36 menções em 8 clientes em 14 dias.
 */
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WABAServices/DispatchOfficialIntegration", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/AcceptTicketFromPhoneReply", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../LeadOriginServices/DetectarOrigemDoLeadService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../LeadOriginServices/MarcarLeadOrganicoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock(
  "../../TicketDistributionServices/DistribuirAtendimentoService",
  () => ({ __esModule: true, default: jest.fn() })
);
jest.mock("../instagramApi", () => ({
  __esModule: true,
  fetchInstagramProfile: jest.fn()
}));
jest.mock("../../../helpers/isSafePublicUrl", () => ({
  __esModule: true,
  default: () => true
}));
jest.mock("../../../helpers/retentativaDeRede", () => ({
  __esModule: true,
  comRetentativaDeRede: (fn: any) => fn()
}));


import {
  parseIncomingMessage,
  mediaTypeDoArquivo,
  CORPO_MENCAO_STORY
} from "../HandleInstagramWebhook";

const URL = "https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=1";

describe("menção em story", () => {
  it("sem texto → corpo é o marcador que o agente ignora, e a mídia continua", () => {
    const r = parseIncomingMessage({ attachments: [{ type: "story_mention", payload: { url: URL } }] });
    expect(r.body).toBe(CORPO_MENCAO_STORY);
    expect(r.body).toBe("Menção em story");
    expect(r.media?.url).toBe(URL);
  });

  it("com texto → o texto do cliente vale, sem marcador", () => {
    const r = parseIncomingMessage({
      text: "quero participar!",
      attachments: [{ type: "story_mention", payload: { url: URL } }]
    });
    expect(r.body).toBe("quero participar!");
  });

  it("foto comum sem legenda continua com corpo vazio (não vira menção)", () => {
    const r = parseIncomingMessage({ attachments: [{ type: "image", payload: { url: URL } }] });
    expect(r.body).toBe("");
    expect(r.media?.mediaType).toBe("image");
  });
});

describe("mediaTypeDoArquivo — o arquivo baixado decide foto × vídeo", () => {
  it("story que é vídeo vira video", () => {
    expect(mediaTypeDoArquivo("image", "video/mp4")).toBe("video");
  });
  it("imagem continua imagem", () => {
    expect(mediaTypeDoArquivo("image", "image/jpeg")).toBe("image");
  });
  it("mimetype desconhecido ou ausente mantém o declarado", () => {
    expect(mediaTypeDoArquivo("application", "application/octet-stream")).toBe("application");
    expect(mediaTypeDoArquivo("image")).toBe("image");
  });
});
