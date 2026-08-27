/*
 * As respostas rápidas são da EMPRESA, não de quem as digitou.
 *
 * O defeito que isto corrige estava medido na produção em 2026-08-27: na Loja
 * Conectados (empresa 15), 10 dos 11 atalhos da segunda atendente eram cópias
 * dos da primeira — "tela", "ssd", "catalogo", "endereço" —, redigitados um a
 * um porque a lista era filtrada por `userId`. Sete desses dez pares têm texto
 * DIFERENTE: o que o cliente recebia dependia de quem estava no plantão.
 *
 * Os testes abaixo travam as três coisas que, se voltarem atrás, fazem isso
 * regredir em silêncio — sem erro, sem log, só a lista encolhendo de novo.
 */
jest.mock("../../../models/QuickMessage", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findAndCountAll: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../../../models/Company", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));

import FindService from "../FindService";
import ListService from "../ListService";
import UpdateService from "../UpdateService";
import QuickMessage from "../../../models/QuickMessage";

const findAll = QuickMessage.findAll as unknown as jest.Mock;
const findAndCountAll = QuickMessage.findAndCountAll as unknown as jest.Mock;
const findByPk = QuickMessage.findByPk as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  findAll.mockResolvedValue([]);
  findAndCountAll.mockResolvedValue({ count: 0, rows: [] });
});

describe("FindService — o atalho '/' do campo de mensagem", () => {
  it("NÃO filtra por usuário: a lista é a da equipe", async () => {
    await FindService({ companyId: 15 });

    const where = findAll.mock.calls[0][0].where;
    expect(where).toEqual({ companyId: 15 });
    // O nome do campo dito com todas as letras: é a volta DELE que reintroduz
    // a redigitação que este trabalho veio matar.
    expect(Object.keys(where)).not.toContain("userId");
  });

  it("continua escopado por empresa — sem isso, uma loja leria a outra", async () => {
    await FindService({ companyId: 21 });

    expect(findAll.mock.calls[0][0].where.companyId).toBe(21);
  });

  it("traz o autor junto, que é o que a tela mostra em 'Criado por'", async () => {
    await FindService({ companyId: 15 });

    const includes = findAll.mock.calls[0][0].include;
    expect(includes.some((i: any) => i.as === "user")).toBe(true);
  });
});

describe("ListService — a tela de gerenciamento", () => {
  it("usa a mesma régua do atalho: empresa, nunca usuário", async () => {
    await ListService({ companyId: 15, searchParam: "tela" });

    const where: any = findAndCountAll.mock.calls[0][0].where;
    expect(where.companyId).toBe(15);
    expect(Object.keys(where)).not.toContain("userId");
  });

  it("qualifica a coluna do filtro, porque agora há JOIN na consulta", async () => {
    await ListService({ companyId: 15, searchParam: "ssd" });

    // `Sequelize.col("shortcode")` solto, com o include do autor em cena, é
    // ambiguidade que só estoura no banco — nunca no `tsc`, nunca aqui.
    const sql = JSON.stringify(findAndCountAll.mock.calls[0][0].where);
    expect(sql).toContain("QuickMessage.shortcode");
  });
});

describe("UpdateService — editar não rouba a autoria", () => {
  it("não grava o editor por cima de quem criou", async () => {
    const update = jest.fn(async (_dados: any) => {});
    findByPk.mockResolvedValue({ id: 3, companyId: 15, update });

    await UpdateService({
      id: 3,
      shortcode: "tela",
      message: "texto novo",
      companyId: 15
    });

    expect(update).toHaveBeenCalledWith({
      shortcode: "tela",
      message: "texto novo"
    });
    // Sem isto, a coluna "Criado por" mudaria de nome a cada correção — e ela
    // existe justamente para saber a quem perguntar antes de mexer.
    expect(Object.keys(update.mock.calls[0][0])).not.toContain("userId");
  });

  it("recusa editar a resposta rápida de outra empresa", async () => {
    findByPk.mockResolvedValue({ id: 3, companyId: 9, update: jest.fn() });

    const erro = await UpdateService({
      id: 3,
      shortcode: "x",
      message: "y",
      companyId: 15
    }).catch(e => e);

    // `toThrow(AppError)` não funciona neste projeto: AppError não estende
    // Error, e o jest relata "did not throw" mesmo com a promessa rejeitada.
    expect(erro).toMatchObject({ statusCode: 403 });
  });
});
