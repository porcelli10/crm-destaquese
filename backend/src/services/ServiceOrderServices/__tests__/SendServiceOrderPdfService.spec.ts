jest.mock("fs", () => ({
  __esModule: true,
  default: {
    statSync: jest.fn(() => ({ size: 3500 })),
    readFileSync: jest.fn(() => Buffer.from("%PDF-1.3 fake"))
  },
  statSync: jest.fn(() => ({ size: 3500 })),
  readFileSync: jest.fn(() => Buffer.from("%PDF-1.3 fake"))
}));
jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
// `./helpers` arrasta `libs/socket`, que puxa `config/auth` — e ele LANÇA sem
// JWT_SECRET. Só o formatador do número é usado aqui.
jest.mock("../helpers", () => ({
  __esModule: true,
  formatServiceOrderNumber: (n: any) => String(n || 0).padStart(4, "0"),
  emitServiceOrder: jest.fn(),
  reloadServiceOrder: jest.fn(async (id: number) => ({ id }))
}));
jest.mock("../ShowServiceOrderService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../GenerateServiceOrderPdfService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../ResolverDestinoDaOsService", () => ({
  __esModule: true,
  default: jest.fn(),
  abrirAtendimentoParaOs: jest.fn(),
  reabrirAtendimentoParaOs: jest.fn()
}));
jest.mock("../ServiceOrderTemplateSettings", () => ({
  __esModule: true,
  ShowServiceOrderTemplateService: jest.fn()
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMedia", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../MessageServices/UltimaEntradaDoTicketService", () => ({
  __esModule: true,
  ultimaEntradaDoTicket: jest.fn()
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  __esModule: true,
  uploadOfficialMedia: jest.fn()
}));
jest.mock("../StatusDoTemplateDaOsService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ situacao: "desconhecido", nome: "envio_os" }))
}));

import SendServiceOrderPdfService, {
  quandoOClienteEscreveu
} from "../SendServiceOrderPdfService";
import ShowServiceOrderService from "../ShowServiceOrderService";
import GenerateServiceOrderPdfService from "../GenerateServiceOrderPdfService";
import ResolverDestinoDaOsService, {
  abrirAtendimentoParaOs,
  reabrirAtendimentoParaOs
} from "../ResolverDestinoDaOsService";
import { ShowServiceOrderTemplateService } from "../ServiceOrderTemplateSettings";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../../WbotServices/SendWhatsAppMedia";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import { ultimaEntradaDoTicket } from "../../MessageServices/UltimaEntradaDoTicketService";
import { uploadOfficialMedia } from "../../WABAServices/whatsappOfficialApi";
import StatusDoTemplateDaOsService from "../StatusDoTemplateDaOsService";
import Whatsapp from "../../../models/Whatsapp";
import AppError from "../../../errors/AppError";
import { emitServiceOrder } from "../helpers";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 29;

const AGORA = new Date("2026-09-10T14:00:00.000Z");
const ONTEM = new Date("2026-09-08T15:13:00.000Z"); // fora da janela
const HA_UMA_HORA = new Date("2026-09-10T13:00:00.000Z"); // dentro

let atualizou: any;

const os = (extra: any = {}): any => {
  const registro: any = {
    id: 40,
    companyId: COMPANY,
    number: 17,
    status: "concluido",
    customerName: "jackson",
    customerPhone: "83999256734",
    contactId: null,
    ticketId: null,
    publicToken: "tok123",
    equipmentType: "Celular",
    brand: "Samsung",
    model: "A03",
    totalValue: 250,
    deliveryForecast: null,
    ...extra
  };
  registro.update = jest.fn(async (campos: any) => {
    atualizou = campos;
    Object.assign(registro, campos);
    return registro;
  });
  return registro;
};

beforeEach(() => {
  jest.clearAllMocks();
  atualizou = undefined;
  jest.useFakeTimers().setSystemTime(AGORA);
  process.env.FRONTEND_URL = "https://atende.destaqueseagora.com.br";

  mock(ShowServiceOrderService).mockResolvedValue(os());
  mock(ResolverDestinoDaOsService).mockResolvedValue({
    ticketId: 7000,
    contactId: 900
  });
  mock(ShowTicketService).mockResolvedValue({
    id: 7000,
    companyId: COMPANY,
    whatsappId: 52,
    whatsapp: { channel: "official" },
    contact: { number: "5583999256734" }
  });
  mock(GenerateServiceOrderPdfService).mockResolvedValue({
    filePath: "/app/public/OS-0017-1.pdf",
    fileName: "OS-0017-1.pdf"
  });
  mock(ultimaEntradaDoTicket).mockResolvedValue(HA_UMA_HORA);
  mock(ShowServiceOrderTemplateService).mockResolvedValue({
    enabled: false,
    name: "",
    languageCode: "pt_BR",
    variables: []
  });
  mock(Whatsapp.findByPk).mockResolvedValue({ id: 52 });
  mock(uploadOfficialMedia).mockResolvedValue("MEDIA-123");
  mock(abrirAtendimentoParaOs).mockResolvedValue(7000);
});

afterEach(() => {
  jest.useRealTimers();
});

describe("janela ABERTA: mídia livre, o caminho de sempre", () => {
  it("manda o PDF por SendWhatsAppMedia", async () => {
    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r).toEqual({ ok: true, via: "midia" });
    expect(SendWhatsAppMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        media: expect.objectContaining({
          path: "/app/public/OS-0017-1.pdf",
          mimetype: "application/pdf"
        })
      })
    );
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("canal sem janela nem CONSULTA a última entrada", async () => {
    // Uma consulta por envio para descobrir algo que não se aplica.
    mock(ShowTicketService).mockResolvedValue({
      id: 7000,
      companyId: COMPANY,
      whatsappId: 52,
      whatsapp: { channel: "uazapi" },
      contact: { number: "5583999256734" }
    });

    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(ultimaEntradaDoTicket).not.toHaveBeenCalled();
    expect(SendWhatsAppMedia).toHaveBeenCalled();
  });
});

describe("janela FECHADA sem template: o link público é a resposta", () => {
  it("não tenta mídia livre, que a Meta recusaria", async () => {
    mock(ultimaEntradaDoTicket).mockResolvedValue(ONTEM);

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("janela_fechada");
    expect(SendWhatsAppMedia).not.toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("devolve o link de acompanhamento, para mandar por outro caminho", async () => {
    mock(ultimaEntradaDoTicket).mockResolvedValue(ONTEM);

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.link).toBe("https://atende.destaqueseagora.com.br/os/tok123");
  });

  it("cliente que NUNCA escreveu conta como janela fechada", async () => {
    // Sem entrada nenhuma a janela nunca foi aberta — e é o caso do balcão.
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.motivo).toBe("janela_fechada");
  });
});

describe("janela FECHADA com template: o PDF vai no header de DOCUMENTO", () => {
  beforeEach(() => {
    mock(ultimaEntradaDoTicket).mockResolvedValue(ONTEM);
    mock(ShowServiceOrderTemplateService).mockResolvedValue({
      enabled: true,
      name: "envio_os",
      languageCode: "pt_BR",
      variables: ["cliente", "numero"]
    });
  });

  it("sobe o PDF na Meta e manda o media id no componente header", async () => {
    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r).toEqual({ ok: true, via: "template" });
    expect(uploadOfficialMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        mimetype: "application/pdf",
        filename: "OS-0017-1.pdf"
      })
    );

    const chamada = mock(EnviarTemplatePeloCanal).mock.calls[0][0];

    expect(chamada.templateName).toBe("envio_os");
    // O mesmo PDF vai para o balão do histórico (Oficial TI, O.S. 0036: "segue em anexo" sem anexo).
    expect(chamada.midiaDoHistorico).toEqual({ mediaType: "document", fileName: "OS-0017-1.pdf" });
    expect(chamada.components).toEqual([
      {
        type: "header",
        parameters: [
          {
            type: "document",
            document: { id: "MEDIA-123", filename: "OS-0017-1.pdf" }
          }
        ]
      },
      {
        type: "body",
        parameters: [
          { type: "text", text: "jackson" },
          { type: "text", text: "0017" }
        ]
      }
    ]);
  });

  /*
   * O caso real de 2026-09-15: a loja criou o template pelo painel às 07:36 e
   * tentou enviar seis vezes em vinte minutos. A Meta responde 132001 ("não
   * existe") para template PENDING, e a tela repetia isso — sem dizer que o
   * que faltava era a aprovação, e sem ter como oferecer criar (já existia).
   */
  it("template PENDING na Meta vira 'em análise', com o link — não 'não existe'", async () => {
    mock(EnviarTemplatePeloCanal).mockRejectedValueOnce(
      new Error("(#132001) Template name does not exist in the translation")
    );
    mock(StatusDoTemplateDaOsService).mockResolvedValueOnce({
      situacao: "em_analise",
      nome: "envio_os"
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("template_em_analise");
    expect(r.mensagem).toContain("em análise na Meta");
    expect(r.mensagem).not.toContain("não existe");
    expect(r.link).toContain("tok123");
  });

  it("template REPROVADO diz o motivo da Meta e manda criar outro", async () => {
    mock(EnviarTemplatePeloCanal).mockRejectedValueOnce(new Error("(#132001) ..."));
    mock(StatusDoTemplateDaOsService).mockResolvedValueOnce({
      situacao: "reprovado",
      nome: "envio_os",
      detalhe: "INVALID_FORMAT"
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.motivo).toBe("template_reprovado");
    expect(r.mensagem).toContain("INVALID_FORMAT");
    expect(r.mensagem).toContain("Crie outro");
  });

  it("aprovado SEM cabeçalho de documento também pede outro template", async () => {
    mock(EnviarTemplatePeloCanal).mockRejectedValueOnce(new Error("(#100) header"));
    mock(StatusDoTemplateDaOsService).mockResolvedValueOnce({
      situacao: "sem_documento",
      nome: "envio_os"
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.motivo).toBe("template_reprovado");
    expect(r.mensagem).toContain("sem cabeçalho de documento");
  });

  it("sem resposta da Meta sobre o status, fica a frase da recusa de sempre", async () => {
    mock(EnviarTemplatePeloCanal).mockRejectedValueOnce(new Error("A Meta recusou X"));

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.motivo).toBe("template_recusado");
    expect(r.mensagem).toContain("A Meta recusou X");
    expect(r.link).toContain("tok123");
  });

  it("NÃO manda previewBody — o corpo é buscado na Meta pelo sender", async () => {
    // Inventar o texto aqui gravaria no CRM uma frase diferente da que o
    // cliente leu, que é o defeito do "[Template enviado: x]".
    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    const chamada = mock(EnviarTemplatePeloCanal).mock.calls[0][0];
    expect(chamada.previewBody).toBeUndefined();
  });

  it("recusa quando uma variável do template ficaria vazia", async () => {
    // Parâmetro em branco faz a Meta recusar a mensagem INTEIRA, com um 132000
    // que não diz qual faltou.
    mock(ShowServiceOrderTemplateService).mockResolvedValue({
      enabled: true,
      name: "envio_os",
      languageCode: "pt_BR",
      variables: ["cliente", "marca"]
    });
    mock(ShowServiceOrderService).mockResolvedValue(os({ brand: "" }));

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("template_incompleto");
    expect(r.mensagem).toContain("{{marca}}");
    expect(uploadOfficialMedia).not.toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("falha no upload sobe com a frase da Meta, não com um 500", async () => {
    // O upload acontece FORA do sender, então não herda o tratamento de erro
    // dele: um axios cru chegaria na tela como ERR_INTERNAL_SERVER_ERROR.
    mock(uploadOfficialMedia).mockRejectedValue({
      response: { data: { error: { code: 190, message: "token vencido" } } }
    });

    const erro = await SendServiceOrderPdfService({
      id: 40,
      companyId: COMPANY
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("conexão que sumiu do banco não estoura lendo token de undefined", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue(null);

    const erro = await SendServiceOrderPdfService({
      id: 40,
      companyId: COMPANY
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(uploadOfficialMedia).not.toHaveBeenCalled();
  });

  it("Instagram tenta a mídia e NUNCA o template — lá não existe HSM", async () => {
    /*
     * O Instagram TEM janela de 24h e não tem template nenhum: passadas as 24h
     * não existe forma de reabrir a conversa, nem pagando. Mas o
     * `canalTemJanela` só conhece o `official` (ele nasceu para o indicador da
     * tela), então aqui o envio segue pela mídia e é a Meta quem recusa — com a
     * frase certa, que o `motivoDaFalhaNoEnvio` já sabe escrever para o
     * subcódigo 2534022.
     *
     * Este teste existe para travar isso: o dia em que alguém ensinar o
     * `canalTemJanela` sobre o Instagram, ele quebra — e é aí que se decide o
     * que fazer, em vez de o CRM passar a montar um template para um canal que
     * não aceita nenhum.
     */
    mock(ShowTicketService).mockResolvedValue({
      id: 7000,
      companyId: COMPANY,
      whatsappId: 52,
      whatsapp: { channel: "instagram" },
      contact: { number: "17841449794283839" }
    });

    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(SendWhatsAppMedia).toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });
});

describe("o contato descoberto é GRAVADO na O.S.", () => {
  it("para o aviso de status passar a funcionar nesta O.S.", async () => {
    // O aviso usa o mesmo resolvedor em modo só-leitura: sem o vínculo gravado,
    // ele continuaria desistindo em silêncio.
    const registro = os();
    mock(ShowServiceOrderService).mockResolvedValue(registro);

    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(registro.update).toHaveBeenCalledWith({ contactId: 900 });
    expect(atualizou).toEqual({ contactId: 900 });
  });

  it("avisa a tela pelo socket, para a linha mostrar o vínculo sem F5", async () => {
    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(emitServiceOrder).toHaveBeenCalledWith(
      COMPANY,
      "update",
      expect.objectContaining({ id: 40 })
    );
  });

  it("socket fora do ar não derruba o envio — o vínculo já está gravado", async () => {
    mock(emitServiceOrder).mockImplementationOnce(() => {
      throw new Error("Socket IO not initialized");
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.ok).toBe(true);
  });

  it("não regrava quando o contato já é o mesmo", async () => {
    const registro = os({ contactId: 900 });
    mock(ShowServiceOrderService).mockResolvedValue(registro);

    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(registro.update).not.toHaveBeenCalled();
  });
});

describe("sem destino possível", () => {
  it("devolve a frase do motivo, com o link, sem gerar PDF nenhum", async () => {
    mock(ResolverDestinoDaOsService).mockResolvedValue({
      motivo: "telefone_incompleto"
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("telefone_incompleto");
    expect(r.mensagem).toContain("DDD");
    expect(r.link).toBe("https://atende.destaqueseagora.com.br/os/tok123");
    expect(GenerateServiceOrderPdfService).not.toHaveBeenCalled();
  });

  it("pede o telefone quando a O.S. não tem nenhum", async () => {
    mock(ResolverDestinoDaOsService).mockResolvedValue({
      motivo: "sem_telefone"
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.mensagem).toContain("telefone");
  });
});

describe("o envio pede para CRIAR o destino", () => {
  it("chama o resolvedor com criarContato", async () => {
    // É o que separa o envio (uma pessoa clicou) do aviso automático.
    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(ResolverDestinoDaOsService).toHaveBeenCalledWith(
      expect.objectContaining({ criarContato: true })
    );
  });
});

describe("contato sem atendimento nenhum", () => {
  beforeEach(() => {
    mock(ResolverDestinoDaOsService).mockResolvedValue({ contactId: 900 });
  });

  it("SEM template, não abre atendimento — a fila FixIA não ganha card", async () => {
    // O ticket nasce em `pending`. Abri-lo para quem nunca escreveu, sabendo
    // que a mensagem não vai sair, é encher a fila para nada.
    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(abrirAtendimentoParaOs).not.toHaveBeenCalled();
    expect(r.motivo).toBe("janela_fechada");
    expect(r.link).toContain("/os/tok123");
    expect(GenerateServiceOrderPdfService).not.toHaveBeenCalled();
  });

  it("COM template, abre o atendimento e manda", async () => {
    mock(ShowServiceOrderTemplateService).mockResolvedValue({
      enabled: true,
      name: "envio_os",
      languageCode: "pt_BR",
      variables: ["cliente"]
    });
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(abrirAtendimentoParaOs).toHaveBeenCalledWith(900, COMPANY);
    expect(r).toEqual({ ok: true, via: "template" });
  });
});

describe("atendimento fechado ou de histórico volta ao funil (Oficial TI 27/10)", () => {
  const ticketCom = (extra: any) => ({
    id: 7000,
    companyId: COMPANY,
    contactId: 900,
    whatsappId: 52,
    whatsapp: { channel: "official" },
    contact: { number: "5583999256734" },
    ...extra
  });

  beforeEach(() => {
    mock(reabrirAtendimentoParaOs).mockResolvedValue(7000);
  });

  it("FECHADO: reabre o mesmo atendimento e manda por ele", async () => {
    mock(ShowTicketService)
      .mockResolvedValueOnce(ticketCom({ status: "closed" }))
      .mockResolvedValueOnce(ticketCom({ status: "pending" }));

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(reabrirAtendimentoParaOs).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7000, status: "closed" }),
      COMPANY
    );
    expect(r).toEqual({ ok: true, via: "midia" });
  });

  it("só de HISTÓRICO importado: também reabre", async () => {
    mock(ShowTicketService)
      .mockResolvedValueOnce(ticketCom({ status: "open", importedHistory: true }))
      .mockResolvedValueOnce(ticketCom({ status: "pending", importedHistory: false }));

    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(reabrirAtendimentoParaOs).toHaveBeenCalledTimes(1);
  });

  it("atendimento em aberto não é mexido", async () => {
    mock(ShowTicketService).mockResolvedValue(
      ticketCom({ status: "open", importedHistory: false })
    );

    await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(reabrirAtendimentoParaOs).not.toHaveBeenCalled();
  });
});

describe("quandoOClienteEscreveu: a hora vai em Brasília, não em UTC", () => {
  /*
   * O caso de 2026-09-15: o cliente escreveu às 12:59 UTC (09:59 em Brasília)
   * e a loja leu "a janela está aberta" porque ninguém via a hora. Escrever
   * 12:59 pioraria — pareceria que ainda faltavam três horas.
   */
  it("converte para America/Sao_Paulo", () => {
    const frase = quandoOClienteEscreveu(new Date("2026-09-14T12:59:43.000Z"));
    expect(frase).toContain("14/09");
    expect(frase).toContain("09:59");
    expect(frase).not.toContain("12:59");
  });

  it("cliente que nunca escreveu diz isso, em vez de inventar uma data", () => {
    expect(quandoOClienteEscreveu(null)).toContain("nunca escreveu");
  });

  it("a janela fechada carrega a hora na frase e no campo", async () => {
    mock(ultimaEntradaDoTicket).mockResolvedValue(ONTEM);
    mock(ShowServiceOrderTemplateService).mockResolvedValue({
      enabled: false, name: "", languageCode: "pt_BR", variables: []
    });

    const r = await SendServiceOrderPdfService({ id: 40, companyId: COMPANY });

    expect(r.motivo).toBe("janela_fechada");
    expect(r.mensagem).toContain("A última mensagem do cliente foi em 08/09");
    expect(r.ultimaEntrada).toBe(ONTEM.toISOString());
  });
});
