/*
 * A reação vira um selo colado na mensagem, não um balão solto.
 *
 * O que estes testes protegem, e não é detalhe: o retorno `true` para uma
 * reação cuja mensagem original NÃO foi encontrada. É ele que impede o balão
 * solto — devolver `false` ali faria o webhook seguir e gravar
 * "Reagiu com 👍" no meio da conversa, que é exatamente o defeito medido em
 * produção (504 mensagens em 17 empresas desde 20/08).
 */

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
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

jest.mock("../../../libs/socket", () => ({
  getIO: jest.fn()
}));

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import AplicarReacao, { ehReacao } from "../AplicarReacao";
import Message from "../../../models/Message";
import MessageReaction from "../../../models/MessageReaction";
import { getIO } from "../../../libs/socket";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 23;
const WAMID = "wamid.ORIGINAL";

/** Captura o payload do emit — é nele que a tela lê o estado final. */
const capturarEmit = () => {
  const emit = jest.fn();
  mock(getIO).mockReturnValue({ to: jest.fn(() => ({ emit })) });
  return emit;
};

const mensagemOriginal = () => ({
  id: WAMID,
  ticketId: 77,
  setDataValue: jest.fn()
});

const reacao = (emoji: string, messageId = WAMID) => ({
  type: "reaction",
  reaction: { message_id: messageId, emoji }
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(MessageReaction.findOne).mockResolvedValue(null);
  mock(MessageReaction.findAll).mockResolvedValue([]);
  capturarEmit();
});

describe("o que é reação", () => {
  it("reconhece só o tipo reaction", () => {
    expect(ehReacao("reaction")).toBe(true);
    expect(ehReacao("text")).toBe(false);
    expect(ehReacao("revoke")).toBe(false);
    expect(ehReacao(undefined)).toBe(false);
  });

  it("payload que não é reação passa adiante (false)", async () => {
    const seguiu = await AplicarReacao({
      msg: { type: "text", text: { body: "oi" } },
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(seguiu).toBe(false);
    expect(Message.findByPk).not.toHaveBeenCalled();
  });
});

describe("colar a reação na mensagem", () => {
  it("grava a reação do CLIENTE como fromMe false", async () => {
    mock(Message.findByPk).mockResolvedValue(mensagemOriginal());

    await AplicarReacao({
      msg: reacao("👍"),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(MessageReaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        messageId: WAMID,
        companyId: EMPRESA,
        emoji: "👍",
        fromMe: false
      })
    );
  });

  /*
   * O eco é a LOJA reagindo pelo celular. É esta bandeira que decide de que
   * lado a bolha aparece e que compõe a chave única — sem ela, a reação do
   * cliente sobrescreveria a nossa na mesma mensagem.
   */
  it("grava a reação do ECO como fromMe true", async () => {
    mock(Message.findByPk).mockResolvedValue(mensagemOriginal());

    await AplicarReacao({ msg: reacao("❤️"), companyId: EMPRESA, origem: "eco" });

    expect(MessageReaction.create).toHaveBeenCalledWith(
      expect.objectContaining({ emoji: "❤️", fromMe: true })
    );
  });

  /*
   * Reagir de novo TROCA o emoji — é o comportamento do WhatsApp. Empilhar
   * deixaria a mensagem com dois polegares do mesmo lado.
   */
  it("reagir de novo troca o emoji, não empilha", async () => {
    const existente = { emoji: "👍", update: jest.fn() };
    mock(Message.findByPk).mockResolvedValue(mensagemOriginal());
    mock(MessageReaction.findOne).mockResolvedValue(existente);

    await AplicarReacao({
      msg: reacao("😂"),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(existente.update).toHaveBeenCalledWith({ emoji: "😂" });
    expect(MessageReaction.create).not.toHaveBeenCalled();
  });

  /*
   * A Meta manda o MESMO tipo para pôr e para tirar; o que muda é o emoji vir
   * vazio. Sem tratar, tirar a reação gravaria um emoji em branco e a tela
   * mostraria uma bolha vazia colada na mensagem — pior do que nada.
   */
  it("emoji vazio REMOVE a reação", async () => {
    mock(Message.findByPk).mockResolvedValue(mensagemOriginal());

    await AplicarReacao({ msg: reacao(""), companyId: EMPRESA, origem: "recebida" });

    expect(MessageReaction.destroy).toHaveBeenCalledWith({
      where: { messageId: WAMID, fromMe: false }
    });
    expect(MessageReaction.create).not.toHaveBeenCalled();
  });
});

describe("a mensagem original não foi encontrada", () => {
  /*
   * O TESTE QUE IMPEDE O BALÃO SOLTO. `false` aqui faria o webhook seguir e
   * gravar "Reagiu com 👍" como mensagem — o defeito que este serviço veio
   * remover. Mensagem desconhecida é caso NORMAL: pode ser anterior à conexão
   * ou ter se perdido numa falha de download.
   */
  it("devolve true mesmo assim, e não grava nada", async () => {
    mock(Message.findByPk).mockResolvedValue(null);

    const tratou = await AplicarReacao({
      msg: reacao("👍", "wamid.QUE_NAO_EXISTE"),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(tratou).toBe(true);
    expect(MessageReaction.create).not.toHaveBeenCalled();
    expect(MessageReaction.destroy).not.toHaveBeenCalled();
  });

  it("reação sem message_id também não vira mensagem", async () => {
    const tratou = await AplicarReacao({
      msg: { type: "reaction", reaction: { emoji: "👍" } },
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(tratou).toBe(true);
    expect(Message.findByPk).not.toHaveBeenCalled();
  });
});

describe("o aviso para a tela", () => {
  /*
   * `update`, nunca `create`: a mensagem não é nova, e `create` duplicaria o
   * balão para quem estivesse com a conversa aberta.
   */
  it("emite update na sala do ticket, com o estado FINAL das reações", async () => {
    const emit = capturarEmit();
    const original = mensagemOriginal();
    mock(Message.findByPk).mockResolvedValue(original);
    mock(MessageReaction.findAll).mockResolvedValue([
      { id: 1, emoji: "👍", fromMe: false }
    ]);

    await AplicarReacao({
      msg: reacao("👍"),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(original.setDataValue).toHaveBeenCalledWith("reactions", [
      { id: 1, emoji: "👍", fromMe: false }
    ]);
    expect(emit).toHaveBeenCalledWith(
      `company-${EMPRESA}-appMessage`,
      expect.objectContaining({ action: "update" })
    );
  });

  /*
   * `getIO()` não existe em script de linha de comando, e um erro ao AVISAR
   * não pode desfazer a reação já gravada — mesma regra do registrador da
   * linha do tempo.
   */
  it("falha de socket não desfaz a gravação", async () => {
    mock(Message.findByPk).mockResolvedValue(mensagemOriginal());
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    const tratou = await AplicarReacao({
      msg: reacao("👍"),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(tratou).toBe(true);
    expect(MessageReaction.create).toHaveBeenCalled();
  });
});
