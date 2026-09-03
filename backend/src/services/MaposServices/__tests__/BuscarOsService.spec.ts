/*
 * A consulta de O.S. no InforOS, nos dois modos.
 *
 * O que estes testes protegem, em ordem de quanto custa errar:
 *
 * 1. **A busca por telefone só devolve o que é DAQUELE telefone.** Ela virou o
 *    caminho principal (o cliente quase nunca guarda o número da O.S.), então
 *    o filtro é a própria régua de dono — se ele afrouxar, a loja passa a
 *    contar o aparelho e o valor de um cliente para outro.
 * 2. **Ela faz UMA chamada, não pagina.** Isso roda dentro do turno, com o
 *    cliente esperando; medido, cada 100 O.S. custam ~0,8 s no servidor deles.
 *    Um teste que olha os argumentos da chamada é o que impede alguém
 *    "melhorar" isso para 20 páginas e estourar o relógio do agente.
 * 3. **A lista é cortada mas o total é dito.** Cortar calado esconderia a O.S.
 *    que o cliente quer justamente de quem tem muitas.
 * 4. **Número ilegível cai na busca por telefone**, em vez de virar erro.
 * 5. **Nada interno da loja escapa** pela lista (o mesmo que o helper já
 *    garante para uma O.S. sozinha).
 */
jest.mock("../../../models/MaposIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../maposClient", () => ({ chamarJson: jest.fn() }));

import BuscarOsService from "../BuscarOsService";
import MaposIntegration from "../../../models/MaposIntegration";
import { chamarJson } from "../maposClient";

const mock = (fn: any) => fn as jest.Mock;

const DONO = "5532998231576";
const OUTRO = "5531988887777";

const os = (idOs: number, dados: any = {}) => ({
  idOs: String(idOs),
  status: "Andamento",
  descricaoProduto: `Aparelho ${idOs}`,
  dataInicial: "2026-09-01 10:00:00",
  prazo: null,
  conclusao: null,
  dataFinal: null,
  valorTotal: "100.00",
  wppCliente: DONO,
  // nada daqui para baixo pode sair
  nomeCliente: "Wanderson",
  laudoTecnico: "placa oxidada",
  custo_venda: "60.00",
  observacoes: "avisar o Douglas",
  ...dados
});

/** A resposta do `os/all`, no formato real (medido em 2026-09-02). */
const pagina = (registros: any[], total?: number) => ({
  records: registros,
  total: total ?? registros.length
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(MaposIntegration.findOne).mockResolvedValue({
    companyId: 10,
    active: true,
    baseUrl: "https://raphatech.inforos.online",
    email: "loja@exemplo.com",
    password: "x"
  });
});

describe("busca por TELEFONE (o cliente não sabe o número)", () => {
  it("devolve as O.S. daquele telefone", async () => {
    mock(chamarJson).mockResolvedValue(
      pagina([os(390), os(388, { wppCliente: OUTRO }), os(380)])
    );

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.ok).toBe(true);
    expect(r.lista?.map(x => x.numero)).toEqual([390, 380]);
    expect(r.total).toBe(2);
  });

  /*
   * O filtro É a régua de dono. Sem ele, quem perguntasse receberia a lista da
   * loja inteira — bem pior do que o vazamento por número adivinhado, porque
   * não exige adivinhar nada.
   */
  it("O.S. de OUTRA pessoa não entra na lista", async () => {
    mock(chamarJson).mockResolvedValue(
      pagina([os(390, { wppCliente: OUTRO }), os(389, { wppCliente: OUTRO })])
    );

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("sem_os_no_telefone");
    expect(r.lista).toBeUndefined();
  });

  /* A mesma régua do 9º dígito do resto do sistema: os dois lados gravam como
     quiseram, e o MapOS guarda com o nono dígito. */
  it("as duas grafias do 9º dígito são a mesma pessoa", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(390)]));

    const r = await BuscarOsService({
      companyId: 10,
      telefone: "553298231576"
    });

    expect(r.ok).toBe(true);
    expect(r.total).toBe(1);
  });

  it("a mais recente vem primeiro, mesmo se a origem devolver fora de ordem", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(370), os(391), os(385)]));

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.lista?.map(x => x.numero)).toEqual([391, 385, 370]);
  });

  /*
   * Medido na RaphaTech: 268 dos 269 telefones têm 5 O.S. ou menos. O único
   * acima tem 10, e é para ele que o `total` existe — o agente diz "você tem
   * 10; as 5 mais recentes são...", em vez de esconder as outras.
   */
  it("corta em 5, mas DIZ quantas existem", async () => {
    const dez = [368, 367, 366, 365, 363, 362, 361, 360, 359, 358].map(n =>
      os(n)
    );
    mock(chamarJson).mockResolvedValue(pagina(dez));

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.lista).toHaveLength(5);
    expect(r.lista?.map(x => x.numero)).toEqual([368, 367, 366, 365, 363]);
    expect(r.total).toBe(10);
  });

  /*
   * O custo da funcionalidade mora aqui. Uma chamada, `rows` grande, sem laço:
   * medido, `rows=500` traz 391 O.S. em ~3,0 s contra ~3,6 s de 4 páginas de
   * 100 — e o agente desiste em 12 s.
   */
  it("faz UMA chamada, com a janela grande — não pagina", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(390)]));

    await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(chamarJson).toHaveBeenCalledTimes(1);
    expect(chamarJson).toHaveBeenCalledWith(expect.anything(), "os/all", {
      page: 1,
      rows: 500
    });
  });

  /* Telefone ilegível não pode custar 3 s no servidor da loja para devolver
     uma resposta que já se conhece. */
  it("telefone sem dígito nenhum não chega a consultar", async () => {
    const r = await BuscarOsService({ companyId: 10, telefone: "sei lá" });

    expect(r.motivo).toBe("sem_os_no_telefone");
    expect(chamarJson).not.toHaveBeenCalled();
  });

  it("NÃO deixa escapar nada interno da loja", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(390)]));

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });
    const bruto = JSON.stringify(r.lista);

    expect(bruto).not.toContain("laudo");
    expect(bruto).not.toContain("oxidada");
    expect(bruto).not.toContain("custo");
    expect(bruto).not.toContain("Douglas");
    expect(bruto).not.toContain("Wanderson");
    expect(bruto).not.toContain(DONO);
  });
});

describe("busca por NÚMERO (o comportamento de antes)", () => {
  it("o dono recebe a O.S. que pediu", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(390), os(386)]));

    const r = await BuscarOsService({
      companyId: 10,
      numero: "OS 386",
      telefone: DONO
    });

    expect(r.ok).toBe(true);
    expect(r.os?.numero).toBe(386);
    expect(r.lista).toBeUndefined();
  });

  /* A resposta é a MESMA de "não existe", de propósito: distinguir as duas
     transformaria a rota num confirmador de O.S. alheia. */
  it("quem não é o dono recebe o mesmo que receberia por uma O.S. inexistente", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(386)]));

    const doOutro = await BuscarOsService({
      companyId: 10,
      numero: "386",
      telefone: OUTRO
    });

    mock(chamarJson).mockResolvedValue(pagina([os(386)]));

    const inexistente = await BuscarOsService({
      companyId: 10,
      numero: "385",
      telefone: DONO
    });

    expect(doOutro.motivo).toBe("nao_encontrada");
    expect(inexistente.motivo).toBe("nao_encontrada");
  });

  /* A lista vem em id decrescente: passou do alvo, ele não está na base. */
  it("para de paginar quando a página já passou do número", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(390), os(300)], 391));

    const r = await BuscarOsService({
      companyId: 10,
      numero: "350",
      telefone: DONO
    });

    expect(r.motivo).toBe("nao_encontrada");
    expect(chamarJson).toHaveBeenCalledTimes(1);
  });
});

/*
 * O cliente que escreve "quero saber da minha ordem" quer a MESMA coisa que o
 * que não escreve número nenhum. Devolver "não entendi o número" seria um erro
 * na cara de quem fez a pergunta certa — e era isso que o `numero_invalido`
 * fazia antes de a busca por telefone existir.
 */
describe("número ilegível", () => {
  it("cai na busca por telefone em vez de virar erro", async () => {
    mock(chamarJson).mockResolvedValue(pagina([os(390)]));

    const r = await BuscarOsService({
      companyId: 10,
      numero: "minha ordem",
      telefone: DONO
    });

    expect(r.ok).toBe(true);
    expect(r.lista?.map(x => x.numero)).toEqual([390]);
    expect(chamarJson).toHaveBeenCalledWith(expect.anything(), "os/all", {
      page: 1,
      rows: 500
    });
  });
});

describe("a integração da loja", () => {
  it("sem integração, não consulta nada", async () => {
    mock(MaposIntegration.findOne).mockResolvedValue(null);

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.motivo).toBe("sem_integracao");
    expect(chamarJson).not.toHaveBeenCalled();
  });

  it("desligada, não consulta nada", async () => {
    mock(MaposIntegration.findOne).mockResolvedValue({
      companyId: 10,
      active: false
    });

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.motivo).toBe("desligada");
    expect(chamarJson).not.toHaveBeenCalled();
  });

  /* Quem chama é a rota que o agente consome: uma exceção aqui viraria 500 no
     meio de uma conversa com o cliente. */
  it("falha do InforOS volta como motivo, nunca como exceção", async () => {
    mock(chamarJson).mockRejectedValue(new Error("ECONNRESET"));

    const r = await BuscarOsService({ companyId: 10, telefone: DONO });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("erro_no_inforos");
    expect(r.detalhe).toBe("ECONNRESET");
  });
});
