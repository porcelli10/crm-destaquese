import {
  componenteDeDocumento,
  montarComponentes,
  montarComponentesDoCorpo,
  renderizarCorpo,
  normalizarValorDeVariavel,
  componenteDeMidia
} from "../variaveisDeTemplate";

describe("normalizarValorDeVariavel", () => {
  /*
   * A Meta recusa parâmetro com quebra de linha, tabulação ou 4+ espaços
   * seguidos (132012). Colar um endereço de duas linhas é o caso mais comum,
   * e recusar seria trocar uma mensagem entregue por um código de erro.
   */
  it("achata quebra de linha e tabulação", () => {
    expect(normalizarValorDeVariavel("Rua A, 10\nCentro\tSala 2")).toBe(
      "Rua A, 10 Centro Sala 2"
    );
  });

  it("colapsa espaços seguidos e apara as pontas", () => {
    expect(normalizarValorDeVariavel("  iPhone     13   Pro  ")).toBe(
      "iPhone 13 Pro"
    );
  });

  it("trata nulo e indefinido como vazio", () => {
    expect(normalizarValorDeVariavel(null)).toBe("");
    expect(normalizarValorDeVariavel(undefined)).toBe("");
  });

  it("aceita número", () => {
    expect(normalizarValorDeVariavel(500)).toBe("500");
  });
});

describe("montarComponentesDoCorpo", () => {
  it("monta o componente body na ordem do placeholder", () => {
    expect(
      montarComponentesDoCorpo({
        "{{2}}": "Troca de display",
        "{{1}}": "iPhone 13 Pro"
      })
    ).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", text: "iPhone 13 Pro" },
          { type: "text", text: "Troca de display" }
        ]
      }
    ]);
  });

  /*
   * A Meta casa parâmetro por POSIÇÃO. Ordenar por número do placeholder, e
   * não pela ordem das chaves do objeto, é o que impede o valor certo de
   * chegar no lugar errado — falha que não dá erro nenhum, só entrega a
   * mensagem trocada.
   */
  it("ordena por número e não por texto (10 depois de 2)", () => {
    const componentes = montarComponentesDoCorpo({
      "{{10}}": "dez",
      "{{2}}": "dois",
      "{{1}}": "um"
    });

    expect(componentes[0].parameters.map(p => p.text)).toEqual([
      "um",
      "dois",
      "dez"
    ]);
  });

  it("aceita a chave sem as chaves duplas", () => {
    expect(montarComponentesDoCorpo({ 1: "João" })[0].parameters).toEqual([
      { type: "text", text: "João" }
    ]);
  });

  /*
   * Template sem parâmetro tem de ir SEM o campo `components`: um array vazio
   * é recusado pela Graph API.
   */
  it("devolve undefined quando não há variável", () => {
    expect(montarComponentesDoCorpo(undefined)).toBeUndefined();
    expect(montarComponentesDoCorpo({})).toBeUndefined();
    expect(montarComponentesDoCorpo(null)).toBeUndefined();
  });

  it("ignora chave sem número nenhum", () => {
    expect(montarComponentesDoCorpo({ nome: "João" })).toBeUndefined();
  });

  it("normaliza o valor antes de mandar", () => {
    expect(
      montarComponentesDoCorpo({ "{{1}}": "linha 1\nlinha 2" })[0].parameters
    ).toEqual([{ type: "text", text: "linha 1 linha 2" }]);
  });
});

describe("renderizarCorpo", () => {
  it("troca os marcadores pelos valores", () => {
    expect(
      renderizarCorpo("Olá, {{1}}! OS {{2}} pronta.", {
        "{{1}}": "João",
        "{{2}}": "3123"
      })
    ).toBe("Olá, João! OS 3123 pronta.");
  });

  it("troca todas as ocorrências do mesmo marcador", () => {
    expect(renderizarCorpo("{{1}} e {{1}}", { "{{1}}": "x" })).toBe("x e x");
  });

  it("tolera espaço dentro do marcador", () => {
    expect(renderizarCorpo("Olá, {{ 1 }}!", { "{{1}}": "João" })).toBe(
      "Olá, João!"
    );
  });

  /*
   * O MESMO valor normalizado vai para o parâmetro e para o histórico. Se só
   * um dos dois achatasse a quebra de linha, o CRM mostraria uma mensagem
   * diferente da que o cliente recebeu.
   */
  it("grava no histórico o mesmo valor que foi enviado", () => {
    const variaveis = { "{{1}}": "Rua A, 10\nCentro" };
    const enviado = montarComponentesDoCorpo(variaveis)[0].parameters[0].text;

    expect(renderizarCorpo("Endereço: {{1}}", variaveis)).toBe(
      `Endereço: ${enviado}`
    );
  });

  it("devolve o texto intacto quando não há variável", () => {
    expect(renderizarCorpo("Sem marcador", {})).toBe("Sem marcador");
    expect(renderizarCorpo("Sem marcador", undefined)).toBe("Sem marcador");
  });

  it("devolve undefined sem texto", () => {
    expect(renderizarCorpo(undefined, { "{{1}}": "x" })).toBeUndefined();
    expect(renderizarCorpo("", { "{{1}}": "x" })).toBeUndefined();
  });
});

describe("componenteDeDocumento", () => {
  /*
   * O header de DOCUMENTO é o único jeito de a Meta entregar um arquivo com a
   * janela de 24h fechada — e essa é a situação em 13 das 15 O.S. medidas na
   * produção em 2026-09-10.
   */
  it("monta o header no formato que a Graph API espera", () => {
    expect(componenteDeDocumento("MEDIA-1", "OS-0017.pdf")).toEqual([
      {
        type: "header",
        parameters: [
          {
            type: "document",
            document: { id: "MEDIA-1", filename: "OS-0017.pdf" }
          }
        ]
      }
    ]);
  });

  it("manda por ID, nunca por LINK", () => {
    // Com `link` a entrega passaria a depender de a Meta ALCANÇAR o nosso host
    // no instante do envio; com `id` o arquivo já está lá dentro.
    const [header] = componenteDeDocumento("MEDIA-1");
    const documento = header.parameters[0].document;

    expect(documento.id).toBe("MEDIA-1");
    expect(documento.link).toBeUndefined();
  });

  it("sem filename não inventa a chave — o WhatsApp mostra o padrão dele", () => {
    const [header] = componenteDeDocumento("MEDIA-1");

    expect(header.parameters[0].document).toEqual({ id: "MEDIA-1" });
  });

  it("sem media id não monta nada", () => {
    expect(componenteDeDocumento("")).toEqual([]);
  });
});

describe("montarComponentes", () => {
  it("junta header e body no mesmo array", () => {
    const componentes = montarComponentes({
      documento: { mediaId: "M1", filename: "os.pdf" },
      manualVariables: { "1": "jackson" }
    });

    expect(componentes.map((c: any) => c.type)).toEqual(["header", "body"]);
  });

  it("o corpo continua achável pelo TIPO, não pela posição", () => {
    // É assim que `parametrosDoCorpo` grava o histórico: acrescentar o header
    // não pode mudar o texto que o CRM registra.
    const componentes = montarComponentes({
      documento: { mediaId: "M1" },
      manualVariables: { "1": "jackson" }
    });
    const body = componentes.find((c: any) => c.type === "body");

    expect(body.parameters).toEqual([{ type: "text", text: "jackson" }]);
  });

  it("só documento, sem variável — template sem {{n}} é legítimo", () => {
    const componentes = montarComponentes({ documento: { mediaId: "M1" } });

    expect(componentes.map((c: any) => c.type)).toEqual(["header"]);
  });

  it("só variável, sem documento — é o disparo de template comum", () => {
    const componentes = montarComponentes({ manualVariables: { "1": "x" } });

    expect(componentes.map((c: any) => c.type)).toEqual(["body"]);
  });

  it("nada de nada devolve undefined, não um array vazio", () => {
    // `sendOfficialTemplate` só acrescenta `components` quando há item; um []
    // viajaria até lá para ser descartado.
    expect(montarComponentes({})).toBeUndefined();
    expect(montarComponentes({ documento: null, manualVariables: {} })).toBeUndefined();
  });
});

describe("componenteDeMidia — cabeçalho de imagem, vídeo e documento", () => {
  it("imagem e vídeo vão pelo id, SEM filename (a Meta recusa)", () => {
    expect(componenteDeMidia("image", "M1", "foto.jpg")).toEqual([
      { type: "header", parameters: [{ type: "image", image: { id: "M1" } }] }
    ]);
    expect(componenteDeMidia("video", "M2", "v.mp4")).toEqual([
      { type: "header", parameters: [{ type: "video", video: { id: "M2" } }] }
    ]);
  });

  it("documento leva o filename — é o que o cliente vê no balão", () => {
    expect(componenteDeMidia("document", "M3", "tabela.pdf")).toEqual([
      {
        type: "header",
        parameters: [{ type: "document", document: { id: "M3", filename: "tabela.pdf" } }]
      }
    ]);
  });

  it("sem id não há cabeçalho", () => {
    expect(componenteDeMidia("image", "")).toEqual([]);
  });

  it("montarComponentes aceita o cabeçalho de campanha junto das variáveis", () => {
    const c = montarComponentes({
      cabecalho: { tipo: "video", mediaId: "M9" },
      manualVariables: { "1": "Ana" }
    }) as any[];

    expect(c.map(x => x.type)).toEqual(["header", "body"]);
    expect(c[0].parameters[0].type).toBe("video");
  });

  it("o atalho de documento da O.S. continua igual", () => {
    const c = montarComponentes({ documento: { mediaId: "D1", filename: "os.pdf" } }) as any[];
    expect(c[0].parameters[0]).toEqual({
      type: "document",
      document: { id: "D1", filename: "os.pdf" }
    });
  });
});
