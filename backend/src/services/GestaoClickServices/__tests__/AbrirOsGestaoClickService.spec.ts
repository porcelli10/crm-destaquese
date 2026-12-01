// O agente cadastra o cliente e abre a O.S. no GestãoClick (2026-10-20).
jest.mock("../gestaoClickClient", () => ({ chamarGestaoClick: jest.fn(), anexarNaOs: jest.fn() }));
jest.mock("../ConversaParaAOsService", () => ({
  origemDoTelefone: jest.fn(),
  imagensDoTelefone: jest.fn(),
  cidadeIdNoGestaoClick: jest.fn()
}));
jest.mock("../GestaoClickClienteService", () => ({
  integracaoAtiva: jest.fn(),
  clientesDoTelefone: jest.fn()
}));
jest.mock("../../../helpers/FindContactByNumber", () => jest.fn());
jest.mock("../../../libs/cache", () => ({ get: jest.fn(), set: jest.fn() }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/GestaoClickIntegration", () => ({ __esModule: true, default: {} }));

import { anexarNaOs, chamarGestaoClick } from "../gestaoClickClient";
import { cidadeIdNoGestaoClick, imagensDoTelefone, origemDoTelefone } from "../ConversaParaAOsService";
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
  (origemDoTelefone as jest.Mock).mockResolvedValue("whatsapp");
  (imagensDoTelefone as jest.Mock).mockResolvedValue([]);
  (cidadeIdNoGestaoClick as jest.Mock).mockResolvedValue("5374");
  (anexarNaOs as jest.Mock).mockResolvedValue(true);
});

describe("abrirOsNoGestaoClick", () => {
  it("abre a O.S. para o cliente do telefone, na situação e com o vendedor escolhidos", async () => {
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toMatchObject({ ok: true, numero: "19850", situacao: "Em aberto", clienteId: "48368032", jaExistia: false });
    const [, metodo, caminho, { body }] = chamar.mock.calls[0];
    expect([metodo, caminho]).toEqual(["post", "ordens_servicos"]);
    expect(body).toMatchObject({ cliente_id: "48368032", situacao_id: "4178583", vendedor_id: "1287508" });
    expect(body.equipamentos[0].equipamento).toMatchObject({ marca: "Samsung", modelo: "A10s", defeitos: "Não carrega" });
    expect(body.data_entrada).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("POST sem hash faz GET para buscar o link do PDF", async () => {
    chamar
      .mockResolvedValueOnce({ data: { id: "406857999", codigo: "19850", nome_situacao: "Em aberto" } })
      .mockResolvedValueOnce({ data: { id: "406857999", codigo: "19850", hash: "AbCdEfG" } });
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toMatchObject({ ok: true, numero: "19850", link: "https://gestaoclick.com/os/AbCdEfG" });
    const getCall = chamar.mock.calls[1];
    expect([getCall[1], getCall[2]]).toEqual(["get", "ordens_servicos/406857999"]);
  });

  it("GET do hash falha: O.S. fica criada, link null", async () => {
    chamar
      .mockResolvedValueOnce({ data: { id: "406857999", codigo: "19850", nome_situacao: "Em aberto" } })
      .mockRejectedValueOnce(new Error("timeout"));
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(r).toMatchObject({ ok: true, numero: "19850", link: null });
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

// A O.S. completa (2026-10-23): situação por caso, canal, centro de custo, entrega, fotos.
const REGRAS = {
  situacoes: { loja: "9597051", motoboy: "9597052", garantia: "9597108" },
  canalVendaId: "779031",
  centrosCusto: { whatsapp: "423108", site: "684456", instagram: "436975" },
  produtoDeliveryId: "53188604",
  anexarImagens: true
};

describe("abrirOsNoGestaoClick com osRegras", () => {
  beforeEach(() => ativa.mockResolvedValue({ ...INTEG, osRegras: REGRAS }));

  it("cliente que vem à loja: situação da loja, canal Internet, centro de custo WHATSAPP e o link do PDF", async () => {
    chamar.mockResolvedValue({ data: { id: "407750050", codigo: "19871", hash: "2WYgOO0", nome_situacao: "BIA - Aguardando cliente na Loja", valor_total: "0.00" } });
    const r = await abrirOsNoGestaoClick({ ...PEDIDO, tipo: "loja" });
    const postCall = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos");
    const { body } = postCall[3];
    expect(body).toMatchObject({ situacao_id: "9597051", canal_venda_id: "779031", centro_custo_id: "423108" });
    expect(body.produtos).toBeUndefined();
    expect(r).toMatchObject({ ok: true, numero: "19871", link: "https://gestaoclick.com/os/2WYgOO0" });
  });

  it("motoboy: situação do motoboy, produto de entrega com a taxa e o endereço nas observações", async () => {
    (origemDoTelefone as jest.Mock).mockResolvedValue("site");
    await abrirOsNoGestaoClick({
      ...PEDIDO,
      tipo: "motoboy",
      delivery: { valor: 0 },
      endereco: { cep: "08673200", logradouro: "Rua das Acácias", numero: "120", bairro: "Jardim Imperador", cidade: "Suzano" }
    });
    // Com endereço, antes vem a leitura do cadastro (para completar o que estiver vazio).
    const { body } = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos")[3];
    expect(body).toMatchObject({ situacao_id: "9597052", centro_custo_id: "684456" });
    expect(body.produtos).toEqual([{ produto: { produto_id: "53188604", quantidade: "1", valor_venda: "0.00" } }]);
    expect(body.observacoes).toContain("Motoboy: Rua das Acácias, 120, Jardim Imperador, Suzano, 08673-200");
  });

  it("garantia tem a própria situação e não reaproveita a O.S. do reparo aberta antes", async () => {
    (lerCache as jest.Mock).mockImplementation(async (k: string) =>
      k.endsWith(":garantia") ? null : JSON.stringify({ numero: "19850" })
    );
    await abrirOsNoGestaoClick({ ...PEDIDO, tipo: "garantia" });
    const postCall = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos");
    expect(postCall[3].body.situacao_id).toBe("9597108");
  });

  it("os itens cotados entram com o valor dito ao cliente; id inválido fica de fora", async () => {
    await abrirOsNoGestaoClick({ ...PEDIDO, itens: [{ produtoId: "46511532", valor: "280" }, { produtoId: "abc" }] });
    const postCall = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos");
    expect(postCall[3].body.produtos).toEqual([
      { produto: { produto_id: "46511532", quantidade: "1", valor_venda: "280.00" } }
    ]);
  });

  it("anexa as fotos da conversa; anexo que falha não desfaz a O.S.", async () => {
    (imagensDoTelefone as jest.Mock).mockResolvedValue([
      { arquivo: Buffer.from("a"), nome: "whatsapp-1.jpeg" },
      { arquivo: Buffer.from("b"), nome: "whatsapp-2.jpeg" }
    ]);
    (anexarNaOs as jest.Mock).mockResolvedValueOnce(true).mockRejectedValueOnce(new Error("413"));
    const r = await abrirOsNoGestaoClick(PEDIDO);
    expect(anexarNaOs).toHaveBeenCalledTimes(2);
    expect((anexarNaOs as jest.Mock).mock.calls[0][1]).toBe("406857999");
    expect(r).toMatchObject({ ok: true, anexos: 1 });
  });

  it("termoGarantia em cache (osRegras) vai dentro de equipamentos no POST, sem GET extra", async () => {
    ativa.mockResolvedValue({ ...INTEG, osRegras: { ...REGRAS, termoGarantia: "Garantia de 90 dias." } });
    chamar.mockResolvedValue({ data: { id: "407750050", codigo: "19871", hash: "2WYgOO0", nome_situacao: "Em aberto" } });
    await abrirOsNoGestaoClick({ ...PEDIDO, tipo: "loja" });
    const postCall = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos");
    expect(postCall[3].body.equipamentos[0].equipamento.termos_garantia).toBe("Garantia de 90 dias.");
    // Não buscou lista de OSes para achar o termo
    expect(chamar.mock.calls.filter(c => c[1] === "get" && c[2] === "ordens_servicos")).toHaveLength(0);
  });

  it("sem cache: busca de OS recente, encontra o termo e usa dentro de equipamentos", async () => {
    ativa.mockResolvedValue({ ...INTEG, osRegras: { ...REGRAS } });
    chamar
      // GET lista de OSes recentes — termos_garantia está dentro de equipamentos[].equipamento
      .mockResolvedValueOnce({ data: [
        { id: "1", codigo: "100", equipamentos: [{ equipamento: { termos_garantia: "Garantia legal 90 dias." } }] },
        { id: "2", codigo: "101", equipamentos: [{ equipamento: { termos_garantia: "" } }] }
      ]})
      // POST da OS nova
      .mockResolvedValueOnce({ data: { id: "407750050", codigo: "19871", hash: "2WYgOO0", nome_situacao: "Em aberto" } });
    const r = await abrirOsNoGestaoClick({ ...PEDIDO, tipo: "loja" });
    expect(r).toMatchObject({ ok: true, numero: "19871" });
    const postCall = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos");
    expect(postCall[3].body.equipamentos[0].equipamento.termos_garantia).toBe("Garantia legal 90 dias.");
  });

  it("sem cache e nenhuma OS com termo: cria a OS sem termos_garantia no equipamento", async () => {
    ativa.mockResolvedValue({ ...INTEG, osRegras: { ...REGRAS } });
    chamar
      .mockResolvedValueOnce({ data: [{ id: "1", codigo: "100", equipamentos: [{ equipamento: { termos_garantia: "" } }] }] })
      .mockResolvedValueOnce({ data: { id: "407750050", codigo: "19871", hash: "2WYgOO0", nome_situacao: "Em aberto" } });
    await abrirOsNoGestaoClick({ ...PEDIDO, tipo: "loja" });
    const postCall = chamar.mock.calls.find(c => c[1] === "post" && c[2] === "ordens_servicos");
    expect(postCall[3].body.equipamentos[0].equipamento.termos_garantia).toBeUndefined();
  });

  it("sem osRegras: nada de canal, centro de custo nem anexo (as outras lojas seguem iguais)", async () => {
    ativa.mockResolvedValue(INTEG);
    (imagensDoTelefone as jest.Mock).mockResolvedValue([{ arquivo: Buffer.from("a"), nome: "x.jpeg" }]);
    await abrirOsNoGestaoClick({ ...PEDIDO, tipo: "motoboy", delivery: true });
    const { body } = chamar.mock.calls[0][3];
    expect(body.situacao_id).toBe("4178583");
    expect(body.canal_venda_id).toBeUndefined();
    expect(body.centro_custo_id).toBeUndefined();
    expect(body.produtos).toBeUndefined();
    expect(anexarNaOs).not.toHaveBeenCalled();
  });
});

describe("cadastro completo (2026-10-23)", () => {
  const DADOS = {
    companyId: 87,
    telefone: TEL,
    nome: "Maria Souza",
    cpf: "334.590.478-01",
    nascimento: "03/08/1980",
    endereco: { cep: "08655110", logradouro: "Rua do Planalto", numero: "422", bairro: "Parque Alvorada", cidade: "Suzano", estado: "SP" }
  };

  it("cliente novo leva CPF, nascimento e endereço com o id da cidade", async () => {
    doTelefone.mockResolvedValue([]);
    chamar.mockResolvedValue({ data: { id: "1" } });
    await garantirClienteNoGestaoClick(DADOS);
    expect(chamar.mock.calls[0][3].body).toMatchObject({
      cpf: "33459047801",
      data_nascimento: "1980-08-03",
      enderecos: [{ endereco: { cep: "08655-110", logradouro: "Rua do Planalto", numero: "422", cidade_id: "5374", estado: "SP" } }]
    });
  });

  it("cliente que já existe: só completa o que está vazio, sem mexer no nome", async () => {
    chamar
      .mockResolvedValueOnce({ data: { id: "48368032", nome: "MARIA S.", tipo_pessoa: "PF", cpf: "", data_nascimento: "1980-08-03", enderecos: [] } })
      .mockResolvedValueOnce({ data: { id: "48368032" } });
    const r = await garantirClienteNoGestaoClick(DADOS);
    expect(r).toEqual({ ok: true, clienteId: "48368032", criado: false });
    const [, metodo, caminho, { body }] = chamar.mock.calls[1];
    expect([metodo, caminho]).toEqual(["put", "clientes/48368032"]);
    expect(body.nome).toBe("MARIA S.");
    expect(body.cpf).toBe("33459047801");
    expect(body.data_nascimento).toBeUndefined();
    expect(body.enderecos).toHaveLength(1);
  });

  it("cadastro existente já completo: não escreve", async () => {
    chamar.mockResolvedValueOnce({
      data: { id: "48368032", nome: "Maria", cpf: "111.111.111-11", data_nascimento: "1990-01-01", enderecos: [{ endereco: {} }] }
    });
    await garantirClienteNoGestaoClick(DADOS);
    expect(chamar).toHaveBeenCalledTimes(1);
  });
});
