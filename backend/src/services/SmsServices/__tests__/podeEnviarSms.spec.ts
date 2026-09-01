/*
 * "Esta empresa consegue mandar SMS?" — a pergunta que decide se o canal SMS
 * aparece na tela de campanha.
 *
 * Ela tem TRÊS partes e elas moravam espalhadas: a conta própria (BYOA), o
 * interruptor da revenda e o provedor configurado no servidor. A tela
 * combinava as duas últimas e ignorava a primeira, então uma empresa com
 * conta própria e funcionando via o canal como "não contratado".
 *
 * Nada aqui é mockado além dos dois MODELS: a montagem do provedor a partir
 * do nome gravado é parte do que se quer provar — é ela que manda um
 * `provider` desconhecido para o simulado.
 */
const integracaoFindOne = jest.fn();
const saldoFindOne = jest.fn();

jest.mock("../../../models/SmsIntegration", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => integracaoFindOne(...a) }
}));

jest.mock("../../../models/SmsBalance", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => saldoFindOne(...a) }
}));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import { podeEnviarSms } from "../smsProvider";

const PROVEDOR_DA_PLATAFORMA = process.env.SMS_PROVIDER;

describe("podeEnviarSms", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    integracaoFindOne.mockResolvedValue(null);
    saldoFindOne.mockResolvedValue(null);
    process.env.SMS_PROVIDER = "simulado";
  });

  afterAll(() => {
    process.env.SMS_PROVIDER = PROVEDOR_DA_PLATAFORMA;
  });

  describe("com conta própria (BYOA)", () => {
    it("pode enviar, e a revenda não é nem consultada", async () => {
      integracaoFindOne.mockResolvedValue({
        provider: "dizparos",
        apiKey: "chave",
        routeId: null
      });

      const r = await podeEnviarSms(1);

      expect(r.podeEnviar).toBe(true);
      expect(r.contaDoCliente).toBe(true);
      expect(r.provedor).toBe("dizparos");
      // O interruptor da revenda não manda em quem tem conta própria: era
      // exatamente ele que travava a empresa 10.
      expect(saldoFindOne).not.toHaveBeenCalled();
    });

    it("a Comtele também", async () => {
      integracaoFindOne.mockResolvedValue({
        provider: "comtele",
        apiKey: "chave",
        routeId: 16
      });

      const r = await podeEnviarSms(10);

      expect(r.podeEnviar).toBe(true);
      expect(r.provedor).toBe("comtele");
    });

    /*
     * `montarProvedor` cai no simulado quando o `provider` gravado é
     * desconhecido. Essa empresa tem de aparecer como incapaz de enviar, e não
     * como pronta — senão a campanha marcaria os contatos como entregues e
     * nenhum telefone tocaria.
     */
    it("provedor desconhecido cai no simulado e NÃO envia", async () => {
      integracaoFindOne.mockResolvedValue({
        provider: "provedor-que-nao-existe",
        apiKey: "chave",
        routeId: null
      });

      const r = await podeEnviarSms(1);

      expect(r.podeEnviar).toBe(false);
      expect(r.motivo).toBe("provedor_de_teste");
    });

    it("integração sem chave não é conta própria", async () => {
      integracaoFindOne.mockResolvedValue({ provider: "comtele", apiKey: null });
      saldoFindOne.mockResolvedValue({ enabled: false });

      const r = await podeEnviarSms(1);

      expect(r.contaDoCliente).toBe(false);
      expect(r.motivo).toBe("sem_conta");
    });
  });

  describe("sem conta própria", () => {
    it("revenda desligada não envia, e o motivo é a conta que falta", async () => {
      saldoFindOne.mockResolvedValue({ enabled: false });

      const r = await podeEnviarSms(10);

      expect(r.podeEnviar).toBe(false);
      expect(r.contaDoCliente).toBe(false);
      expect(r.motivo).toBe("sem_conta");
    });

    it("sem linha nenhuma de saldo também não envia", async () => {
      expect((await podeEnviarSms(99)).motivo).toBe("sem_conta");
    });

    /*
     * O caso que produzia campanha muda: o provedor da plataforma em produção
     * é o `simulado`, que registra no log e devolve sucesso. Contado como
     * "pronto", a campanha inteira sairia no vazio.
     */
    it("revenda ligada com o provedor SIMULADO não conta como pronta", async () => {
      saldoFindOne.mockResolvedValue({ enabled: true });

      const r = await podeEnviarSms(1);

      expect(r.podeEnviar).toBe(false);
      expect(r.motivo).toBe("provedor_de_teste");
    });

    it("revenda ligada com provedor de verdade envia", async () => {
      process.env.SMS_PROVIDER = "comtele";
      saldoFindOne.mockResolvedValue({ enabled: true });

      const r = await podeEnviarSms(1);

      expect(r.podeEnviar).toBe(true);
      expect(r.provedor).toBe("comtele");
      expect(r.motivo).toBeUndefined();
    });
  });
});
