jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: {} }));

import {
  TEMPLATE_PADRAO,
  parseTemplateConfig,
  serializeTemplateConfig,
  variaveisDoTemplate
} from "../serviceOrderTemplate";

const os = (extra: any = {}): any => ({
  number: 17,
  customerName: "jackson",
  status: "concluido",
  equipmentType: "Celular",
  brand: "Samsung",
  model: "A03",
  deliveryForecast: null,
  totalValue: 250,
  publicToken: "abc123",
  ...extra
});

describe("parseTemplateConfig", () => {
  it("sem registro nenhum, nasce DESLIGADO", () => {
    // Template custa conversa iniciada pela empresa e depende de um modelo
    // aprovado na WABA daquela loja. Ligado por padrão, o deploy passaria a
    // cobrar conversa de 30 empresas apontando para um template inexistente.
    expect(parseTemplateConfig(null)).toEqual(TEMPLATE_PADRAO);
    expect(parseTemplateConfig(undefined).enabled).toBe(false);
  });

  it("JSON quebrado vira o padrão, não derruba a tela", () => {
    expect(parseTemplateConfig("{isto não é json")).toEqual(TEMPLATE_PADRAO);
  });

  it("ligado SEM nome de template volta a desligado", () => {
    // Um interruptor ligado apontando para nada faria a O.S. falhar no envio em
    // vez de dizer que falta configurar.
    const config = parseTemplateConfig(
      JSON.stringify({ enabled: true, name: "  " })
    );

    expect(config.enabled).toBe(false);
  });

  it("descarta variável que não existe em valoresDaOs", () => {
    // "clientes" não tem valor, e parâmetro VAZIO faz a Meta recusar a mensagem
    // inteira com um 132000 que não diz qual faltou.
    const config = parseTemplateConfig(
      JSON.stringify({
        enabled: true,
        name: "envio_os",
        variables: ["cliente", "clientes", "numero", ""]
      })
    );

    expect(config.variables).toEqual(["cliente", "numero"]);
  });

  it("preserva a ORDEM das variáveis — ela é o contrato com a Meta", () => {
    // A Meta casa parâmetro por POSIÇÃO: trocar a ordem manda o número da O.S.
    // no lugar do nome do cliente, sem erro nenhum.
    const config = parseTemplateConfig(
      JSON.stringify({
        enabled: true,
        name: "envio_os",
        variables: ["numero", "cliente", "total"]
      })
    );

    expect(config.variables).toEqual(["numero", "cliente", "total"]);
  });

  it("idioma em branco cai no pt_BR", () => {
    const config = parseTemplateConfig(
      JSON.stringify({ name: "x", languageCode: "   " })
    );

    expect(config.languageCode).toBe("pt_BR");
  });

  it("serializeTemplateConfig passa pela mesma peneira da leitura", () => {
    const config = serializeTemplateConfig({
      enabled: true,
      name: "envio_os",
      variables: ["cliente", "inventada"]
    });

    expect(config.variables).toEqual(["cliente"]);
    expect(config.enabled).toBe(true);
  });
});

describe("variaveisDoTemplate", () => {
  it("mapeia posição por posição, na ordem configurada", () => {
    const { variaveis, vazias } = variaveisDoTemplate(
      { enabled: true, name: "x", languageCode: "pt_BR", variables: ["cliente", "numero"] },
      os()
    );

    expect(variaveis).toEqual({ "1": "jackson", "2": "0017" });
    expect(vazias).toEqual([]);
  });

  it("acusa a variável que ficou VAZIA, nomeando-a", () => {
    // A alternativa seria preencher com "-": o cliente receberia "Sua O.S. do
    // aparelho - está pronta" e quem apertou o botão não saberia por quê.
    const { vazias } = variaveisDoTemplate(
      { enabled: true, name: "x", languageCode: "pt_BR", variables: ["cliente", "marca"] },
      os({ brand: "" })
    );

    expect(vazias).toEqual(["marca"]);
  });

  it("o link vazio (sem FRONTEND_URL) conta como vazio", () => {
    const antes = process.env.FRONTEND_URL;
    delete process.env.FRONTEND_URL;

    const { vazias } = variaveisDoTemplate(
      { enabled: true, name: "x", languageCode: "pt_BR", variables: ["link"] },
      os()
    );

    expect(vazias).toEqual(["link"]);

    if (antes !== undefined) process.env.FRONTEND_URL = antes;
  });

  it("sem variável nenhuma, devolve objeto vazio — template sem {{n}} é legítimo", () => {
    const { variaveis, vazias } = variaveisDoTemplate(
      { enabled: true, name: "x", languageCode: "pt_BR", variables: [] },
      os()
    );

    expect(variaveis).toEqual({});
    expect(vazias).toEqual([]);
  });
});
