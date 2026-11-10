jest.mock("../gestaoClickClient", () => ({ chamarGestaoClick: jest.fn() }));
jest.mock("../../../helpers/FindContactByNumber", () => jest.fn());
jest.mock("../../../models/GestaoClickIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));

import { chamarGestaoClick } from "../gestaoClickClient";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import GestaoClickIntegration from "../../../models/GestaoClickIntegration";
import ConsultarOsGestaoClickService from "../ConsultarOsGestaoClickService";

const chamar = chamarGestaoClick as jest.Mock;
const achaContato = FindContactByNumber as unknown as jest.Mock;
const integ = GestaoClickIntegration as any;

const os = (codigo: string, cliente: string, data = "2026-10-01") => ({
  codigo,
  cliente_id: cliente,
  data,
  nome_situacao: "Execução",
  valor_total: "100.00",
  equipamentos: []
});

const TEL = "5596991949455";

beforeEach(() => {
  jest.resetAllMocks();
  integ.findOne.mockResolvedValue({ id: 1 });
  integ.update.mockResolvedValue(undefined);
});

describe("ConsultarOsGestaoClickService", () => {
  it("sem integração ativa diz isso", async () => {
    integ.findOne.mockResolvedValue(null);
    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL });
    expect(r).toEqual({ ok: false, motivo: "sem_integracao" });
  });

  it("usa o vínculo gravado no contato, sem procurar o cliente na API", async () => {
    achaContato.mockResolvedValue({ gestaoClickClienteId: "9" });
    chamar.mockResolvedValue({ data: [os("1021", "9")], meta: { total_registros: 1 } });

    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL });

    expect(r.ok).toBe(true);
    expect(r.lista?.[0].numero).toBe(1021);
    expect(chamar).toHaveBeenCalledTimes(1);
    expect(chamar.mock.calls[0][2]).toBe("ordens_servicos");
    expect(chamar.mock.calls[0][3].params.cliente_id).toBe("9");
  });

  it("acha o cliente pelo telefone e grava o vínculo", async () => {
    const contato = { gestaoClickClienteId: null, update: jest.fn().mockResolvedValue(undefined) };
    achaContato.mockResolvedValue(contato);
    chamar
      .mockResolvedValueOnce({ data: [{ id: "9", celular: "(96) 9 9194-9455" }] })
      .mockResolvedValueOnce({ data: [os("1021", "9")], meta: { total_registros: 1 } });

    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL });

    expect(r.ok).toBe(true);
    expect(contato.update).toHaveBeenCalledWith({ gestaoClickClienteId: "9" });
  });

  it("cliente devolvido pelo filtro mas com outro telefone não conta", async () => {
    achaContato.mockResolvedValue(null);
    chamar.mockResolvedValue({ data: [{ id: "7", celular: "(11) 9 1111-2222" }] });

    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL });

    expect(r).toEqual({ ok: false, motivo: "sem_os_no_telefone" });
  });

  it("O.S. de OUTRO cliente pelo número: acha pelo número, só a situação (sem valor/link)", async () => {
    achaContato.mockResolvedValue({ gestaoClickClienteId: "9" });
    chamar.mockResolvedValue({ data: [os("1022", "4")] });

    const r = await ConsultarOsGestaoClickService({
      companyId: 1,
      telefone: TEL,
      numero: "1022"
    });

    expect(r.ok).toBe(true);
    expect(r.os?.numero).toBe(1022);
    expect(r.os?.status).toBe("Execução");
    expect(r.os?.valorTotal).toBeNull();
    expect(r.os?.link).toBeNull();
  });

  it("telefone sem cliente no GestãoClick: acha pelo número da O.S. (RC Tech 10/11)", async () => {
    achaContato.mockResolvedValue(null);
    chamar
      .mockResolvedValueOnce({ data: [] }) // clientes pelo telefone (1ª grafia)
      .mockResolvedValueOnce({ data: [] }) // 2ª grafia
      .mockResolvedValue({ data: [os("7776317", "63579920")] });

    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL, numero: "7776317" });

    expect(r.ok).toBe(true);
    expect(r.os?.valorTotal).toBeNull();
  });

  it("número que não existe continua nao_encontrada", async () => {
    achaContato.mockResolvedValue({ gestaoClickClienteId: "9" });
    chamar.mockResolvedValue({ data: [] });

    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL, numero: "999" });

    expect(r).toEqual({ ok: false, motivo: "nao_encontrada" });
  });

  it("devolve a O.S. pelo número quando é do dono", async () => {
    achaContato.mockResolvedValue({ gestaoClickClienteId: "9" });
    chamar.mockResolvedValue({ data: [os("1021", "9")] });

    const r = await ConsultarOsGestaoClickService({
      companyId: 1,
      telefone: TEL,
      numero: "OS 1021"
    });

    expect(r.ok).toBe(true);
    expect(r.os?.numero).toBe(1021);
  });

  it("falha da API vira erro_no_gestaoclick e grava o motivo", async () => {
    achaContato.mockResolvedValue({ gestaoClickClienteId: "9" });
    chamar.mockRejectedValue(new Error("tokens recusados"));

    const r = await ConsultarOsGestaoClickService({ companyId: 1, telefone: TEL });

    expect(r).toEqual({ ok: false, motivo: "erro_no_gestaoclick" });
    expect(integ.update).toHaveBeenCalled();
  });
});
