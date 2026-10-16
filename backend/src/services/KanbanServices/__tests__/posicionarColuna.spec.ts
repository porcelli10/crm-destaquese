jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findAll: jest.fn(), update: jest.fn() } }));

import Tag from "../../../models/Tag";
import { ordemComColunaDepois, posicionarColunaDepois } from "../posicionarColuna";

const m = (x: unknown) => x as unknown as jest.Mock;

describe("ordemComColunaDepois", () => {
  const quadro = [
    { id: 1, position: 1 }, // Suporte
    { id: 2, position: 2 }, // Agendado
    { id: 3, position: 3 }, // Vai sem agendar
    { id: 4, position: 4 }, // Não compareceu
    { id: 5, position: 6 }, // Fechado
    { id: 6, position: 7 }, // Orçamento enviado
    { id: 7, position: 8 } // Recuperar orçamento
  ];

  it("leva a coluna do fim para logo depois da vizinha, sem mexer na ordem das outras", () => {
    const a = ordemComColunaDepois(quadro, 6, 3);
    expect(a).toEqual([1, 2, 3, 6, 4, 5, 7]);
    expect(ordemComColunaDepois(a.map((id, i) => ({ id, position: i })), 7, 6)).toEqual([1, 2, 3, 6, 7, 4, 5]);
  });

  it("posições empatadas desempatam pelo id, como o quadro mostra", () => {
    expect(ordemComColunaDepois([{ id: 9, position: 0 }, { id: 8, position: 0 }, { id: 10, position: 1 }], 10, 8)).toEqual([8, 10, 9]);
  });

  it("coluna ou vizinha inexistente, ou a mesma: devolve a ordem atual", () => {
    expect(ordemComColunaDepois(quadro, 99, 3)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(ordemComColunaDepois(quadro, 6, 99)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(ordemComColunaDepois(quadro, 3, 3)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe("posicionarColunaDepois", () => {
  it("renumera 0..n-1 gravando só quem mudou, e devolve a posição final", async () => {
    m(Tag.findAll).mockResolvedValue([{ id: 1, position: 0 }, { id: 2, position: 1 }, { id: 3, position: 2 }, { id: 4, position: 3 }]);
    const pos = await posicionarColunaDepois(21, 7, 4, 1);
    expect(pos).toBe(1);
    expect(m(Tag.update).mock.calls.map(c => [c[1].where.id, c[0].position])).toEqual([[4, 1], [2, 2], [3, 3]]);
    m(Tag.update).mock.calls.forEach(c => expect(c[1].where.companyId).toBe(21));
  });
});
