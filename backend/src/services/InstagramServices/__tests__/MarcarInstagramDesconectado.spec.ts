jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
jest.mock("../AvisarConexaoCaiuService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined)
}));

import marcar, { ehTokenInvalidoDaMeta } from "../MarcarInstagramDesconectadoService";
import avisarConexaoCaiu from "../AvisarConexaoCaiuService";
import { getIO } from "../../../libs/socket";

const erro = (code: number) => ({ response: { data: { error: { code } } } });

describe("MarcarInstagramDesconectadoSeTokenInvalido", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getIO as jest.Mock).mockReturnValue({
      to: () => ({ emit: jest.fn() })
    });
  });

  it("reconhece só o 190", () => {
    expect(ehTokenInvalidoDaMeta(erro(190))).toBe(true);
    expect(ehTokenInvalidoDaMeta(erro(10))).toBe(false);
    expect(ehTokenInvalidoDaMeta(new Error("timeout"))).toBe(false);
  });

  it("no 190 desconecta, apaga o token e avisa os admins", async () => {
    const update = jest.fn();
    const w: any = { id: 1, companyId: 5, status: "CONNECTED", instagramAccessToken: "t", update };
    await marcar(w, erro(190));
    expect(update).toHaveBeenCalledWith({
      status: "DISCONNECTED",
      instagramAccessToken: null,
      instagramTokenExpiresAt: null
    });
    expect(avisarConexaoCaiu).toHaveBeenCalledTimes(1);
  });

  it("outro erro não mexe na conexão", async () => {
    const update = jest.fn();
    const w: any = { id: 1, companyId: 5, status: "CONNECTED", instagramAccessToken: "t", update };
    await marcar(w, erro(10));
    expect(update).not.toHaveBeenCalled();
    expect(avisarConexaoCaiu).not.toHaveBeenCalled();
  });

  it("já desconectada e sem token: não avisa de novo", async () => {
    const update = jest.fn();
    const w: any = { id: 1, companyId: 5, status: "DISCONNECTED", instagramAccessToken: null, update };
    await marcar(w, erro(190));
    expect(update).not.toHaveBeenCalled();
    expect(avisarConexaoCaiu).not.toHaveBeenCalled();
  });
});
