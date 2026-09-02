import SendSmsService from "../SendSmsService";
import RegistrarEnvioDeSmsService from "../RegistrarEnvioDeSmsService";
import { obterProvedorDaEmpresa } from "../smsProvider";
import { debitar, estornar, obterOuCriarSaldo } from "../SmsBalanceService";
import { estaBloqueado } from "../SmsOptOutService";

jest.mock("../smsProvider");
jest.mock("../RegistrarEnvioDeSmsService");
jest.mock("../SmsBalanceService");
jest.mock("../SmsOptOutService", () => ({
  estaBloqueado: jest.fn(),
  normalizar: (n: string) => String(n).replace(/\D/g, "")
}));

const mockProvedor = obterProvedorDaEmpresa as jest.Mock;
const mockDebitar = debitar as jest.Mock;
const mockEstornar = estornar as jest.Mock;
const mockSaldo = obterOuCriarSaldo as jest.Mock;
const mockBloqueado = estaBloqueado as jest.Mock;
const mockRegistrar = RegistrarEnvioDeSmsService as jest.Mock;

const NUMERO = "5511999998888";

const provedorFalso = (respostaDoEnvio: any = { ok: true, idExterno: "x1" }) => ({
  nome: "comtele",
  enviar: jest.fn().mockResolvedValue(respostaDoEnvio),
  consultarSaldo: jest.fn()
});

describe("SendSmsService — conta do cliente (BYOA) × conta da plataforma", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBloqueado.mockResolvedValue(false);
    mockDebitar.mockResolvedValue({ ok: true, balanceAfter: 10 });
    mockSaldo.mockResolvedValue({ senderName: "REVENDA" });
  });

  /*
   * O ponto central do modelo BYOA: a empresa contratou o provedor e paga
   * direto a ele. Debitar segmentos aqui bloquearia envio que o cliente JÁ
   * pagou — e o teto diário existe, textualmente, para proteger a conta
   * master da Destaque-se, que neste caminho não está em jogo.
   */
  describe("com a conta do cliente", () => {
    it("NÃO debita o saldo do CRM", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({
        provedor: p,
        contaDoCliente: true,
        senderName: "LOJA"
      });

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(true);
      expect(mockDebitar).not.toHaveBeenCalled();
    });

    it("usa o remetente da INTEGRAÇÃO, não o da revenda", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({
        provedor: p,
        contaDoCliente: true,
        senderName: "LOJA"
      });

      await SendSmsService({ companyId: 21, numero: NUMERO, texto: "ola" });

      expect(p.enviar).toHaveBeenCalledWith(
        expect.objectContaining({ remetente: "LOJA" })
      );
      // Nem chega a ler o saldo da revenda.
      expect(mockSaldo).not.toHaveBeenCalled();
    });

    it("recusa do provedor NÃO gera estorno — não houve débito", async () => {
      const p = provedorFalso({ ok: false, erro: "sem credito" });
      mockProvedor.mockResolvedValue({
        provedor: p,
        contaDoCliente: true,
        senderName: null
      });

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(false);
      expect(r.motivo).toBe("recusado_pelo_provedor");
      expect(mockEstornar).not.toHaveBeenCalled();
    });

    /*
     * O descadastro é exigência da Anatel e da LGPD, não controle financeiro:
     * ele NÃO entra na ressalva do BYOA.
     */
    it("continua respeitando o descadastro", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p, contaDoCliente: true });
      mockBloqueado.mockResolvedValue(true);

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.motivo).toBe("descadastrado");
      expect(p.enviar).not.toHaveBeenCalled();
    });
  });

  describe("com a conta da plataforma (revenda), nada muda", () => {
    it("debita antes de enviar", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p, contaDoCliente: false });

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(true);
      expect(mockDebitar).toHaveBeenCalled();
    });

    it("sem saldo, não envia", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p, contaDoCliente: false });
      mockDebitar.mockResolvedValue({ ok: false, motivo: "sem_saldo" });

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(false);
      expect(r.motivo).toBe("sem_saldo");
      expect(p.enviar).not.toHaveBeenCalled();
    });

    it("recusa do provedor estorna", async () => {
      const p = provedorFalso({ ok: false, erro: "recusado" });
      mockProvedor.mockResolvedValue({ provedor: p, contaDoCliente: false });

      await SendSmsService({ companyId: 21, numero: NUMERO, texto: "ola" });

      expect(mockEstornar).toHaveBeenCalled();
    });

    it("usa o remetente do saldo da revenda", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p, contaDoCliente: false });

      await SendSmsService({ companyId: 21, numero: NUMERO, texto: "ola" });

      expect(p.enviar).toHaveBeenCalledWith(
        expect.objectContaining({ remetente: "REVENDA" })
      );
    });
  });

  it("número curto é recusado antes de tocar em provedor ou saldo", async () => {
    const r = await SendSmsService({
      companyId: 21,
      numero: "1199",
      texto: "ola"
    });

    expect(r.motivo).toBe("numero_invalido");
    expect(mockProvedor).not.toHaveBeenCalled();
    expect(mockDebitar).not.toHaveBeenCalled();
  });
});

/*
 * A linha em `SmsMessages`, que é o que o log NÃO é: ele some.
 *
 * É ela que o webhook de status do provedor vai encontrar depois — o
 * Dizparos não tem endpoint para perguntar o que saiu, só devolve evento.
 */
describe("o registro do envio", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBloqueado.mockResolvedValue(false);
    mockDebitar.mockResolvedValue({ ok: true, balanceAfter: 10 });
    mockSaldo.mockResolvedValue({ senderName: "REVENDA" });
    mockRegistrar.mockResolvedValue(null);
  });

  it("guarda a referência do provedor, que é o que amarra o status depois", async () => {
    mockProvedor.mockResolvedValue({
      provedor: provedorFalso({ ok: true, idExterno: "sms_msg_abc" }),
      contaDoCliente: true,
      senderName: "LOJA"
    });

    await SendSmsService({
      companyId: 21,
      numero: NUMERO,
      texto: "ola",
      campaignId: 9
    });

    expect(mockRegistrar).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 21,
        provider: "comtele",
        numero: NUMERO,
        reference: "sms_msg_abc",
        campaignId: 9
      })
    );
  });

  /*
   * A recusa DO PROVEDOR vira linha: ela é a resposta à pergunta "por que o
   * cliente não recebeu?", e é exatamente ela que alguém vem procurar.
   */
  it("a recusa do provedor também vira linha, com o motivo", async () => {
    mockProvedor.mockResolvedValue({
      provedor: provedorFalso({ ok: false, erro: "lista negra" }),
      contaDoCliente: true,
      senderName: "LOJA"
    });

    await SendSmsService({ companyId: 21, numero: NUMERO, texto: "ola" });

    expect(mockRegistrar).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "rejeitado",
        statusDetail: "lista negra"
      })
    );
  });

  /*
   * O que é barrado ANTES do provedor não vira linha: não houve mensagem, e
   * esses caminhos já têm registro próprio.
   */
  it("número descadastrado não vira linha", async () => {
    mockBloqueado.mockResolvedValue(true);
    mockProvedor.mockResolvedValue({
      provedor: provedorFalso(),
      contaDoCliente: true
    });

    const r = await SendSmsService({
      companyId: 21,
      numero: NUMERO,
      texto: "ola"
    });

    expect(r.motivo).toBe("descadastrado");
    expect(mockRegistrar).not.toHaveBeenCalled();
  });

});
