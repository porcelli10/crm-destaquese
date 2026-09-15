jest.mock("../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../services/ApiTokenServices/ApiTokenService", () => ({
  __esModule: true,
  resolverConexaoDoToken: jest.fn()
}));

import tokenAuth from "../tokenAuth";
import Whatsapp from "../../models/Whatsapp";
import { resolverConexaoDoToken } from "../../services/ApiTokenServices/ApiTokenService";

const m = (fn: unknown) => fn as jest.Mock;

const chamar = async (authorization?: string) => {
  const req: any = { headers: { authorization }, params: { id: "deve-sumir" } };
  const next = jest.fn();
  const erro = await tokenAuth(req, {} as any, next).catch(e => e);
  return { req, next, erro };
};

beforeEach(() => jest.clearAllMocks());

describe("tokenAuth", () => {
  it("token da CONEXÃO continua como sempre: acha pelo Whatsapps.token", async () => {
    m(Whatsapp.findOne).mockResolvedValue({ id: 34 });

    const { req, next } = await chamar("Bearer 55502219-8478-4941-9e5c-7a0781a0a7ab");

    expect(next).toHaveBeenCalled();
    expect(req.params).toEqual({ whatsappId: "34" });
    expect(resolverConexaoDoToken).not.toHaveBeenCalled();
  });

  it("token de API (crm_…) NÃO consulta Whatsapps.token: resolve pelo serviço", async () => {
    m(resolverConexaoDoToken).mockResolvedValue({ whatsappId: 33, companyId: 21 });

    const { req, next } = await chamar("Bearer crm_0123456789abcdef0123456789abcdef");

    expect(next).toHaveBeenCalled();
    expect(req.params).toEqual({ whatsappId: "33" });
    expect(Whatsapp.findOne).not.toHaveBeenCalled();
  });

  it("token de API revogado ou inexistente é 401, igual ao de conexão errado", async () => {
    m(resolverConexaoDoToken).mockResolvedValue(null);
    const a = await chamar("Bearer crm_0123456789abcdef0123456789abcdef");
    expect(a.erro.statusCode).toBe(401);
    expect(a.next).not.toHaveBeenCalled();

    m(Whatsapp.findOne).mockResolvedValue(null);
    const b = await chamar("Bearer nao-existe");
    expect(b.erro.statusCode).toBe(401);
  });

  it("token vazio é 401 sem consultar nada", async () => {
    const { erro } = await chamar("Bearer ");
    expect(erro.statusCode).toBe(401);
    expect(Whatsapp.findOne).not.toHaveBeenCalled();
    expect(resolverConexaoDoToken).not.toHaveBeenCalled();
  });
});
