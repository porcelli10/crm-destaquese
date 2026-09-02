/*
 * "Esta empresa consegue mandar SMS?" — a pergunta que decide se o canal SMS
 * aparece na tela de campanha.
 *
 * Ela já teve TRÊS partes espalhadas: a conta própria (BYOA), o interruptor da
 * revenda e o provedor configurado no servidor. A tela combinava as duas
 * últimas e ignorava a primeira, então uma empresa com conta própria e
 * funcionando via o canal como "não contratado".
 *
 * Com a revenda removida (2026-09-02) sobraram DUAS: há conta conectada, e ela
 * aponta para um provedor que envia de verdade.
 *
 * Nada aqui é mockado além do MODEL: a montagem do provedor a partir do nome
 * gravado é parte do que se quer provar — é ela que manda um `provider`
 * desconhecido para o simulado.
 */
const integracaoFindOne = jest.fn();

jest.mock("../../../models/SmsIntegration", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => integracaoFindOne(...a) }
}));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import { podeEnviarSms } from "../smsProvider";

describe("podeEnviarSms", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    integracaoFindOne.mockResolvedValue(null);
  });

  describe("com conta própria (BYOA)", () => {
    it("pode enviar", async () => {
      integracaoFindOne.mockResolvedValue({
        provider: "dizparos",
        apiKey: "chave",
        routeId: null
      });

      const r = await podeEnviarSms(1);

      expect(r.podeEnviar).toBe(true);
      expect(r.provedor).toBe("dizparos");
      expect(r.motivo).toBeUndefined();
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
  });

  describe("sem conta própria", () => {
    it("integração sem chave não conta como conta conectada", async () => {
      integracaoFindOne.mockResolvedValue({ provider: "comtele", apiKey: null });

      const r = await podeEnviarSms(1);

      expect(r.podeEnviar).toBe(false);
      expect(r.motivo).toBe("sem_conta");
      expect(r.provedor).toBe("nenhum");
    });

    it("sem integração nenhuma, não envia", async () => {
      const r = await podeEnviarSms(99);

      expect(r.podeEnviar).toBe(false);
      expect(r.motivo).toBe("sem_conta");
    });

    /*
     * A revenda saiu, e com ela o caminho que produzia a campanha muda: sem
     * conta própria a empresa caía nas credenciais da plataforma, que em
     * produção eram `SMS_PROVIDER=simulado` — registra no log, devolve sucesso,
     * e nenhum telefone toca.
     *
     * Este teste é a trava contra o retorno daquele fallback: com a variável
     * definida, a resposta continua sendo "não há conta".
     */
    it("NÃO cai em provedor nenhum da plataforma, mesmo com SMS_PROVIDER definido", async () => {
      const antes = process.env.SMS_PROVIDER;
      process.env.SMS_PROVIDER = "comtele";
      process.env.SMS_API_KEY = "chave-da-plataforma";

      try {
        const r = await podeEnviarSms(1);

        expect(r.podeEnviar).toBe(false);
        expect(r.motivo).toBe("sem_conta");
        expect(r.provedor).toBe("nenhum");
      } finally {
        process.env.SMS_PROVIDER = antes;
        delete process.env.SMS_API_KEY;
      }
    });
  });
});
