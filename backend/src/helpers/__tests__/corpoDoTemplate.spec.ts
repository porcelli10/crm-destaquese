import {
  acharModelo,
  corpoDoModelo,
  corpoDoTemplateEnviado,
  parametrosDoCorpo,
  preencherCorpo
} from "../corpoDoTemplate";

/**
 * Os três primeiros modelos são os REAIS da Jacell (empresa 7), copiados da
 * resposta da Graph API em 2026-08-20 — são eles que as automações do Kanban
 * disparam e que apareciam como `[Template enviado: ...]` na conversa.
 */
const AVALIACAO_GOOGLE = {
  name: "avaliacao_google",
  language: "pt_BR",
  status: "APPROVED",
  components: [
    {
      type: "BODY",
      text:
        "Olá, 😊 \nSeu atendimento referente ao seu aparelho foi finalizado!\n\n" +
        "Para concluirmos o registro interno de qualidade do serviço, você pode " +
        "confirmar sua experiência pelo link abaixo:\n\n" +
        "https://maps.app.goo.gl/haT8AWXyGqwardMZ9\n\nObrigado."
    }
  ]
};

const PRONTO_RETIRADA = {
  name: "pronto_retirada",
  language: "pt_BR",
  status: "APPROVED",
  components: [
    { type: "HEADER", format: "TEXT", text: "Jacell" },
    { type: "BODY", text: "Olá, ✅\n\nSeu aparelho já está pronto para retirada." },
    { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Ok" }] }
  ]
};

const COM_VARIAVEL = {
  name: "envio_orcamento_reparo",
  language: "pt_BR",
  status: "APPROVED",
  components: [
    { type: "BODY", text: "Olá {{1}}, o orçamento do {{2}} ficou em R$ {{3}}." }
  ]
};

const LISTA = [AVALIACAO_GOOGLE, PRONTO_RETIRADA, COM_VARIAVEL];

describe("acharModelo", () => {
  it("acha pelo nome e idioma", () => {
    expect(acharModelo(LISTA, "avaliacao_google", "pt_BR")).toBe(AVALIACAO_GOOGLE);
  });

  it("trata pt-BR e pt_BR como o mesmo idioma", () => {
    expect(acharModelo(LISTA, "avaliacao_google", "pt-BR")).toBe(AVALIACAO_GOOGLE);
    expect(acharModelo(LISTA, "avaliacao_google", "PT_br")).toBe(AVALIACAO_GOOGLE);
  });

  it("aceita o nome mesmo com o idioma divergente — o corpo está ali", () => {
    expect(acharModelo(LISTA, "avaliacao_google", "en_US")).toBe(AVALIACAO_GOOGLE);
  });

  it("prefere o idioma pedido quando o mesmo nome existe em dois", () => {
    const emIngles = { ...AVALIACAO_GOOGLE, language: "en_US", components: [] };
    const acha = acharModelo([emIngles, AVALIACAO_GOOGLE], "avaliacao_google", "pt_BR");
    expect(acha).toBe(AVALIACAO_GOOGLE);
  });

  it("devolve undefined para nome que não existe, lista vazia ou indefinida", () => {
    expect(acharModelo(LISTA, "nao_existe", "pt_BR")).toBeUndefined();
    expect(acharModelo([], "avaliacao_google", "pt_BR")).toBeUndefined();
    expect(acharModelo(undefined, "avaliacao_google", "pt_BR")).toBeUndefined();
  });
});

describe("corpoDoModelo", () => {
  it("pega só o BODY, ignorando HEADER e BUTTONS", () => {
    expect(corpoDoModelo(PRONTO_RETIRADA)).toBe(
      "Olá, ✅\n\nSeu aparelho já está pronto para retirada."
    );
  });

  it("devolve undefined quando não há BODY", () => {
    expect(corpoDoModelo({ name: "x", components: [{ type: "BUTTONS" }] })).toBeUndefined();
    expect(corpoDoModelo({ name: "x" })).toBeUndefined();
    expect(corpoDoModelo(undefined)).toBeUndefined();
  });

  it("aceita o type em minúsculas — o Hub normaliza diferente da Meta", () => {
    expect(corpoDoModelo({ name: "x", components: [{ type: "body", text: "oi" }] })).toBe("oi");
  });
});

describe("parametrosDoCorpo", () => {
  it("lê os valores na ordem do array, que é a ordem que a Meta casa", () => {
    expect(
      parametrosDoCorpo([
        {
          type: "body",
          parameters: [
            { type: "text", text: "Ana" },
            { type: "text", text: "iPhone 13" }
          ]
        }
      ])
    ).toEqual(["Ana", "iPhone 13"]);
  });

  it("devolve lista vazia sem components — o caso da automação do Kanban", () => {
    expect(parametrosDoCorpo(undefined)).toEqual([]);
    expect(parametrosDoCorpo([])).toEqual([]);
  });
});

describe("preencherCorpo", () => {
  it("troca os {{n}} pelos valores enviados", () => {
    const corpo = preencherCorpo(corpoDoModelo(COM_VARIAVEL) as string, [
      {
        type: "body",
        parameters: [
          { type: "text", text: "Ana" },
          { type: "text", text: "iPhone 13" },
          { type: "text", text: "450,00" }
        ]
      }
    ]);
    expect(corpo).toBe("Olá Ana, o orçamento do iPhone 13 ficou em R$ 450,00.");
  });

  it("deixa o marcador quando falta valor — frase pela metade não pode parecer pronta", () => {
    const corpo = preencherCorpo("Olá {{1}}, o {{2}} está pronto.", [
      { type: "body", parameters: [{ type: "text", text: "Ana" }] }
    ]);
    expect(corpo).toBe("Olá Ana, o {{2}} está pronto.");
  });

  it("não mexe no texto sem variável", () => {
    const texto = corpoDoModelo(AVALIACAO_GOOGLE) as string;
    expect(preencherCorpo(texto, undefined)).toBe(texto);
  });
});

describe("corpoDoTemplateEnviado", () => {
  it("devolve a frase real do avaliacao_google da Jacell", () => {
    expect(corpoDoTemplateEnviado(LISTA, "avaliacao_google", "pt_BR")).toContain(
      "https://maps.app.goo.gl/haT8AWXyGqwardMZ9"
    );
  });

  it("devolve undefined quando o modelo não está na lista — quem chama decide o rótulo", () => {
    expect(corpoDoTemplateEnviado(LISTA, "sumiu", "pt_BR")).toBeUndefined();
  });
});
