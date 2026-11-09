jest.mock("../SincronizarEstoqueService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../StockIntegrationService", () => ({
  __esModule: true,
  buscarIntegracao: jest.fn(),
  PROVIDER_GESTAOCLICK: "gestaoclick"
}));
jest.mock("../../GestaoClickServices/gestaoClickClient", () => ({ chamarGestaoClick: jest.fn() }));
jest.mock("../../GestaoClickServices/GestaoClickClienteService", () => ({ integracaoAtiva: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import SincronizarComGestaoClickService from "../SincronizarComGestaoClickService";
import SincronizarEstoqueService from "../SincronizarEstoqueService";
import { buscarIntegracao } from "../StockIntegrationService";
import { chamarGestaoClick } from "../../GestaoClickServices/gestaoClickClient";
import { integracaoAtiva } from "../../GestaoClickServices/GestaoClickClienteService";
import { paraProdutoExternoGestaoClick } from "../gestaoClickProdutos";

const mock = (fn: any) => fn as jest.Mock;
const linha = (extra: any = {}) => ({ updatePrices: true, updateNames: true, createMissing: true, update: jest.fn(), ...extra });
const prod = (id: string, nome: string, venda = "180.00") => ({ id, nome, valor_venda: venda, valor_custo: "50.00", estoque: -6, ativo: "1" });

beforeEach(() => {
  jest.clearAllMocks();
  mock(SincronizarEstoqueService).mockResolvedValue({ total: 0 });
  mock(integracaoAtiva).mockResolvedValue({ id: 1 });
});

describe("paraProdutoExternoGestaoClick", () => {
  it("id é o código, preço de venda entra e o saldo NÃO (quantidade null)", () => {
    expect(paraProdutoExternoGestaoClick(prod("9", "sub placa a73"))).toMatchObject({
      codigo: "9",
      nome: "sub placa a73",
      precoVenda: 180,
      precoCusto: 50,
      quantidade: null,
      ativo: true
    });
  });

  it("preço zero vira sem preço; inativo sai inativo", () => {
    const p = paraProdutoExternoGestaoClick({ ...prod("1", "Conector Redmi 14C", "0.00"), ativo: "0" });
    expect(p.precoVenda).toBeNull();
    expect(p.ativo).toBe(false);
  });
});

describe("paraProdutoExternoGestaoClick — grupos com saldo real (stockGroups)", () => {
  const comGrupo = (grupo: string | null, estoque: any = 3) => ({ ...prod("5", "Fone JBL 510"), nome_grupo: grupo, estoque });

  it("grupo listado traz o saldo e marca controlaEstoque true (sem caixa nem acento)", () => {
    const p = paraProdutoExternoGestaoClick(comGrupo("ACESSORIO", 2), ["Acessório"]);
    expect(p.quantidade).toBe(2);
    expect(p.controlaEstoque).toBe(true);
  });

  it("grupo fora da lista: saldo NÃO entra e controlaEstoque false", () => {
    const p = paraProdutoExternoGestaoClick(comGrupo("Peças", -6), ["Acessório"]);
    expect(p.quantidade).toBeNull();
    expect(p.controlaEstoque).toBe(false);
  });

  it("produto sem grupo fica fora", () => {
    const p = paraProdutoExternoGestaoClick(comGrupo(null), ["Acessório"]);
    expect(p.controlaEstoque).toBe(false);
  });

  it("saldo zero no grupo listado é zero (acabou), não nulo", () => {
    expect(paraProdutoExternoGestaoClick(comGrupo("Acessório", "0"), ["Acessório"]).quantidade).toBe(0);
  });

  it("sem stockGroups nada muda: quantidade null e controlaEstoque ausente", () => {
    const p = paraProdutoExternoGestaoClick(comGrupo("Acessório"), null);
    expect(p.quantidade).toBeNull();
    expect(p).not.toHaveProperty("controlaEstoque");
    expect(paraProdutoExternoGestaoClick(comGrupo("Acessório"), [])).not.toHaveProperty("controlaEstoque");
  });
});

describe("paraProdutoExternoGestaoClick — códigos com saldo real (stockCodes)", () => {
  const item = (codigo_interno: any, grupo: string | null = null, estoque: any = 2) => ({
    ...prod("7", "Fone JBL 510"),
    codigo_interno,
    nome_grupo: grupo,
    estoque
  });

  it("produto SEM grupo entra pelo codigo_interno (sem caixa, sem espaço)", () => {
    const p = paraProdutoExternoGestaoClick(item(" kd-22c "), null, ["KD-22C"]);
    expect(p.quantidade).toBe(2);
    expect(p.controlaEstoque).toBe(true);
  });

  it("grupo OU código: os dois valem juntos", () => {
    expect(paraProdutoExternoGestaoClick(item("999", "Acessório"), ["Acessório"], ["2083139064608"]).controlaEstoque).toBe(true);
    expect(paraProdutoExternoGestaoClick(item("2083139064608"), ["Acessório"], ["2083139064608"]).controlaEstoque).toBe(true);
  });

  it("código fora da lista: sem saldo e controlaEstoque false", () => {
    const p = paraProdutoExternoGestaoClick(item("123", "Peças", -6), null, ["KD-22C"]);
    expect(p.quantidade).toBeNull();
    expect(p.controlaEstoque).toBe(false);
  });

  it("codigo_interno vazio nunca casa (nem com lista que tenha vazio)", () => {
    expect(paraProdutoExternoGestaoClick(item(""), null, ["", "KD-22C"]).controlaEstoque).toBe(false);
  });

  it("lista de códigos vazia e sem grupos: nada muda", () => {
    expect(paraProdutoExternoGestaoClick(item("KD-22C"), null, [])).not.toHaveProperty("controlaEstoque");
  });
});

describe("SincronizarComGestaoClickService", () => {
  it("pagina até não ter próxima página e entrega tudo ao núcleo com a origem gestaoclick", async () => {
    const l = linha();
    mock(buscarIntegracao).mockResolvedValue(l);
    mock(chamarGestaoClick)
      .mockResolvedValueOnce({ data: [prod("1", "a"), prod("2", "b")], meta: { total_registros: 3, proxima_pagina: 2 } })
      .mockResolvedValueOnce({ data: [prod("3", "c")], meta: { total_registros: 3, proxima_pagina: null } });

    const r = await SincronizarComGestaoClickService({ companyId: 87 });

    expect(mock(chamarGestaoClick)).toHaveBeenCalledTimes(2);
    expect(mock(chamarGestaoClick).mock.calls[1][3].params).toEqual({ limite: 100, pagina: 2 });
    const chamada = mock(SincronizarEstoqueService).mock.calls[0][0];
    expect(chamada.origem).toBe("gestaoclick");
    expect(chamada.itens.map((i: any) => i.codigo)).toEqual(["1", "2", "3"]);
    expect(chamada.atualizarNomes).toBe(true);
    expect(r.recebidos).toBe(3);
    expect(l.update).toHaveBeenCalledWith(expect.objectContaining({ lastError: null }));
  });

  it("falha no meio da paginação NÃO grava nada e registra o erro", async () => {
    const l = linha();
    mock(buscarIntegracao).mockResolvedValue(l);
    mock(chamarGestaoClick)
      .mockResolvedValueOnce({ data: [prod("1", "a")], meta: { total_registros: 2, proxima_pagina: 2 } })
      .mockRejectedValueOnce(new Error("GestãoClick respondeu 429"));

    await expect(SincronizarComGestaoClickService({ companyId: 87 })).rejects.toMatchObject({ message: expect.stringContaining("página 2") });
    expect(mock(SincronizarEstoqueService)).not.toHaveBeenCalled();
    expect(l.update).toHaveBeenCalledWith({ lastError: expect.stringContaining("429") });
  });

  it("sem a integração do GestãoClick ativa, recusa", async () => {
    mock(buscarIntegracao).mockResolvedValue(linha());
    mock(integracaoAtiva).mockResolvedValue(null);
    await expect(SincronizarComGestaoClickService({ companyId: 87 })).rejects.toMatchObject({ message: expect.stringContaining("Conecte o GestãoClick") });
  });
});
