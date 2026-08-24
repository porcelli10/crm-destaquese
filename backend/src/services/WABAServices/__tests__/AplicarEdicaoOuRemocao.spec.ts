/*
 * O cliente editou ou apagou uma mensagem.
 *
 * O que estes testes protegem, e por que não é detalhe: o retorno `true` para
 * um `edit`/`revoke` cuja ORIGINAL não foi encontrada. É ele que impede o
 * balão de lixo — devolver `false` ali faria o webhook seguir e gravar
 * `Mensagem de tipo "revoke" ainda não exibida pelo CRM`, que é exatamente o
 * defeito medido em produção (117 mensagens em 14 empresas).
 */

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

jest.mock("../../../libs/socket", () => ({
  getIO: jest.fn()
}));

jest.mock("../../../utils/logger", () => ({
  logger: {
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  }
}));

import AplicarEdicaoOuRemocao, {
  ehEdicaoOuRemocao
} from "../AplicarEdicaoOuRemocao";
import Message from "../../../models/Message";
import { getIO } from "../../../libs/socket";
import { logger } from "../../../utils/logger";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 23;

/** Captura o payload do emit — é nele que mora a diferença. */
let emitido: any[];

const original = (over: any = {}) => ({
  id: "wamid.ORIGINAL",
  ticketId: 4242,
  body: "texto velho",
  isDeleted: false,
  isEdited: false,
  update: jest.fn().mockResolvedValue(undefined),
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  emitido = [];
  mock(getIO).mockReturnValue({
    to: () => ({
      emit: (evento: string, payload: any) => emitido.push({ evento, payload })
    })
  });
});

const edicao = (texto = "ok") => ({
  from: "5519984189262",
  id: "wamid.NOVA",
  type: "edit",
  edit: {
    original_message_id: "wamid.ORIGINAL",
    message: { type: "text", text: { body: texto } }
  }
});

const remocao = () => ({
  from: "5519981360640",
  id: "wamid.NOVA",
  type: "revoke",
  revoke: { original_message_id: "wamid.ORIGINAL" }
});

describe("o que é alteração e o que não é", () => {
  it("reconhece edit e revoke", () => {
    expect(ehEdicaoOuRemocao("edit")).toBe(true);
    expect(ehEdicaoOuRemocao("revoke")).toBe(true);
  });

  it("não confunde com mensagem comum", () => {
    ["text", "image", "audio", "unsupported", "reaction", undefined].forEach(
      t => expect(ehEdicaoOuRemocao(t)).toBe(false)
    );
  });

  it("mensagem comum devolve false — quem chamou tem de seguir e gravar", async () => {
    const r = await AplicarEdicaoOuRemocao({
      msg: { type: "text", text: { body: "oi" } },
      companyId: EMPRESA,
      origem: "recebida"
    });
    expect(r).toBe(false);
    expect(mock(Message.findByPk)).not.toHaveBeenCalled();
  });
});

describe("apagar (revoke)", () => {
  it("marca a original como apagada", async () => {
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);

    const r = await AplicarEdicaoOuRemocao({
      msg: remocao(),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(r).toBe(true);
    expect(orig.update).toHaveBeenCalledWith({ isDeleted: true });
  });

  it("NÃO reescreve o corpo — a mensagem apagada continua legível no histórico", async () => {
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);
    await AplicarEdicaoOuRemocao({
      msg: remocao(),
      companyId: EMPRESA,
      origem: "recebida"
    });
    expect(orig.update.mock.calls[0][0]).not.toHaveProperty("body");
  });
});

describe("editar (edit)", () => {
  it("troca o corpo pelo texto NOVO e marca como editada", async () => {
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);

    await AplicarEdicaoOuRemocao({
      msg: edicao("TV TCL"),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(orig.update).toHaveBeenCalledWith({
      body: "TV TCL",
      isEdited: true
    });
  });

  it("o corpo sai do parser de sempre, não de um segundo caminho", async () => {
    // Uma edição com legenda de imagem passa pelo mesmo `parseIncomingMessage`
    // que a mensagem recebida — com uma régua própria aqui, os dois lados
    // mostrariam textos diferentes para a mesma mensagem.
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);

    await AplicarEdicaoOuRemocao({
      msg: {
        type: "edit",
        edit: {
          original_message_id: "wamid.ORIGINAL",
          message: { type: "image", image: { caption: "a nota fiscal" } }
        }
      },
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(orig.update.mock.calls[0][0].body).toBe("a nota fiscal");
  });

  it("aceita o corpo mandado direto em payload, sem `message`", async () => {
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);

    await AplicarEdicaoOuRemocao({
      msg: {
        type: "edit",
        edit: {
          original_message_id: "wamid.ORIGINAL",
          type: "text",
          text: { body: "12 anos" }
        }
      },
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(orig.update.mock.calls[0][0].body).toBe("12 anos");
  });
});

describe("a original não foi encontrada", () => {
  it("devolve TRUE — é isto que impede o balão de lixo", async () => {
    mock(Message.findByPk).mockResolvedValue(null);

    const r = await AplicarEdicaoOuRemocao({
      msg: remocao(),
      companyId: EMPRESA,
      origem: "recebida"
    });

    // `false` aqui faria o webhook seguir e gravar
    // 'Mensagem de tipo "revoke" ainda não exibida pelo CRM'.
    expect(r).toBe(true);
    expect(mock(logger.warn)).toHaveBeenCalled();
    expect(emitido).toHaveLength(0);
  });

  it("sem original_message_id não consulta o banco e não quebra", async () => {
    const r = await AplicarEdicaoOuRemocao({
      msg: { type: "revoke", revoke: {} },
      companyId: EMPRESA,
      origem: "recebida"
    });
    expect(r).toBe(true);
    expect(mock(Message.findByPk)).not.toHaveBeenCalled();
  });
});

describe("o aviso para a tela", () => {
  it("é update na sala do TICKET, nunca create", async () => {
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);

    await AplicarEdicaoOuRemocao({
      msg: edicao(),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(emitido).toHaveLength(1);
    expect(emitido[0].evento).toBe(`company-${EMPRESA}-appMessage`);
    // `create` duplicaria o balão na tela de quem estivesse com a conversa
    // aberta: a mensagem não é nova.
    expect(emitido[0].payload.action).toBe("update");
  });

  it("socket fora do ar NÃO desfaz a gravação", async () => {
    // Script de linha de comando não tem `getIO` inicializado, e um erro ao
    // AVISAR não pode desfazer o que já foi gravado.
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    const r = await AplicarEdicaoOuRemocao({
      msg: remocao(),
      companyId: EMPRESA,
      origem: "recebida"
    });

    expect(r).toBe(true);
    expect(orig.update).toHaveBeenCalled();
    expect(mock(logger.warn)).toHaveBeenCalled();
  });
});

describe("os dois caminhos, uma implementação", () => {
  it("o eco da loja e a mensagem do cliente produzem o MESMO efeito", async () => {
    const doCliente = original();
    mock(Message.findByPk).mockResolvedValue(doCliente);
    await AplicarEdicaoOuRemocao({
      msg: remocao(),
      companyId: EMPRESA,
      origem: "recebida"
    });

    const doEco = original();
    mock(Message.findByPk).mockResolvedValue(doEco);
    await AplicarEdicaoOuRemocao({
      msg: remocao(),
      companyId: EMPRESA,
      origem: "eco"
    });

    expect(doEco.update.mock.calls[0][0]).toEqual(
      doCliente.update.mock.calls[0][0]
    );
  });

  it("a origem entra só no LOG, e não muda o que é gravado", async () => {
    const orig = original();
    mock(Message.findByPk).mockResolvedValue(orig);
    await AplicarEdicaoOuRemocao({
      msg: edicao("ok"),
      companyId: EMPRESA,
      origem: "eco"
    });
    expect(String(mock(logger.info).mock.calls[0][0])).toContain("eco");
  });
});
