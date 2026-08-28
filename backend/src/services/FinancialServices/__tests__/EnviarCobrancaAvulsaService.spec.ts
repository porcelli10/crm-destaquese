jest.mock("../../../models/FinancialEntry", () => ({
  __esModule: true,
  default: { create: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../CobrancaSettingsService", () => ({
  __esModule: true,
  obterMensagemDeCobranca: jest.fn()
}));
jest.mock("../EnviarCobrancaService", () => ({
  __esModule: true,
  default: jest.fn(),
  enviarPelosCanais: jest.fn()
}));

import EnviarCobrancaAvulsaService, {
  paraValor
} from "../EnviarCobrancaAvulsaService";
import AppError from "../../../errors/AppError";
import Company from "../../../models/Company";
import Contact from "../../../models/Contact";
import FinancialEntry from "../../../models/FinancialEntry";
import EnviarCobrancaService, {
  enviarPelosCanais
} from "../EnviarCobrancaService";
import { obterMensagemDeCobranca } from "../CobrancaSettingsService";

const mock = (fn: any) => fn as jest.Mock;
const capturar = (p: Promise<unknown>) => p.catch(e => e);

const EMPRESA = 23;
const CANAIS = { whatsapp: true };

beforeEach(() => {
  jest.clearAllMocks();
  mock(Contact.findOne).mockResolvedValue({
    id: 9,
    name: "Erick Souza",
    number: "5511999998888"
  });
  mock(Company.findByPk).mockResolvedValue({ id: EMPRESA, name: "Word Tech" });
  mock(FinancialEntry.create).mockImplementation(async (d: any) => ({
    id: 500,
    ...d
  }));
  mock(EnviarCobrancaService).mockResolvedValue({
    whatsapp: { ok: true },
    chargeCount: 1,
    lastChargedAt: new Date()
  });
  mock(enviarPelosCanais).mockResolvedValue({ whatsapp: { ok: true } });
  mock(obterMensagemDeCobranca).mockResolvedValue("Oi {{primeiroNome}}, {{valor}}");
});

describe("com o interruptor LIGADO, vira conta a receber", () => {
  it("cria o lancamento EM ABERTO e delega o envio", async () => {
    /*
     * Delegar em vez de repetir o envio e o que garante que a cobranca avulsa
     * e a do Caixa se comportem igual — mesma janela de 24h, mesmo carimbo.
     */
    const r = await EnviarCobrancaAvulsaService({
      companyId: EMPRESA,
      userId: 7,
      contactId: 9,
      canais: CANAIS,
      lancarNoCaixa: true,
      valor: "120,50",
      vencimento: "2026-09-05",
      descricao: "vidro 15 pm"
    });

    const criado = mock(FinancialEntry.create).mock.calls[0][0];
    expect(criado.type).toBe("receita");
    expect(criado.amount).toBe(120.5);
    expect(criado.dueDate).toBe("2026-09-05");
    expect(criado.contactId).toBe(9);
    // Em aberto: quem esta cobrando ainda nao recebeu. E o oposto do
    // recebivel da O.S., que nasce pago.
    expect(criado.paidAt).toBeNull();

    expect(EnviarCobrancaService).toHaveBeenCalled();
    expect(mock(EnviarCobrancaService).mock.calls[0][0].entryId).toBe(500);
    expect(r.entryId).toBe(500);
    // sem segunda copia do despacho
    expect(enviarPelosCanais).not.toHaveBeenCalled();
  });

  it("sem valor, recusa em vez de lancar R$ 0", async () => {
    const e: any = await capturar(
      EnviarCobrancaAvulsaService({
        companyId: EMPRESA,
        contactId: 9,
        canais: CANAIS,
        lancarNoCaixa: true,
        valor: ""
      })
    );

    expect(e).toBeInstanceOf(AppError);
    expect(e.message).toMatch(/valor/i);
    expect(FinancialEntry.create).not.toHaveBeenCalled();
  });

  it("o lancamento FICA mesmo quando nada saiu", async () => {
    /*
     * Apaga-lo na falha perderia a divida que a pessoa acabou de registrar por
     * causa de uma janela de 24h fechada — e ela digitaria tudo de novo.
     */
    mock(EnviarCobrancaService).mockResolvedValue({
      whatsapp: { ok: false, motivo: "janela_fechada" },
      chargeCount: 0,
      lastChargedAt: null
    });

    const r = await EnviarCobrancaAvulsaService({
      companyId: EMPRESA,
      contactId: 9,
      canais: CANAIS,
      lancarNoCaixa: true,
      valor: 100
    });

    expect(FinancialEntry.create).toHaveBeenCalled();
    expect(r.entryId).toBe(500);
    expect(r.whatsapp?.ok).toBe(false);
  });
});

describe("com o interruptor DESLIGADO, e so a mensagem", () => {
  it("nao cria lancamento nenhum", async () => {
    const r = await EnviarCobrancaAvulsaService({
      companyId: EMPRESA,
      contactId: 9,
      canais: CANAIS,
      lancarNoCaixa: false,
      valor: 100,
      descricao: "conserto"
    });

    expect(FinancialEntry.create).not.toHaveBeenCalled();
    expect(EnviarCobrancaService).not.toHaveBeenCalled();
    expect(enviarPelosCanais).toHaveBeenCalled();
    expect(r.whatsapp?.ok).toBe(true);
  });

  it("nao afirma historico que nao existe", async () => {
    // Sem lancamento nao ha onde guardar "cobrado 1x".
    const r = await EnviarCobrancaAvulsaService({
      companyId: EMPRESA,
      contactId: 9,
      canais: CANAIS,
      lancarNoCaixa: false,
      valor: 100
    });

    expect(r.chargeCount).toBe(0);
    expect(r.lastChargedAt).toBeNull();
  });

  it("sem valor NAO e recusado: aqui o valor e opcional", async () => {
    /*
     * "Voce tem um valor em aberto" e uma cobranca legitima quando o numero ja
     * foi combinado na conversa. Exigir valor aqui obrigaria a inventar um.
     */
    const r = await EnviarCobrancaAvulsaService({
      companyId: EMPRESA,
      contactId: 9,
      canais: CANAIS,
      lancarNoCaixa: false
    });

    expect(r.whatsapp?.ok).toBe(true);
  });
});

describe("guardas", () => {
  it("o companyId entra na BUSCA do contato", async () => {
    // Um id solto cobraria o cliente de outra empresa do CRM.
    await EnviarCobrancaAvulsaService({
      companyId: EMPRESA,
      contactId: 9,
      canais: CANAIS,
      lancarNoCaixa: false
    });

    expect(mock(Contact.findOne).mock.calls[0][0].where).toEqual({
      id: 9,
      companyId: EMPRESA
    });
  });

  it("contato de outra empresa da 404", async () => {
    mock(Contact.findOne).mockResolvedValue(null);

    const e = await capturar(
      EnviarCobrancaAvulsaService({
        companyId: EMPRESA,
        contactId: 9,
        canais: CANAIS,
        lancarNoCaixa: false
      })
    );

    expect(e).toBeInstanceOf(AppError);
  });

  it("nenhum canal escolhido", async () => {
    const e = await capturar(
      EnviarCobrancaAvulsaService({
        companyId: EMPRESA,
        contactId: 9,
        canais: {},
        lancarNoCaixa: false
      })
    );

    expect(e).toBeInstanceOf(AppError);
  });

  it("sem cliente escolhido", async () => {
    const e = await capturar(
      EnviarCobrancaAvulsaService({
        companyId: EMPRESA,
        contactId: 0 as any,
        canais: CANAIS
      })
    );

    expect(e).toBeInstanceOf(AppError);
  });
});

describe("paraValor", () => {
  it("aceita as duas grafias de numero", () => {
    /*
     * "1.234,56" e o que o campo brasileiro produz; "1234.56" e o que um
     * formulario em ingles manda. Recusar um dos dois derrubaria a cobranca
     * conforme o teclado de quem digitou.
     */
    expect(paraValor("1.234,56")).toBe(1234.56);
    expect(paraValor("1234.56")).toBe(1234.56);
    expect(paraValor(120)).toBe(120);
  });

  it("valor negativo vira positivo", () => {
    // O sinal quem da e o `type` do lancamento; negativo aqui somaria como
    // receita ao contrario no fluxo de caixa.
    expect(paraValor("-50")).toBe(50);
  });

  it("lixo vira zero, nunca NaN", () => {
    expect(paraValor("abc")).toBe(0);
    expect(paraValor(null)).toBe(0);
    expect(paraValor("")).toBe(0);
  });
});
