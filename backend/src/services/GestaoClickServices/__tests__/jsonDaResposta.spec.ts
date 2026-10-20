// A resposta do GestãoClick com aviso PHP antes do JSON (2026-10-20).
jest.mock("../../../models/GestaoClickIntegration", () => ({ __esModule: true, default: {} }));
import { jsonDaResposta } from "../gestaoClickClient";

describe("jsonDaResposta — o aviso PHP antes do JSON", () => {
  it("tira o JSON do fim da página de erro do CakePHP", () => {
    const bruto = '<pre class="cake-error"><b>Notice</b> (8): Undefined index: cliente_id</pre>{"code":400,"status":"error","data":[],"message":"\\u00c9 necess\\u00e1rio informar o cliente_id"}';
    expect(jsonDaResposta(bruto)).toMatchObject({ status: "error", message: "É necessário informar o cliente_id" });
  });

  it("objeto passa como veio; HTML sem JSON continua string", () => {
    expect(jsonDaResposta({ a: 1 })).toEqual({ a: 1 });
    expect(jsonDaResposta("<html>nada</html>")).toBe("<html>nada</html>");
  });
});
