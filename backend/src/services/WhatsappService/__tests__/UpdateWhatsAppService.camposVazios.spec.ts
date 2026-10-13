/*
 * O Select do funil manda "" para dizer "funil padrão da empresa", e
 * `Whatsapps.pipelineId` é INTEGER. Sem converter, o Postgres recusa a
 * gravação INTEIRA com `invalid input syntax for type integer: ""` (22P02) —
 * não só o campo do funil.
 *
 * Isto não é hipótese: em 2026-08-27, 20 das 21 conexões estavam com o funil
 * nulo, então o "" saía em toda edição e nenhuma delas conseguia ser salva. O
 * relato foi "erro ao salvar uma integração na conexão", porque a integração
 * era a única coisa que a pessoa tinha mexido — e, junto do funil, a única a
 * entrar no SET.
 *
 * O que estes testes protegem é a fronteira: string vazia vira NULL nos campos
 * que são inteiro, `undefined` continua fora do update (senão a tela que não
 * conhece um campo apagaria o que está gravado), e campo de TEXTO continua
 * aceitando "" — lá o vazio é o valor que a pessoa quis.
 */
// config/auth aborta na carga sem JWT_SECRET (chega aqui via MessengerConnectService).
jest.mock("../../../config/auth", () => ({
  __esModule: true,
  default: { secret: "segredo-de-teste", refreshSecret: "refresh-de-teste", expiresIn: "15m", refreshExpiresIn: "7d" }
}));

jest.mock("../ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../AssociateWhatsappQueue", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));
jest.mock("../../InstagramServices/InstagramConnectService", () => ({
  __esModule: true,
  ResgatarConexaoPendente: jest.fn(async () => null)
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(async () => null) }
}));

import UpdateWhatsAppService from "../UpdateWhatsAppService";
import ShowWhatsAppService from "../ShowWhatsAppService";

const mostrar = ShowWhatsAppService as unknown as jest.Mock;

const conexao = () => ({
  id: 38,
  update: jest.fn(async () => undefined) as jest.Mock
});

const salvar = async (dados: any) => {
  const whatsapp = conexao();
  mostrar.mockResolvedValue(whatsapp);

  await UpdateWhatsAppService({
    whatsappData: { name: "Assistência", ...dados },
    whatsappId: "38",
    companyId: 28
  });

  return whatsapp.update.mock.calls[0][0] as any;
};

describe("UpdateWhatsAppService — string vazia nos campos inteiros", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('grava NULL quando o funil vem como "" (o defeito de 2026-08-27)', async () => {
    const gravado = await salvar({ pipelineId: "", integrationId: 24 });

    expect(gravado.pipelineId).toBeNull();
    // A integração escolhida continua chegando inteira: ela nunca foi o
    // problema, só a companheira de SET.
    expect(gravado.integrationId).toBe(24);
  });

  it("não toca no funil quando o campo não vem", async () => {
    const gravado = await salvar({ integrationId: 24 });

    expect("pipelineId" in gravado).toBe(false);
  });

  it("respeita o funil escolhido", async () => {
    const gravado = await salvar({ pipelineId: 3 });

    expect(gravado.pipelineId).toBe(3);
  });

  it('converte "" nos outros campos que são inteiro no banco', async () => {
    const gravado = await salvar({
      promptId: "",
      integrationId: "",
      transferQueueId: "",
      timeToTransfer: "",
      maxUseBotQueues: "",
      timeUseBotQueues: "",
      expiresTicket: ""
    });

    expect(gravado.promptId).toBeNull();
    expect(gravado.integrationId).toBeNull();
    expect(gravado.transferQueueId).toBeNull();
    expect(gravado.timeToTransfer).toBeNull();
    expect(gravado.maxUseBotQueues).toBeNull();
    expect(gravado.timeUseBotQueues).toBeNull();
    expect(gravado.expiresTicket).toBeNull();
  });

  it('NÃO mexe em campo de texto vazio — ali o "" é o valor', async () => {
    const gravado = await salvar({
      greetingMessage: "",
      complationMessage: "",
      expiresInactiveMessage: ""
    });

    expect(gravado.greetingMessage).toBe("");
    expect(gravado.complationMessage).toBe("");
    expect(gravado.expiresInactiveMessage).toBe("");
  });
});
