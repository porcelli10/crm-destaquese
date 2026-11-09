import BuscarCorpoDoTemplateService, {
  limparCacheDeTemplates,
  templateAprovadoNaConexao
} from "../BuscarCorpoDoTemplateService";
import { listOfficialTemplates } from "../../WABAServices/whatsappOfficialApi";
import { listIaSolutionTemplates } from "../../IaSolutionServices/iaSolutionApi";

jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  listOfficialTemplates: jest.fn()
}));
jest.mock("../../IaSolutionServices/iaSolutionApi", () => ({
  listIaSolutionTemplates: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() }
}));

const oficial = listOfficialTemplates as jest.Mock;
const hub = listIaSolutionTemplates as jest.Mock;

const conexao = (id = 17, channel = "official"): any => ({ id, channel });

const AVALIACAO = {
  name: "avaliacao_google",
  language: "pt_BR",
  components: [{ type: "BODY", text: "Seu atendimento foi finalizado!" }]
};

beforeEach(() => {
  limparCacheDeTemplates();
  oficial.mockReset();
  hub.mockReset();
});

describe("BuscarCorpoDoTemplateService", () => {
  it("devolve o corpo aprovado do template", async () => {
    oficial.mockResolvedValue([AVALIACAO]);

    const corpo = await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: "avaliacao_google",
      languageCode: "pt_BR"
    });

    expect(corpo).toBe("Seu atendimento foi finalizado!");
  });

  it("no canal iasolution pergunta ao Hub, não à Meta", async () => {
    hub.mockResolvedValue([AVALIACAO]);

    await BuscarCorpoDoTemplateService({
      whatsapp: conexao(21, "iasolution"),
      templateName: "avaliacao_google",
      languageCode: "pt_BR"
    });

    expect(hub).toHaveBeenCalledTimes(1);
    expect(oficial).not.toHaveBeenCalled();
  });

  it("guarda a lista: dois envios seguidos custam UMA chamada à Meta", async () => {
    oficial.mockResolvedValue([AVALIACAO]);

    await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: "avaliacao_google"
    });
    await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: "avaliacao_google"
    });

    expect(oficial).toHaveBeenCalledTimes(1);
  });

  it("o cache é POR CONEXÃO — a lista de uma WABA não vale para outra", async () => {
    oficial.mockResolvedValue([AVALIACAO]);

    await BuscarCorpoDoTemplateService({ whatsapp: conexao(17), templateName: "avaliacao_google" });
    await BuscarCorpoDoTemplateService({ whatsapp: conexao(18), templateName: "avaliacao_google" });

    expect(oficial).toHaveBeenCalledTimes(2);
  });

  it("template ausente do cache é rebuscado — o recém-aprovado não pode virar rótulo", async () => {
    oficial.mockResolvedValueOnce([AVALIACAO]);
    await BuscarCorpoDoTemplateService({ whatsapp: conexao(), templateName: "avaliacao_google" });

    const novo = {
      name: "recem_aprovado",
      language: "pt_BR",
      components: [{ type: "BODY", text: "novidade" }]
    };
    oficial.mockResolvedValueOnce([AVALIACAO, novo]);

    const corpo = await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: "recem_aprovado"
    });

    expect(corpo).toBe("novidade");
    expect(oficial).toHaveBeenCalledTimes(2);
  });

  it("não rebusca em laço quando o template não existe mesmo", async () => {
    oficial.mockResolvedValue([AVALIACAO]);

    const corpo = await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: "nao_existe"
    });

    expect(corpo).toBeUndefined();
    expect(oficial).toHaveBeenCalledTimes(1);
  });

  it("NUNCA lança: falha na Meta devolve undefined", async () => {
    oficial.mockRejectedValue(new Error("timeout"));

    await expect(
      BuscarCorpoDoTemplateService({
        whatsapp: conexao(),
        templateName: "avaliacao_google"
      })
    ).resolves.toBeUndefined();
  });

  it("preenche as variáveis com o que foi enviado", async () => {
    oficial.mockResolvedValue([
      {
        name: "orcamento",
        language: "pt_BR",
        components: [{ type: "BODY", text: "Olá {{1}}, ficou R$ {{2}}." }]
      }
    ]);

    const corpo = await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: "orcamento",
      languageCode: "pt_BR",
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: "Ana" },
            { type: "text", text: "450,00" }
          ]
        }
      ]
    });

    expect(corpo).toBe("Olá Ana, ficou R$ 450,00.");
  });

  it("sem nome de template não fala com a Meta", async () => {
    const corpo = await BuscarCorpoDoTemplateService({
      whatsapp: conexao(),
      templateName: ""
    });

    expect(corpo).toBeUndefined();
    expect(oficial).not.toHaveBeenCalled();
  });
});

/*
 * O funil confere se o template existe NA CONEXÃO do atendimento antes de
 * enviar (CB iPhones 06/11: aprovado na conexão 47, disparado pela 48).
 */
describe("templateAprovadoNaConexao", () => {
  it("aprovado no mesmo idioma: true", async () => {
    oficial.mockResolvedValue([{ ...AVALIACAO, status: "APPROVED" }]);
    await expect(templateAprovadoNaConexao(conexao(), "avaliacao_google", "pt_BR")).resolves.toBe(true);
  });

  it("não existe nesta WABA: false", async () => {
    oficial.mockResolvedValue([{ name: "follow_up", language: "pt_BR", status: "APPROVED" }]);
    await expect(templateAprovadoNaConexao(conexao(), "orcamento_followup_1", "pt_BR")).resolves.toBe(false);
  });

  it("existe só em outro idioma: false (a Meta recusa do mesmo jeito)", async () => {
    oficial.mockResolvedValue([{ ...AVALIACAO, language: "en_US", status: "APPROVED" }]);
    await expect(templateAprovadoNaConexao(conexao(), "avaliacao_google", "pt_BR")).resolves.toBe(false);
  });

  it("ainda em análise (PENDING): false", async () => {
    oficial.mockResolvedValue([{ ...AVALIACAO, status: "PENDING" }]);
    await expect(templateAprovadoNaConexao(conexao(), "avaliacao_google", "pt_BR")).resolves.toBe(false);
  });

  it("a Meta não respondeu: null (quem chama não barra)", async () => {
    oficial.mockRejectedValue(new Error("timeout"));
    await expect(templateAprovadoNaConexao(conexao(), "avaliacao_google", "pt_BR")).resolves.toBeNull();
  });

  it("lista guardada sem o template: baixa de novo antes de dizer que não existe", async () => {
    oficial.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...AVALIACAO, status: "APPROVED" }]);
    await templateAprovadoNaConexao(conexao(), "outro", "pt_BR"); // guarda a lista vazia
    await expect(templateAprovadoNaConexao(conexao(), "avaliacao_google", "pt_BR")).resolves.toBe(true);
    expect(oficial).toHaveBeenCalledTimes(2);
  });
});
