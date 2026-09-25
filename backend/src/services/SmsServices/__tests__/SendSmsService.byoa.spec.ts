import SendSmsService from "../SendSmsService";
import RegistrarEnvioDeSmsService from "../RegistrarEnvioDeSmsService";
import { obterProvedorDaEmpresa } from "../smsProvider";
import { estaBloqueado } from "../SmsOptOutService";

jest.mock("../smsProvider");
jest.mock("../RegistrarEnvioDeSmsService");
jest.mock("../SmsOptOutService", () => ({
  estaBloqueado: jest.fn(),
  normalizar: (n: string) => String(n).replace(/\D/g, "")
}));

const mockProvedor = obterProvedorDaEmpresa as jest.Mock;
const mockBloqueado = estaBloqueado as jest.Mock;
const mockRegistrar = RegistrarEnvioDeSmsService as jest.Mock;

const NUMERO = "5511999998888";

const provedorFalso = (respostaDoEnvio: any = { ok: true, idExterno: "x1" }) => ({
  nome: "comtele",
  enviar: jest.fn().mockResolvedValue(respostaDoEnvio),
  consultarSaldo: jest.fn()
});

describe("SendSmsService — a conta é sempre do cliente", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBloqueado.mockResolvedValue(false);
  });

  /*
   * O ponto do modelo BYOA: a empresa contratou o provedor e paga direto a
   * ele. O CRM não mede consumo — medir bloquearia envio que o cliente JÁ
   * pagou.
   */
  describe("com a conta do cliente", () => {
    it("envia com a credencial dela", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p, senderName: "LOJA" });

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(true);
      expect(p.enviar).toHaveBeenCalled();
    });

    it("usa o remetente da INTEGRAÇÃO", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p, senderName: "LOJA" });

      await SendSmsService({ companyId: 21, numero: NUMERO, texto: "ola" });

      expect(p.enviar).toHaveBeenCalledWith(
        expect.objectContaining({ remetente: "LOJA" })
      );
    });

    it("a recusa do provedor devolve o motivo, com o detalhe", async () => {
      const p = provedorFalso({ ok: false, erro: "sem credito" });
      mockProvedor.mockResolvedValue({ provedor: p, senderName: null });

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(false);
      expect(r.motivo).toBe("recusado_pelo_provedor");
      expect(r.detalhe).toBe("sem credito");
    });

    /*
     * O descadastro é exigência da Anatel e da LGPD, não controle financeiro:
     * ele sobreviveu inteiro à remoção da revenda.
     */
    it("continua respeitando o descadastro", async () => {
      const p = provedorFalso();
      mockProvedor.mockResolvedValue({ provedor: p });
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

  /*
   * ## O ramo que a revenda ocupava
   *
   * Até 2026-09-02, empresa sem conta própria caía nas credenciais da
   * plataforma — que em produção eram `SMS_PROVIDER=simulado`. O débito
   * passava, o provedor de teste devolvia SUCESSO, e nenhum telefone tocava:
   * a campanha marcaria os contatos como entregues.
   *
   * Estes dois testes são a trava contra o retorno desse fallback.
   */
  describe("sem conta conectada", () => {
    it("não envia, e o motivo é a conta que falta", async () => {
      mockProvedor.mockResolvedValue(null);

      const r = await SendSmsService({
        companyId: 21,
        numero: NUMERO,
        texto: "ola"
      });

      expect(r.ok).toBe(false);
      expect(r.motivo).toBe("sem_conta");
      // Contou os segmentos — a tela mostra quanto TERIA custado.
      expect(r.segmentos).toBe(1);
    });

    it("não vira linha de envio: não houve mensagem", async () => {
      mockProvedor.mockResolvedValue(null);

      await SendSmsService({ companyId: 21, numero: NUMERO, texto: "ola" });

      expect(mockRegistrar).not.toHaveBeenCalled();
    });
  });

  it("número curto é recusado antes de tocar no provedor", async () => {
    const r = await SendSmsService({
      companyId: 21,
      numero: "1199",
      texto: "ola"
    });

    expect(r.motivo).toBe("numero_invalido");
    expect(mockProvedor).not.toHaveBeenCalled();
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
    mockRegistrar.mockResolvedValue(null);
  });

  it("guarda a referência do provedor, que é o que amarra o status depois", async () => {
    mockProvedor.mockResolvedValue({
      provedor: provedorFalso({ ok: true, idExterno: "sms_msg_abc" }),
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
    mockProvedor.mockResolvedValue({ provedor: provedorFalso() });

    const r = await SendSmsService({
      companyId: 21,
      numero: NUMERO,
      texto: "ola"
    });

    expect(r.motivo).toBe("descadastrado");
    expect(mockRegistrar).not.toHaveBeenCalled();
  });
});

/*
 * O teto de caracteres do provedor (2026-09-25).
 *
 * Não é o tamanho do segmento — segmento é COBRANÇA, e mensagem de dois
 * segmentos é normal. O Dizparos RECUSA acima de 159 caracteres, e quem
 * escreveu não tem como adivinhar isso olhando um contador que fala de
 * segmentos. Medido: 14 SMS de uma empresa recusados entre 15 e 25/09, todos
 * com o mesmo texto de 163 caracteres — e o motivo gravado foi a frase
 * genérica do provedor, que não diz o que corrigir.
 */
describe("o teto de caracteres do provedor", () => {
  const comTeto = (teto?: number) => ({
    nome: "dizparos",
    limiteDeCaracteres: teto,
    enviar: jest.fn().mockResolvedValue({ ok: true, idExterno: "x" }),
    consultarSaldo: jest.fn()
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockBloqueado.mockResolvedValue(false);
  });

  it("recusa ANTES de gastar a chamada, com o motivo próprio", async () => {
    const p = comTeto(159);
    mockProvedor.mockResolvedValue({ provedor: p, senderName: null });

    const r = await SendSmsService({
      companyId: 1,
      numero: NUMERO,
      texto: "x".repeat(163)
    });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("texto_longo");
    expect(p.enviar).not.toHaveBeenCalled();
  });

  it("a frase diz o tamanho, o teto e o que fazer", async () => {
    mockProvedor.mockResolvedValue({ provedor: comTeto(159), senderName: null });

    const r = await SendSmsService({
      companyId: 1,
      numero: NUMERO,
      texto: "x".repeat(163)
    });

    expect(r.detalhe).toContain("163");
    expect(r.detalhe).toContain("159");
    expect(r.detalhe).toMatch(/encurte/i);
  });

  it("NÃO vira linha em SmsMessages — nunca chegou ao provedor", async () => {
    // A régua daquela tabela é "chegou ao provedor". Gravar aqui misturaria a
    // recusa nossa com a dele, que pedem reações diferentes.
    mockProvedor.mockResolvedValue({ provedor: comTeto(159), senderName: null });

    await SendSmsService({
      companyId: 1,
      numero: NUMERO,
      texto: "x".repeat(163)
    });

    expect(mockRegistrar).not.toHaveBeenCalled();
  });

  it("no limite exato, passa", async () => {
    const p = comTeto(159);
    mockProvedor.mockResolvedValue({ provedor: p, senderName: null });

    const r = await SendSmsService({
      companyId: 1,
      numero: NUMERO,
      texto: "x".repeat(159)
    });

    expect(r.ok).toBe(true);
    expect(p.enviar).toHaveBeenCalled();
  });

  it("provedor SEM teto declarado não é limitado", async () => {
    // A Comtele não tem esse limite; cravar um número global inventaria uma
    // regra para quem não a tem.
    const p = comTeto(undefined);
    mockProvedor.mockResolvedValue({ provedor: p, senderName: null });

    const r = await SendSmsService({
      companyId: 10,
      numero: NUMERO,
      texto: "x".repeat(500)
    });

    expect(r.ok).toBe(true);
    expect(p.enviar).toHaveBeenCalled();
  });
});
