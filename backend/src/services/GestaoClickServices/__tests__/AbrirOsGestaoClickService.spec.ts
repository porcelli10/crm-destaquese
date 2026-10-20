// O agente cadastra o cliente e abre a O.S. no GestãoClick (2026-10-20).
jest.mock("../gestaoClickClient", () => ({ chamarGestaoClick: jest.fn() }));
jest.mock("../GestaoClickClienteService", () => ({
  integracaoAtiva: jest.fn(),
  clientesDoTelefone: jest.fn()
}));
jest.mock("../../../helpers/FindContactByNumber", () => jest.fn());
jest.mock("../../../libs/cache", () => ({ get: jest.fn(), set: jest.fn() }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/GestaoClickIntegration", () => ({ __esModule: true, default: {} }));

import { chamarGestaoClick } from "../gestaoClickClient";
import { integracaoAtiva, clientesDoTelefone } from "../GestaoClickClienteService";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import { get as lerCache, set as gravarCache } from "../../../libs/cache";
import { abrirOsNoGestaoClick, garantirClienteNoGestaoClick } from "../AbrirOsGestaoClickService";

const chamar = chamarGestaoClick as jest.Mock;
const ativa = integracaoAtiva as jest.Mock;
const doTelefone = clientesDoTelefone as jest.Mock;
const contato = FindContactByNumber as unknown as jest.Mock;

const TEL = "5511995219399";
const INTEG = { id: 1, abrirOs: true, osSituacaoInicialId: "4178583", osVendedorId: "1287508" };
const PEDIDO = { companyId: 87, telefone: TEL, nome: "Maria Souza", equipamento: "Celular", marca: "Samsung", modelo: "A10s", defeito: "Não carrega" };

beforeEach(() => {
  jest.resetAllMocks();
  ativa.mockResolvedValue(INTEG);
  doTelefone.mockResolvedValue(["48368032"]);
  contato.mockResolvedValue(null);
  (lerCache as jest.Mock).mockResolvedValue(null);
  (gravarCache as jest.Mock).mockResolvedValue("OK");
  chamar.mockResolvedValue({ data: { id: "406857999", codigo: "19850", nome_situacao: "Em aberto" } });
});

describe("abrirOsNoGestaoClick", () => {
  it("abre a O.S. para o cliente do telefone, na situação e com o vendedor escolhidos", async () => {
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toEqual({ ok: true, numero: "19850", situacao: "Em aberto", clienteId: "48368032", jaExistia: false });
    const [, metodo, caminho, { body }] = chamar.mock.calls[0];
    expect([metodo, caminho]).toEqual(["post", "ordens_servicos"]);
    expect(body).toMatchObject({ cliente_id: "48368032", situacao_id: "4178583", vendedor_id: "1287508" });
    expect(body.equipamentos[0].equipamento).toMatchObject({ marca: "Samsung", modelo: "A10s", defeitos: "Não carrega" });
    expect(body.data_entrada).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("desligado na integração não escreve nada", async () => {
    ativa.mockResolvedValue({ ...INTEG, abrirOs: false });
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toMatchObject({ ok: false, motivo: "desligado" });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("sem situação inicial escolhida não escreve", async () => {
    ativa.mockResolvedValue({ ...INTEG, osSituacaoInicialId: null });
    expect(await abrirOsNoGestaoClick(PEDIDO)).toMatchObject({ ok: false, motivo: "sem_situacao" });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("sem defeito, pede o defeito em vez de abrir O.S. vazia", async () => {
    expect(await abrirOsNoGestaoClick({ ...PEDIDO, defeito: "" })).toMatchObject({ ok: false, motivo: "sem_defeito" });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("a segunda chamada do mesmo telefone devolve a MESMA O.S., sem criar outra", async () => {
    (lerCache as jest.Mock).mockResolvedValue(JSON.stringify({ numero: "19850", situacao: "Em aberto", clienteId: "48368032" }));
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toMatchObject({ ok: true, numero: "19850", jaExistia: true });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("cliente sem cadastro é cadastrado antes, com o nome dito", async () => {
    doTelefone.mockResolvedValue([]);
    chamar
      .mockResolvedValueOnce({ data: { id: "63020000" } })
      .mockResolvedValueOnce({ data: { codigo: "19851" } });
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toMatchObject({ ok: true, numero: "19851", clienteId: "63020000" });
    expect(chamar.mock.calls[0][2]).toBe("clientes");
    expect(chamar.mock.calls[0][3].body).toMatchObject({ nome: "Maria Souza", celular: "(11)99521-9399" });
  });

  it("nunca lança: erro do GestãoClick vira frase", async () => {
    chamar.mockRejectedValue(new Error("GestãoClick respondeu 500"));
    expect(await abrirOsNoGestaoClick(PEDIDO)).toMatchObject({ ok: false, motivo: "falhou" });
  });
});

describe("garantirClienteNoGestaoClick", () => {
  it("cliente que já existe não é alterado nem duplicado", async () => {
    const r = await garantirClienteNoGestaoClick({ companyId: 87, telefone: TEL, nome: "Outro Nome" });
    expect(r).toEqual({ ok: true, clienteId: "48368032", criado: false });
    expect(chamar).not.toHaveBeenCalled();
  });

  it("sem nome de verdade não cadastra (número no lugar do nome)", async () => {
    doTelefone.mockResolvedValue([]);
    contato.mockResolvedValue({ name: "5511995219399" });
    expect(await garantirClienteNoGestaoClick({ companyId: 87, telefone: TEL })).toMatchObject({ ok: false, motivo: "sem_nome" });
  });

  it("CPF de 11 dígitos entra; documento ruim é ignorado", async () => {
    doTelefone.mockResolvedValue([]);
    chamar.mockResolvedValue({ data: { id: "1" } });
    await garantirClienteNoGestaoClick({ companyId: 87, telefone: TEL, nome: "Maria", cpf: "123.456.789-09" });
    expect(chamar.mock.calls[0][3].body).toMatchObject({ tipo_pessoa: "PF", cpf: "12345678909" });
    chamar.mockClear();
    await garantirClienteNoGestaoClick({ companyId: 87, telefone: TEL, nome: "Maria", cpf: "123" });
    expect(chamar.mock.calls[0][3].body.cpf).toBeUndefined();
  });
});
