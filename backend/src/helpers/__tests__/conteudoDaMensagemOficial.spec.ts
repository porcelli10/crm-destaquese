jest.mock("../../utils/logger", () => ({
  __esModule: true,
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() }
}));

import parseIncomingMessage, { TEXTO_NAO_SUPORTADA_PARA_AGENTE } from "../conteudoDaMensagemOficial";
import { logger } from "../../utils/logger";

const mock = (fn: any) => fn as jest.Mock;

/*
 * Nenhum tipo pode sair do parser com corpo vazio e em silêncio.
 *
 * Medido na produção em 2026-08-19: 200 mensagens recebidas em 24h (~4,7% de
 * tudo que entra) eram gravadas sem corpo e sem mídia, em todas as 12 empresas
 * do canal oficial. Viravam balão em branco, e o `default` não logava nada —
 * por isso ninguém sabia sequer QUAL tipo era.
 */

beforeEach(() => jest.clearAllMocks());

describe("os tipos que já funcionavam", () => {
  it("texto", () => {
    expect(parseIncomingMessage({ type: "text", text: { body: "oi" } }).body).toBe(
      "oi"
    );
  });

  it("mídia devolve a legenda E a referência do arquivo", () => {
    const r = parseIncomingMessage({
      type: "image",
      image: { id: "abc", caption: "olha isto" }
    });
    expect(r.body).toBe("olha isto");
    expect(r.media).toEqual(
      expect.objectContaining({ mediaType: "image", mediaId: "abc" })
    );
  });

  it("resposta de botão interativo", () => {
    expect(
      parseIncomingMessage({
        type: "interactive",
        interactive: { button_reply: { title: "Sim" } }
      }).body
    ).toBe("Sim");
  });
});

describe("reação — o caso mais comum dos balões em branco", () => {
  it("o emoji É o conteúdo", () => {
    expect(
      parseIncomingMessage({ type: "reaction", reaction: { emoji: "👍" } }).body
    ).toBe("Reagiu com 👍");
  });

  it("emoji vazio quer dizer que a pessoa TIROU a reação", () => {
    // A Meta manda o mesmo tipo para pôr e para tirar. Escrever "reagiu com"
    // sem emoji deixaria a frase pela metade.
    expect(
      parseIncomingMessage({ type: "reaction", reaction: { emoji: "" } }).body
    ).toBe("Removeu a reação");
  });
});

describe("os outros tipos que a Cloud API manda", () => {
  it("pedido pelo catálogo vira resumo, não o payload cru", () => {
    expect(
      parseIncomingMessage({
        type: "order",
        order: { product_items: [{}, {}, {}] }
      }).body
    ).toBe("Pedido pelo catálogo com 3 itens");
  });

  it("pedido de um item só concorda em número", () => {
    expect(
      parseIncomingMessage({ type: "order", order: { product_items: [{}] } }).body
    ).toBe("Pedido pelo catálogo com 1 item");
  });

  it("aviso do sistema usa o texto da própria Meta", () => {
    expect(
      parseIncomingMessage({
        type: "system",
        system: { body: "O cliente mudou de número" }
      }).body
    ).toBe("O cliente mudou de número");
  });

  /*
   * O balão diz, em português, o que foi e o que fazer. O motivo cru da Meta
   * ("Message type is currently not supported.") não dizia nenhum dos dois e
   * fez a TecNew abrir chamado achando que era erro do CRM (03/11).
   */
  it("álbum de fotos: diz que é álbum e pede para reenviar uma a uma", () => {
    const r = parseIncomingMessage({
      type: "unsupported",
      unsupported: { type: "album", raw_type: "album" },
      errors: [{ code: 131051, error_data: { details: "Message type is currently not supported." } }]
    });
    expect(r.body).toContain("álbum de fotos");
    expect(r.body).toContain("uma a uma");
    expect(r.body).not.toContain("currently not supported");
  });

  it("tipo desconhecido (131060): pede para reenviar como mensagem comum", () => {
    const r = parseIncomingMessage({
      type: "unsupported",
      unsupported: { type: "unknown" },
      errors: [{ code: 131060, title: "This message is unavailable." }]
    });
    expect(r.body).toContain("não entrega ao CRM");
    expect(r.body).toContain("reenviar");
  });

  /*
   * O aviso é para o atendente, não para o agente de IA. Sem a bandeira o
   * webhook repassava "Peça para ele reenviar" ao robô, que respondia ao lead
   * "pode reenviar?" (2026-11-07, 775 casos em 14 dias, 52 empresas).
   */
  it("marca o aviso como do CRM, para o webhook não repassar ao agente", () => {
    expect(
      parseIncomingMessage({
        type: "unsupported",
        unsupported: { type: "unknown" },
        errors: [{ code: 131060 }]
      }).avisoDoCrm
    ).toBe(true);
    expect(
      parseIncomingMessage({ type: "coisa_nova", id: "wamid.X" }).avisoDoCrm
    ).toBe(true);
  });

  it("mensagem de verdade NÃO leva a bandeira", () => {
    expect(
      parseIncomingMessage({ type: "text", text: { body: "oi" } }).avisoDoCrm
    ).toBeUndefined();
    expect(
      parseIncomingMessage({ type: "image", image: { id: "1" } }).avisoDoCrm
    ).toBeUndefined();
  });

  it("eco da loja pelo celular: avisa que o cliente recebeu, sem pedir reenvio", () => {
    const r = parseIncomingMessage(
      { type: "unsupported", unsupported: { type: "album", raw_type: "album" } },
      { eco: true }
    );
    expect(r.body).toContain("O cliente recebeu normalmente");
    expect(r.body).not.toContain("Peça");
  });
});

describe("o tipo desconhecido NUNCA passa calado", () => {
  it("devolve texto em vez de corpo vazio", () => {
    const r = parseIncomingMessage({ type: "coisa_nova", id: "wamid.X" });

    expect(r.body).not.toBe("");
    expect(r.body).toContain("coisa_nova");
  });

  it("loga o tipo, o id e o payload — é o que torna o próximo descobrível", () => {
    parseIncomingMessage({ type: "coisa_nova", id: "wamid.X", algo: 1 });

    expect(logger.warn).toHaveBeenCalledTimes(1);
    const aviso = String(mock(logger.warn).mock.calls[0][0]);
    expect(aviso).toContain("coisa_nova");
    expect(aviso).toContain("wamid.X");
  });

  it("corta o payload — um log não pode virar despejo", () => {
    parseIncomingMessage({ type: "x", id: "1", lixo: "y".repeat(5000) });
    expect(String(mock(logger.warn).mock.calls[0][0]).length).toBeLessThan(900);
  });

  /*
   * "unsupported" TAMBÉM tem de logar o payload.
   *
   * Era o único ponto cego que sobrava: medido em 2026-08-24, 166 destas em 15
   * empresas desde 20/08, e a frase que a Meta devolve ("Message type is
   * currently not supported") não diz o tipo. Sem o log não há como descobrir o
   * que o cliente mandou — foi exatamente o log do `default` que permitiu
   * diagnosticar o `edit` e o `revoke`.
   */
  it('"unsupported" loga o payload, e não só devolve a frase', () => {
    const r = parseIncomingMessage({
      type: "unsupported",
      id: "wamid.Z",
      errors: [
        { error_data: { details: "Message type is currently not supported." } }
      ]
    });

    expect(r.body).toContain("não entrega ao CRM");
    const aviso = String(mock(logger.warn).mock.calls[0][0]);
    expect(aviso).toContain("Message type is currently not supported.");
    expect(aviso).toContain("wamid.Z");
    expect(aviso).toContain("unsupported");
  });

  /*
   * O tipo e o código vêm ANTES do payload, e é para isso que este teste existe.
   *
   * Eles ficam no FIM do objeto que a Meta manda — exatamente onde o corte de
   * 600 caracteres bate. A primeira ocorrência real em produção saiu truncada
   * em `"unsupported":{"type":"unk`: o log existia e escondia justamente a
   * resposta que ele foi criado para dar.
   */
  it('"unsupported" diz o tipo e o código ANTES do payload, não dentro dele', () => {
    parseIncomingMessage({
      type: "unsupported",
      id: "wamid.Z",
      errors: [
        {
          code: 131060,
          error_data: { details: "This message is currently unavailable." }
        }
      ],
      // Enche o payload para o corte cair antes do fim, como em produção.
      lixo: "y".repeat(5000),
      unsupported: { type: "unknown", raw_type: "poll" }
    });

    const aviso = String(mock(logger.warn).mock.calls[0][0]);
    const antesDoPayload = aviso.split("Payload:")[0];
    expect(antesDoPayload).toContain("poll");
    expect(antesDoPayload).toContain("131060");
  });

  it('"unsupported" sem o bloco de tipo não inventa um', () => {
    parseIncomingMessage({ type: "unsupported", id: "wamid.Z" });
    const antesDoPayload = String(mock(logger.warn).mock.calls[0][0]).split(
      "Payload:"
    )[0];
    expect(antesDoPayload).toContain("não informado");
    expect(antesDoPayload).toContain("sem código");
  });

  it('o payload de "unsupported" também é cortado', () => {
    parseIncomingMessage({
      type: "unsupported",
      id: "1",
      lixo: "y".repeat(5000)
    });
    expect(String(mock(logger.warn).mock.calls[0][0]).length).toBeLessThan(900);
  });

  it("NENHUM tipo conhecido devolve corpo vazio", () => {
    // A regra que resume o defeito inteiro. Se alguém acrescentar um `case`
    // que devolve "", este teste avisa antes de virar balão em branco.
    const casos = [
      { type: "text", text: { body: "a" } },
      { type: "button", button: { text: "b" } },
      { type: "interactive", interactive: { list_reply: { title: "c" } } },
      { type: "location", location: { latitude: 1, longitude: 2 } },
      { type: "contacts", contacts: [{ name: {} }] },
      { type: "reaction", reaction: { emoji: "❤️" } },
      { type: "order", order: { product_items: [] } },
      { type: "system", system: {} },
      { type: "unsupported", errors: [] }
    ];

    casos.forEach(msg => {
      const r = parseIncomingMessage(msg);
      expect({ tipo: msg.type, vazio: r.body === "" }).toEqual({
        tipo: msg.type,
        vazio: false
      });
    });
  });

  /*
   * O corpo continua sendo a URL — 1.281 mensagens em 13 empresas dependem
   * dele, e é ele que a prévia da lista, o card do Kanban, o Painel "Ao vivo"
   * e o PDF leem. O que era jogado fora (nome e endereço) vai ao lado.
   */
  describe("localização", () => {
    it("mantém a URL do Google Maps no corpo", () => {
      const r = parseIncomingMessage({
        type: "location",
        location: { latitude: -3.06335, longitude: -59.93302 }
      });

      expect(r.body).toBe("https://maps.google.com/maps?q=-3.06335,-59.93302");
    });

    it("guarda o nome e o endereço que a Meta manda", () => {
      const r = parseIncomingMessage({
        type: "location",
        location: {
          latitude: -3.06335,
          longitude: -59.93302,
          name: "IBTECH Assistência",
          address: "Av. Constantino Nery, 100 - Manaus/AM"
        }
      });

      expect(JSON.parse(r.dados as string)).toEqual({
        nome: "IBTECH Assistência",
        endereco: "Av. Constantino Nery, 100 - Manaus/AM"
      });
    });

    /*
     * Localização sem nome nem endereço é o caso normal — quem manda o "meu
     * local atual" não manda descrição. Gravar `{}` ali seria ruído numa
     * coluna que quase ninguém usa.
     */
    it("NÃO grava dados quando não há nome nem endereço", () => {
      const r = parseIncomingMessage({
        type: "location",
        location: { latitude: -3.06, longitude: -59.93 }
      });

      expect(r.dados).toBeUndefined();
    });

    it("ignora nome e endereço que vêm só com espaço", () => {
      const r = parseIncomingMessage({
        type: "location",
        location: { latitude: -3.06, longitude: -59.93, name: "  ", address: "" }
      });

      expect(r.dados).toBeUndefined();
    });
  });
});

/*
 * O agente de IA reconhece este texto pelo marcadorDeControle (repo do agente,
 * lib/whatsapp.ts): no 1º contato cumprimenta, no meio da conversa ignora.
 * Mudar o texto aqui sem mudar lá volta a deixar o lead sem resposta.
 */
describe("TEXTO_NAO_SUPORTADA_PARA_AGENTE", () => {
  it("casa o padrão que o agente reconhece como 'não suportada'", () => {
    const t = TEXTO_NAO_SUPORTADA_PARA_AGENTE.trim().toLowerCase();
    expect(/^mensagem n[ãa]o suportada pelo whatsapp business|message type is currently not supported/.test(t)).toBe(true);
  });

  it("não é o aviso 'peça para reenviar' que o modelo lia como fala do lead", () => {
    expect(TEXTO_NAO_SUPORTADA_PARA_AGENTE).not.toMatch(/reenviar|⚠️/);
  });
});
