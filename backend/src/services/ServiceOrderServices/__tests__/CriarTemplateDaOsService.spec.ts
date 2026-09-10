jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  __esModule: true,
  createOfficialTemplate: jest.fn(),
  uploadHandleParaTemplate: jest.fn()
}));
jest.mock("../ServiceOrderTemplateSettings", () => ({
  __esModule: true,
  UpdateServiceOrderTemplateService: jest.fn()
}));

import CriarTemplateDaOsService from "../CriarTemplateDaOsService";
import Whatsapp from "../../../models/Whatsapp";
import AppError from "../../../errors/AppError";
import {
  createOfficialTemplate,
  uploadHandleParaTemplate
} from "../../WABAServices/whatsappOfficialApi";
import { UpdateServiceOrderTemplateService } from "../ServiceOrderTemplateSettings";
import { CORPO_PADRAO, VARIAVEIS_PADRAO } from "../../../helpers/templateDaOs";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 29;

const pedido = (extra: any = {}) => ({
  companyId: COMPANY,
  nome: "Ordem de Serviço",
  corpo: CORPO_PADRAO,
  variaveis: VARIAVEIS_PADRAO,
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  process.env.FACEBOOK_APP_ID = "1353333190047603";
  process.env.FACEBOOK_APP_SECRET = "x".repeat(32);

  mock(Whatsapp.findOne).mockResolvedValue({
    id: 52,
    channel: "official",
    officialWabaId: "999",
    companyId: COMPANY
  });
  mock(uploadHandleParaTemplate).mockResolvedValue("4::aGFuZGxl");
  mock(createOfficialTemplate).mockResolvedValue({
    id: "T1",
    status: "PENDING"
  });
  mock(UpdateServiceOrderTemplateService).mockImplementation(
    async (_c: number, cfg: any) => cfg
  );
});

describe("o caminho felizinho", () => {
  it("sobe o exemplo, cria o template e grava a configuração LIGADA", async () => {
    const r = await CriarTemplateDaOsService(pedido());

    expect(uploadHandleParaTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        mimetype: "application/pdf",
        filename: "exemplo-ordem-de-servico.pdf"
      })
    );

    expect(createOfficialTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "ordem_de_servico",
        category: "UTILITY",
        language: "pt_BR"
      })
    );

    /*
     * LIGADA já na criação, com o template ainda PENDING: assim, no minuto em que
     * a Meta aprovar, a O.S. passa a sair sozinha. Deixar desligado obrigaria
     * alguém a voltar e lembrar de ligar.
     */
    expect(UpdateServiceOrderTemplateService).toHaveBeenCalledWith(COMPANY, {
      enabled: true,
      name: "ordem_de_servico",
      languageCode: "pt_BR",
      variables: VARIAVEIS_PADRAO
    });

    expect(r.status).toBe("PENDING");
    expect(r.nome).toBe("ordem_de_servico");
  });

  it("o exemplo enviado é um PDF de VERDADE, e não a O.S. de um cliente", async () => {
    // O arquivo vai para a fila de revisão da Meta. O PDF real carrega nome,
    // telefone e aparelho de uma pessoa.
    await CriarTemplateDaOsService(pedido());

    const { fileBuffer } = mock(uploadHandleParaTemplate).mock.calls[0][0];

    expect(Buffer.isBuffer(fileBuffer)).toBe(true);
    expect(fileBuffer.length).toBeGreaterThan(500);
    expect(fileBuffer.slice(0, 5).toString()).toBe("%PDF-");
  });

  it("o HEADER vai como DOCUMENT com o handle que o upload devolveu", async () => {
    await CriarTemplateDaOsService(pedido());

    const { components } = mock(createOfficialTemplate).mock.calls[0][0];

    expect(components[0]).toEqual({
      type: "HEADER",
      format: "DOCUMENT",
      example: { header_handle: ["4::aGFuZGxl"] }
    });
  });

  it("os exemplos das variáveis são valores plausíveis, não os nomes delas", async () => {
    // O revisor da Meta vê o exemplo. "cliente" no lugar de "Maria Souza" faz o
    // template parecer inacabado.
    await CriarTemplateDaOsService(pedido());

    const { components } = mock(createOfficialTemplate).mock.calls[0][0];

    expect(components[1].example.body_text[0]).toEqual(["Maria Souza", "0017"]);
  });
});

describe("o que é recusado ANTES de falar com a Meta", () => {
  it("nome que não sobra nada depois de normalizar", async () => {
    const erro = await CriarTemplateDaOsService(pedido({ nome: "!!!" })).catch(
      e => e
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(uploadHandleParaTemplate).not.toHaveBeenCalled();
  });

  it("corpo cujo marcador pula posição", async () => {
    const erro = await CriarTemplateDaOsService(
      pedido({ corpo: "Olá {{1}}, veja {{3}}" })
    ).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(createOfficialTemplate).not.toHaveBeenCalled();
  });

  it("variável que não existe na O.S.", async () => {
    const erro = await CriarTemplateDaOsService(
      pedido({ corpo: "Olá {{1}}", variaveis: ["signo"] })
    ).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(uploadHandleParaTemplate).not.toHaveBeenCalled();
  });

  it("empresa sem conexão oficial", async () => {
    mock(Whatsapp.findOne).mockResolvedValue(null);

    const erro = await CriarTemplateDaOsService(pedido()).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toContain("conexão oficial");
  });

  it("conexão oficial SEM o id da WABA", async () => {
    // Sem ele o POST iria para /undefined/message_templates, e a Meta devolveria
    // um erro sem relação nenhuma com a causa.
    mock(Whatsapp.findOne).mockResolvedValue({
      id: 52,
      channel: "official",
      officialWabaId: null,
      companyId: COMPANY
    });

    const erro = await CriarTemplateDaOsService(pedido()).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toContain("WABA");
    expect(uploadHandleParaTemplate).not.toHaveBeenCalled();
  });
});

describe("a conexão escolhida", () => {
  it("procura DENTRO da empresa quando o id é informado", async () => {
    // Um id solto criaria o template na WABA de outro cliente do CRM.
    await CriarTemplateDaOsService(pedido({ whatsappId: 52 }));

    expect(Whatsapp.findOne).toHaveBeenCalledWith({
      where: { id: 52, companyId: COMPANY }
    });
  });

  it("sem id, cai na conexão oficial da empresa", async () => {
    await CriarTemplateDaOsService(pedido());

    expect(Whatsapp.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: COMPANY, channel: "official" }
      })
    );
  });
});

describe("quando a Meta recusa", () => {
  it("a mensagem DELA sobe, e a configuração não é gravada", async () => {
    // O erro mais provável é nome repetido — a pessoa clica duas vezes. A frase
    // da Meta diz isso com clareza; uma frase nossa não diria.
    mock(createOfficialTemplate).mockRejectedValue({
      response: {
        data: { error: { message: "template name already exists" } }
      }
    });

    const erro = await CriarTemplateDaOsService(pedido()).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toContain("already exists");
    expect(UpdateServiceOrderTemplateService).not.toHaveBeenCalled();
  });

  it("falha no upload do exemplo também não grava nada", async () => {
    mock(uploadHandleParaTemplate).mockRejectedValue(
      new Error("sessão de upload recusada")
    );

    const erro = await CriarTemplateDaOsService(pedido()).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(createOfficialTemplate).not.toHaveBeenCalled();
    expect(UpdateServiceOrderTemplateService).not.toHaveBeenCalled();
  });
});
