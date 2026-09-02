jest.mock("axios", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import axios from "axios";
import RegistrarNumeroNaNuvemService from "../RegistrarNumeroNaNuvemService";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const conexao = (extra: any = {}) =>
  ({
    id: 42,
    channel: "official",
    officialPhoneNumberId: "PN1",
    officialAccessToken: "EAA...",
    officialCoexistence: true,
    update: jest.fn(),
    ...extra
  } as any);

/**
 * `toThrow(AppError)` NAO funciona neste projeto: o AppError nao estende Error
 * e o jest relata "did not throw" mesmo com a promessa rejeitada. Por isso
 * `.catch(e => e)` + toBeInstanceOf.
 */
const erroDe = (p: Promise<unknown>) => p.then(() => null).catch(e => e);

beforeEach(() => {
  jest.clearAllMocks();
  mock(axios.post).mockResolvedValue({ data: { success: true } });
});

describe("RegistrarNumeroNaNuvemService", () => {
  it("chama o /register com messaging_product e PIN", async () => {
    await RegistrarNumeroNaNuvemService(conexao());

    const [url, body, cfg] = mock(axios.post).mock.calls[0];
    expect(url).toContain("/PN1/register");
    expect(body).toEqual({ messaging_product: "whatsapp", pin: "000000" });
    expect(cfg.headers.Authorization).toBe("Bearer EAA...");
  });

  it("desliga a Coexistencia depois de registrar", async () => {
    /*
     * O numero saiu do app do celular. Sem gravar isso, a tela seguiria
     * oferecendo a importacao do historico do app — que a Meta recusa com
     * #131000 — e o selo continuaria dizendo "Coexistencia ativa".
     */
    const c = conexao();
    await RegistrarNumeroNaNuvemService(c);

    expect(c.update).toHaveBeenCalledWith({ officialCoexistence: false });
  });

  it("a falha SOBE, com a mensagem da Meta", async () => {
    /*
     * O oposto do best-effort de antes: o registro era um passo escondido no
     * meio do onboarding, e agora e o unico efeito do botao que a pessoa
     * apertou. A mensagem da Meta distingue "ja registrado" de "PIN incorreto".
     */
    mock(axios.post).mockRejectedValue({
      response: { data: { error: { message: "Phone number already registered" } } }
    });

    const err = await erroDe(RegistrarNumeroNaNuvemService(conexao()));

    expect(err).toBeInstanceOf(AppError);
    expect(err.message).toBe("Phone number already registered");
  });

  it("nao marca a conexao quando a Meta recusa", async () => {
    mock(axios.post).mockRejectedValue({ message: "timeout" });
    const c = conexao();

    await erroDe(RegistrarNumeroNaNuvemService(c));

    expect(c.update).not.toHaveBeenCalled();
  });

  it("recusa canal que nao e o oficial, sem falar com a Meta", async () => {
    const err = await erroDe(
      RegistrarNumeroNaNuvemService(conexao({ channel: "uazapi" }))
    );

    expect(err).toBeInstanceOf(AppError);
    expect(mock(axios.post)).not.toHaveBeenCalled();
  });

  it("recusa conexao sem numero ou sem token, sem falar com a Meta", async () => {
    const semNumero = await erroDe(
      RegistrarNumeroNaNuvemService(conexao({ officialPhoneNumberId: null }))
    );
    const semToken = await erroDe(
      RegistrarNumeroNaNuvemService(conexao({ officialAccessToken: null }))
    );

    expect(semNumero).toBeInstanceOf(AppError);
    expect(semToken).toBeInstanceOf(AppError);
    expect(mock(axios.post)).not.toHaveBeenCalled();
  });
});
