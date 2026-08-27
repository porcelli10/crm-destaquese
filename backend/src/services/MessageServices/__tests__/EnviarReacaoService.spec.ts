/*
 * Reagir a uma mensagem PELO CRM.
 *
 * O que estes testes protegem: que nada é gravado quando a Meta recusa. Uma
 * reação que só existe do nosso lado é pior do que reação nenhuma — o
 * atendente acredita ter sinalizado alguma coisa e o cliente não viu nada.
 */

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

jest.mock("../../../models/MessageReaction", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn()
  }
}));

jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));

jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  sendOfficialReaction: jest.fn()
}));

jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import EnviarReacaoService from "../EnviarReacaoService";
import Message from "../../../models/Message";
import MessageReaction from "../../../models/MessageReaction";
import Whatsapp from "../../../models/Whatsapp";
import { sendOfficialReaction } from "../../WABAServices/whatsappOfficialApi";
import { getIO } from "../../../libs/socket";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;
const WAMID = "wamid.ALVO";

const mensagem = (id = WAMID) => ({
  id,
  ticketId: 55,
  ticket: { whatsappId: 33, contact: { number: "5511999998888" } },
  setDataValue: jest.fn()
});

const conexao = (channel = "official") => ({
  id: 33,
  channel,
  officialPhoneNumberId: "123"
});

const chamar = (emoji = "👍", id = WAMID) =>
  EnviarReacaoService({ messageId: id, companyId: EMPRESA, emoji });

beforeEach(() => {
  jest.clearAllMocks();
  mock(Message.findOne).mockResolvedValue(mensagem());
  mock(Whatsapp.findOne).mockResolvedValue(conexao());
  mock(MessageReaction.findOne).mockResolvedValue(null);
  mock(MessageReaction.findAll).mockResolvedValue([]);
  mock(sendOfficialReaction).mockResolvedValue("wamid.DA_REACAO");
  mock(getIO).mockReturnValue({ to: jest.fn(() => ({ emit: jest.fn() })) });
});

describe("o caminho feliz", () => {
  it("manda para a Meta e grava com fromMe true", async () => {
    await chamar("👍");

    expect(sendOfficialReaction).toHaveBeenCalledWith(
      expect.objectContaining({ messageWamid: WAMID, emoji: "👍" })
    );
    expect(MessageReaction.create).toHaveBeenCalledWith(
      expect.objectContaining({ emoji: "👍", fromMe: true, companyId: EMPRESA })
    );
  });

  /*
   * Emoji vazio REMOVE — a mesma modelagem da Meta, e a mesma que chega pelo
   * webhook. Um segundo verbo aqui inventaria uma distinção que o WhatsApp
   * não faz.
   */
  it("emoji vazio remove a reação, dos dois lados", async () => {
    await chamar("");

    expect(sendOfficialReaction).toHaveBeenCalledWith(
      expect.objectContaining({ emoji: "" })
    );
    expect(MessageReaction.destroy).toHaveBeenCalledWith({
      where: { messageId: WAMID, fromMe: true }
    });
    expect(MessageReaction.create).not.toHaveBeenCalled();
  });

  it("reagir de novo troca o emoji da NOSSA reação", async () => {
    const atual = { emoji: "👍", update: jest.fn() };
    mock(MessageReaction.findOne).mockResolvedValue(atual);

    await chamar("😂");

    expect(atual.update).toHaveBeenCalledWith({ emoji: "😂" });
    expect(MessageReaction.create).not.toHaveBeenCalled();
  });
});

describe("nada é gravado quando o envio falha", () => {
  /*
   * O TESTE QUE JUSTIFICA A ORDEM. Gravar antes mostraria o selo na tela do
   * atendente com o cliente sem ver nada — e a causa mais comum de recusa é a
   * janela de 24h, que acontece todo dia.
   */
  it("a Meta recusa e a linha NÃO é criada", async () => {
    mock(sendOfficialReaction).mockRejectedValue({
      response: { data: { error: { code: 131047, message: "Re-engagement" } } }
    });

    const erro = await chamar("👍").catch(e => e);

    expect(erro).toBeTruthy();
    expect(MessageReaction.create).not.toHaveBeenCalled();
    expect(MessageReaction.destroy).not.toHaveBeenCalled();
  });

  it("o motivo da Meta chega traduzido, não como erro genérico", async () => {
    mock(sendOfficialReaction).mockRejectedValue({
      response: { data: { error: { code: 131047, message: "Re-engagement" } } }
    });

    const erro: any = await chamar("👍").catch(e => e);

    // A frase da janela de 24h, e não "ERR_SENDING_WAPP_MSG" — que mandaria o
    // atendente olhar a página de conexões, o lugar errado.
    expect(String(erro.message)).not.toBe("ERR_SENDING_WAPP_MSG");
    expect(String(erro.message).length).toBeGreaterThan(10);
  });
});

describe("as guardas", () => {
  /*
   * Reagir é endpoint próprio da Cloud API. Fingir que funciona nos outros
   * canais faria o atendente clicar, ver o selo, e o cliente não receber nada.
   */
  it("recusa canal que não é o oficial", async () => {
    mock(Whatsapp.findOne).mockResolvedValue(conexao("uazapi"));

    const erro: any = await chamar("👍").catch(e => e);

    expect(erro.message).toBe("ERR_REACTION_CHANNEL_NOT_SUPPORTED");
    expect(sendOfficialReaction).not.toHaveBeenCalled();
  });

  /*
   * Histórico importado tem id sintético e a Meta recusaria. Só na empresa 9
   * são 426 mil mensagens nessa condição.
   */
  it("recusa mensagem sem wamid (importada)", async () => {
    mock(Message.findOne).mockResolvedValue(mensagem("3AE6732BDD5C9FEA970B"));

    const erro: any = await chamar("👍", "3AE6732BDD5C9FEA970B").catch(e => e);

    expect(erro.message).toBe("ERR_REACTION_MESSAGE_NOT_ELIGIBLE");
    expect(sendOfficialReaction).not.toHaveBeenCalled();
  });

  /*
   * O `companyId` entra na BUSCA, não numa conferência depois: sem isso um id
   * solto deixaria alguém reagir dentro da conversa de outro cliente do CRM.
   */
  it("procura a mensagem já escopada na empresa", async () => {
    await chamar("👍");

    expect(Message.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: WAMID, companyId: EMPRESA }
      })
    );
  });

  it("mensagem inexistente é 404", async () => {
    mock(Message.findOne).mockResolvedValue(null);

    const erro: any = await chamar("👍").catch(e => e);

    expect(erro.message).toBe("ERR_MESSAGE_NOT_FOUND");
  });
});

describe("o aviso para a tela", () => {
  /*
   * Falha de socket não pode desfazer o que o cliente JÁ recebeu.
   */
  it("sem socket, a reação continua enviada e gravada", async () => {
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    await chamar("👍");

    expect(sendOfficialReaction).toHaveBeenCalled();
    expect(MessageReaction.create).toHaveBeenCalled();
  });
});
