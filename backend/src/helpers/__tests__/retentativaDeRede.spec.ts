jest.mock("../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));

import {
  comRetentativaDeRede,
  ehFalhaDefinitiva
} from "../retentativaDeRede";
import { logger } from "../../utils/logger";

const mock = (fn: any) => fn as jest.Mock;

/** Sem espera de verdade — o que se testa é quantas vezes tentou, não o relógio. */
const SEM_ESPERA = { descricao: "teste", esperas: [0, 0] };

/** Falha de rede: nunca houve resposta HTTP. É o caso do `AggregateError`. */
const falhaDeRede = () => new Error("AggregateError");

const respostaHttp = (status: number) => {
  const err: any = new Error(`HTTP ${status}`);
  err.response = { status };
  return err;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("quando vale insistir", () => {
  it("devolve o valor sem retentar quando dá certo de primeira", async () => {
    const operacao = jest.fn().mockResolvedValue("arquivo.jpeg");

    const r = await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(r).toBe("arquivo.jpeg");
    expect(operacao).toHaveBeenCalledTimes(1);
  });

  it("falha de rede na primeira, sucesso na segunda — a mídia se salva", async () => {
    /*
     * É exatamente o caso medido em produção: 2 perdas por dia, todas
     * `AggregateError` ao alcançar o CDN da Meta. Antes disto, a mensagem era
     * gravada sem mediaUrl e virava um balão vazio na conversa, para sempre.
     */
    const operacao = jest
      .fn()
      .mockRejectedValueOnce(falhaDeRede())
      .mockResolvedValue("arquivo.jpeg");

    const r = await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(r).toBe("arquivo.jpeg");
    expect(operacao).toHaveBeenCalledTimes(2);
  });

  it("insiste até o limite e só então desiste", async () => {
    const operacao = jest.fn().mockRejectedValue(falhaDeRede());

    const r = await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(r).toBeNull();
    expect(operacao).toHaveBeenCalledTimes(3);
  });

  it("429 e 408 são transitórios, apesar de virem com resposta", async () => {
    const limite = jest
      .fn()
      .mockRejectedValueOnce(respostaHttp(429))
      .mockResolvedValue("ok");
    const timeout = jest
      .fn()
      .mockRejectedValueOnce(respostaHttp(408))
      .mockResolvedValue("ok");

    expect(await comRetentativaDeRede(limite, SEM_ESPERA)).toBe("ok");
    expect(await comRetentativaDeRede(timeout, SEM_ESPERA)).toBe("ok");
    expect(limite).toHaveBeenCalledTimes(2);
    expect(timeout).toHaveBeenCalledTimes(2);
  });
});

describe("quando insistir só faz perder tempo", () => {
  it("não retenta erro definitivo da outra ponta (404)", async () => {
    /*
     * Mídia apagada ou id inválido responde a mesma coisa na segunda vez, e a
     * URL da Meta expira em minutos: insistir gasta a janela que a próxima
     * mídia da fila vai precisar.
     */
    const operacao = jest.fn().mockRejectedValue(respostaHttp(404));

    const r = await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(r).toBeNull();
    expect(operacao).toHaveBeenCalledTimes(1);
  });

  it("não retenta 401 — token sem acesso não melhora sozinho", async () => {
    const operacao = jest.fn().mockRejectedValue(respostaHttp(401));

    await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(operacao).toHaveBeenCalledTimes(1);
  });

  it("retenta 5xx — o problema é do outro lado e pode passar", async () => {
    const operacao = jest
      .fn()
      .mockRejectedValueOnce(respostaHttp(503))
      .mockResolvedValue("ok");

    expect(await comRetentativaDeRede(operacao, SEM_ESPERA)).toBe("ok");
    expect(operacao).toHaveBeenCalledTimes(2);
  });

  it("null da operação é resultado legítimo, não falha", async () => {
    /*
     * `getOfficialMediaUrl` devolvendo url vazia significa que a Meta não tem
     * a mídia — repetir a chamada devolveria a mesma coisa.
     */
    const operacao = jest.fn().mockResolvedValue(null);

    const r = await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(r).toBeNull();
    expect(operacao).toHaveBeenCalledTimes(1);
  });
});

describe("o log conta o que aconteceu", () => {
  it("avisa a cada tentativa perdida e registra erro só ao desistir", async () => {
    const operacao = jest.fn().mockRejectedValue(falhaDeRede());

    await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(mock(logger.warn)).toHaveBeenCalledTimes(2);
    expect(mock(logger.error)).toHaveBeenCalledTimes(1);
    expect(mock(logger.error).mock.calls[0][0]).toContain("desistindo");
  });

  it("registra quando a retentativa salvou a mídia", async () => {
    /*
     * Sem esta linha, a retentativa funcionando fica invisível e ninguém sabe
     * se ela está sendo exercitada.
     */
    const operacao = jest
      .fn()
      .mockRejectedValueOnce(falhaDeRede())
      .mockResolvedValue("arquivo.jpeg");

    await comRetentativaDeRede(operacao, SEM_ESPERA);

    expect(mock(logger.info)).toHaveBeenCalledTimes(1);
    expect(mock(logger.info).mock.calls[0][0]).toContain("tentativa 2");
  });

  it("não polui o log quando deu certo de primeira", async () => {
    await comRetentativaDeRede(jest.fn().mockResolvedValue("ok"), SEM_ESPERA);

    expect(mock(logger.info)).not.toHaveBeenCalled();
    expect(mock(logger.warn)).not.toHaveBeenCalled();
    expect(mock(logger.error)).not.toHaveBeenCalled();
  });
});

describe("ehFalhaDefinitiva", () => {
  it("sem resposta HTTP = transitório", () => {
    expect(ehFalhaDefinitiva(falhaDeRede())).toBe(false);
  });

  it("4xx = definitivo, menos 408 e 429", () => {
    expect(ehFalhaDefinitiva(respostaHttp(400))).toBe(true);
    expect(ehFalhaDefinitiva(respostaHttp(404))).toBe(true);
    expect(ehFalhaDefinitiva(respostaHttp(408))).toBe(false);
    expect(ehFalhaDefinitiva(respostaHttp(429))).toBe(false);
  });

  it("5xx = transitório", () => {
    expect(ehFalhaDefinitiva(respostaHttp(500))).toBe(false);
    expect(ehFalhaDefinitiva(respostaHttp(503))).toBe(false);
  });
});
