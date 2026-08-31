/**
 * A cascata de canais: quem entrega primeiro encerra a tentativa.
 *
 * É a regra que decide **quanto a loja paga por cobrança** — e-mail não custa
 * nada, template de WhatsApp custa conversa iniciada pela empresa, e SMS custa
 * segmento. Um erro aqui não quebra nada: só cobra mais caro, calado.
 */

const enviarEmail = jest.fn();
const enviarSms = jest.fn();
const enviarWhatsapp = jest.fn();

jest.mock("../../EmailServices/SendEmailService", () => ({
  __esModule: true,
  default: (...args: any[]) => enviarEmail(...args)
}));

jest.mock("../../SmsServices/SendSmsService", () => ({
  __esModule: true,
  default: (...args: any[]) => enviarSms(...args)
}));

jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: (...args: any[]) => enviarWhatsapp(...args)
}));

jest.mock("../../EmailServices/EmailOptOutService", () => ({
  urlDeDescadastro: () => "https://x/descadastro?a=1"
}));

// O caminho do WhatsApp precisa de ticket e conexão; nada disso é o que este
// arquivo mede, então tudo devolve o mínimo para atravessar.
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: async () => ({ id: 1 })
}));

jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: async () => ({ id: 1, uuid: "u-1", whatsapp: { channel: "official" } })
}));

jest.mock("../../TicketServices/AssumirTicketAoEnviarTemplateService", () => ({
  __esModule: true,
  default: async () => undefined
}));

jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: async () => undefined,
  CANAIS_COM_TEMPLATE: ["official"]
}));

jest.mock("../../../models/Whatsapp", () => ({
  findOne: async () => ({ id: 7, channel: "official" }),
  findAll: async () => [{ id: 7 }],
  findByPk: async () => ({ id: 7, channel: "official" })
}));

jest.mock("../../../models/Ticket", () => ({ findOne: async () => null }));

jest.mock("../../../models/Message", () => ({
  // Janela ABERTA: o cliente escreveu agora. Assim o WhatsApp sai como texto
  // livre e o teste não depende de template.
  findOne: async () => ({ createdAt: new Date() })
}));

jest.mock("../../../models/FinancialEntry", () => ({}));
jest.mock("../../../models/Company", () => ({}));
jest.mock("../../../models/Contact", () => ({}));

import { enviarPelosCanais } from "../EnviarCobrancaService";

const alvo = {
  companyId: 1,
  contactId: 10,
  contact: { id: 10, name: "Maria", number: "5511999999999", email: "m@x.com" } as any,
  referencia: "teste"
};

beforeEach(() => {
  jest.clearAllMocks();
  enviarEmail.mockResolvedValue({ ok: true });
  enviarSms.mockResolvedValue({ ok: true, segmentos: 1 });
  enviarWhatsapp.mockResolvedValue(undefined);
});

describe("cascata: para no primeiro que entregar", () => {
  it("com e-mail entregue, não gasta WhatsApp nem SMS", () => {
    return enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { email: true, whatsapp: true, sms: true },
      cascata: true
    }).then(r => {
      expect(r.email?.ok).toBe(true);
      expect(enviarEmail).toHaveBeenCalledTimes(1);

      // O ponto do modo: os dois canais pagos nem foram tentados.
      expect(enviarWhatsapp).not.toHaveBeenCalled();
      expect(enviarSms).not.toHaveBeenCalled();
      expect(r.whatsapp).toBeUndefined();
      expect(r.sms).toBeUndefined();
    });
  });

  /*
   * O caso REAL da base: 95.978 dos 95.987 contatos não têm e-mail. A cascata
   * precisa seguir adiante, não desistir.
   */
  it("sem e-mail, desce para o WhatsApp e para por lá", async () => {
    enviarEmail.mockResolvedValue({ ok: false, motivo: "endereco_invalido" });

    const r = await enviarPelosCanais({
      alvo: { ...alvo, contact: { ...alvo.contact, email: "" } },
      texto: "Oi",
      canais: { email: true, whatsapp: true, sms: true },
      cascata: true
    });

    expect(r.email?.ok).toBe(false);
    expect(r.email?.motivo).toBe("sem_email");
    expect(r.whatsapp?.ok).toBe(true);
    expect(enviarSms).not.toHaveBeenCalled();
  });

  it("falhando os dois primeiros, o SMS ainda é tentado", async () => {
    enviarEmail.mockResolvedValue({ ok: false, motivo: "sem_integracao" });
    enviarWhatsapp.mockRejectedValue(new Error("janela fechada"));

    const r = await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { email: true, whatsapp: true, sms: true },
      cascata: true
    });

    expect(r.email?.ok).toBe(false);
    expect(r.whatsapp?.ok).toBe(false);
    expect(r.sms?.ok).toBe(true);
  });
});

describe("sem cascata: o disparo manual respeita a escolha da pessoa", () => {
  /*
   * No botão do painel quem escolheu os canais foi alguém olhando a conversa.
   * Parar no primeiro ignoraria a escolha dela.
   */
  it("manda pelos três mesmo com o primeiro entregando", async () => {
    const r = await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { email: true, whatsapp: true, sms: true },
      cascata: false
    });

    expect(enviarEmail).toHaveBeenCalledTimes(1);
    expect(enviarWhatsapp).toHaveBeenCalledTimes(1);
    expect(enviarSms).toHaveBeenCalledTimes(1);
    expect(r.email?.ok && r.whatsapp?.ok && r.sms?.ok).toBe(true);
  });

  it("o padrão é SEM cascata — quem quer economia pede", async () => {
    await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { email: true, sms: true }
    });

    expect(enviarSms).toHaveBeenCalledTimes(1);
  });
});

describe("a ordem é fixa, e não a das chaves do objeto", () => {
  /*
   * Ordem de propriedade de objeto é detalhe de quem montou o corpo da
   * requisição. Se ela decidisse a cascata, o mesmo pedido custaria valores
   * diferentes conforme o cliente HTTP que o montou.
   */
  it("e-mail antes de WhatsApp antes de SMS, venha como vier", async () => {
    const ordem: string[] = [];

    enviarSms.mockImplementation(async () => {
      ordem.push("sms");
      return { ok: false, segmentos: 1 };
    });
    enviarWhatsapp.mockImplementation(async () => {
      ordem.push("whatsapp");
      throw new Error("nao saiu");
    });
    enviarEmail.mockImplementation(async () => {
      ordem.push("email");
      return { ok: false };
    });

    await enviarPelosCanais({
      alvo,
      // De propósito na ordem inversa.
      canais: { sms: true, whatsapp: true, email: true },
      texto: "Oi",
      cascata: true
    });

    expect(ordem).toEqual(["email", "whatsapp", "sms"]);
  });
});

describe("um canal que falha não derruba o outro", () => {
  it("o e-mail estourando ainda deixa o SMS sair", async () => {
    enviarEmail.mockResolvedValue({
      ok: false,
      motivo: "recusado_pelo_provedor",
      detalhe: "535"
    });

    const r = await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { email: true, sms: true },
      cascata: true
    });

    expect(r.email?.motivo).toBe("recusado");
    expect(r.email?.detalhe).toBe("535");
    expect(r.sms?.ok).toBe(true);
  });

  it("descadastro de e-mail é relatado como tal, não como falha genérica", async () => {
    // "descadastrado" pede uma ação diferente de "recusado": não adianta
    // reenviar, e a loja precisa saber disso.
    enviarEmail.mockResolvedValue({ ok: false, motivo: "descadastrado" });

    const r = await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { email: true },
      cascata: true
    });

    expect(r.email?.motivo).toBe("descadastrado");
  });
});

describe("template só fora da janela: é dinheiro, não estilo", () => {
  /*
   * Dentro da janela de 24h a mensagem de atendimento não abre conversa
   * cobrada; o template abre. Numa régua o template é configurado UMA vez e
   * valeria para toda cobrança — inclusive a dos clientes que escreveram hoje,
   * que sairia de graça.
   *
   * O mock de `Message.findOne` devolve uma entrada de agora, ou seja, janela
   * ABERTA.
   */
  const enviarTemplate = require("../../TemplateServices/EnviarTemplatePeloCanal")
    .default;

  it("com a janela aberta, a régua manda TEXTO LIVRE mesmo tendo template", async () => {
    await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { whatsapp: true },
      template: { name: "cobranca_atraso" },
      templateSoForaDaJanela: true
    });

    expect(enviarWhatsapp).toHaveBeenCalledTimes(1);
  });

  it("no disparo MANUAL o template escolhido pela pessoa é respeitado", async () => {
    // Ali alguém escolheu aquele template na tela, olhando para a conversa.
    const chamadasAntes = enviarWhatsapp.mock.calls.length;

    await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { whatsapp: true },
      template: { name: "cobranca_atraso" }
    });

    // Não caiu no texto livre: foi pelo caminho do template.
    expect(enviarWhatsapp.mock.calls.length).toBe(chamadasAntes);
  });

  it("sem template, a régua manda texto livre como sempre", async () => {
    await enviarPelosCanais({
      alvo,
      texto: "Oi",
      canais: { whatsapp: true },
      templateSoForaDaJanela: true
    });

    expect(enviarWhatsapp).toHaveBeenCalled();
  });

  it("o módulo do template existe (o mock está de pé)", () => {
    expect(typeof enviarTemplate).toBe("function");
  });
});

describe("sem contato não há para quem mandar", () => {
  it("todos os canais respondem sem_contato", async () => {
    const r = await enviarPelosCanais({
      alvo: { ...alvo, contactId: null, contact: null },
      texto: "Oi",
      canais: { email: true, sms: true },
      cascata: false
    });

    expect(r.email?.motivo).toBe("sem_contato");
    expect(r.sms?.motivo).toBe("sem_contato");
    expect(enviarEmail).not.toHaveBeenCalled();
    expect(enviarSms).not.toHaveBeenCalled();
  });
});
