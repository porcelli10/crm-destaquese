/*
 * Gravar a régua de rateio.
 *
 * Duas coisas são protegidas aqui, e as duas já morderam este projeto em
 * outros módulos: **validar tudo ANTES de apagar** (um peso digitado errado
 * não pode deixar a empresa sem régua nenhuma, com o interruptor ligado e nada
 * dizendo por quê) e o **`companyId` na consulta**, não num `if` depois dela.
 */
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: jest.fn(async (cb: any) => cb("TX")) }
}));
jest.mock("../../../models/TicketDistributionRule", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), destroy: jest.fn(), bulkCreate: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../ListarDistribuicaoService", () => ({
  __esModule: true,
  default: jest.fn(async () => [])
}));

import SalvarDistribuicaoService from "../SalvarDistribuicaoService";
import TicketDistributionRule from "../../../models/TicketDistributionRule";
import User from "../../../models/User";
import AppError from "../../../errors/AppError";

const regras = TicketDistributionRule as any;
const usuarios = User as any;

/** `toThrow(AppError)` não funciona neste projeto: AppError não estende Error. */
const erroDe = (p: Promise<unknown>) => p.catch(e => e);

beforeEach(() => {
  jest.clearAllMocks();
  usuarios.findAll.mockResolvedValue([
    { id: 1, name: "Ana" },
    { id: 2, name: "Bruno" },
    { id: 3, name: "Carla" }
  ]);
  regras.findAll.mockResolvedValue([]);
});

describe("o que é recusado, e a frase diz o quê", () => {
  it("usuário de OUTRA empresa", async () => {
    /*
     * Sem a conferência, um id solto poria no rateio alguém de outro cliente
     * do CRM — e essa pessoa passaria a receber os atendimentos desta empresa,
     * com o nome do contato junto.
     */
    const erro: any = await erroDe(
      SalvarDistribuicaoService(21, [{ userId: 99, weight: 5 }])
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toContain("não é desta empresa");
    expect(regras.destroy).not.toHaveBeenCalled();
  });

  it("a mesma pessoa duas vezes", async () => {
    // Duas cotas para a mesma pessoa, e o percentual da tela mentiria.
    const erro: any = await erroDe(
      SalvarDistribuicaoService(21, [
        { userId: 1, weight: 5 },
        { userId: 1, weight: 3 }
      ])
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toContain("Ana");
  });

  it("peso fora da faixa, ou quebrado", async () => {
    for (const weight of [0, -1, 101, 2.5]) {
      const erro: any = await erroDe(
        SalvarDistribuicaoService(21, [{ userId: 1, weight }])
      );
      expect(erro).toBeInstanceOf(AppError);
      expect(erro.message).toContain("peso");
    }
  });

  it("todos os erros de uma vez, não um por salvamento", async () => {
    // Devolvendo o primeiro, a pessoa salva quatro vezes para achar os quatro.
    const erro: any = await erroDe(
      SalvarDistribuicaoService(21, [
        { userId: 99, weight: 5 },
        { userId: 1, weight: 0 }
      ])
    );

    expect(erro.message).toContain("não é desta empresa");
    expect(erro.message).toContain("peso");
  });

  it("lista com gente e NINGUÉM ativo", async () => {
    /*
     * Ela é indistinguível de régua vazia para o sorteio, mas na tela PARECE
     * configurada — as linhas estão lá, com os pesos. Quem desativa o último
     * precisa ver isso agora, não descobrir pelo relatório vazio.
     */
    const erro: any = await erroDe(
      SalvarDistribuicaoService(21, [
        { userId: 1, weight: 5, active: false }
      ])
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toContain("ativo");
  });

  it("mais gente do que cabe", async () => {
    usuarios.findAll.mockResolvedValue(
      Array.from({ length: 30 }, (_, i) => ({ id: i + 1, name: `U${i}` }))
    );

    const erro: any = await erroDe(
      SalvarDistribuicaoService(
        21,
        Array.from({ length: 21 }, (_, i) => ({ userId: i + 1, weight: 1 }))
      )
    );

    expect(erro).toBeInstanceOf(AppError);
  });

  it("nada é apagado quando algo é recusado", async () => {
    // A validação inteira roda ANTES do destroy: um erro na terceira linha não
    // pode deixar a empresa com a régua vazia e o interruptor ligado.
    await erroDe(SalvarDistribuicaoService(21, [{ userId: 99, weight: 5 }]));

    expect(regras.destroy).not.toHaveBeenCalled();
    expect(regras.bulkCreate).not.toHaveBeenCalled();
  });
});

describe("o que é aceito", () => {
  it("lista VAZIA é o jeito de desligar o rateio sem mexer no interruptor", async () => {
    await SalvarDistribuicaoService(21, []);

    expect(regras.destroy).toHaveBeenCalledWith({
      where: { companyId: 21 },
      transaction: "TX"
    });
    expect(regras.bulkCreate).not.toHaveBeenCalled();
  });

  it("ausente vale ATIVO — a tela pode não mandar o campo", async () => {
    await SalvarDistribuicaoService(21, [{ userId: 1, weight: 5 }]);

    expect(regras.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ userId: 1, weight: 5, active: true })],
      expect.anything()
    );
  });
});

describe("os contadores", () => {
  const gravada = (
    userId: number,
    weight: number,
    assignedCount: number,
    active = true
  ) => ({ userId, weight, active, assignedCount, lastAssignedAt: null });

  it("salvar SEM mudar nada preserva a contagem", async () => {
    // Zerar aqui puniria quem abriu a tela e saiu sem mexer — e é o contador
    // que mantém a proporção entre uma gravação e outra.
    regras.findAll.mockResolvedValue([gravada(1, 5, 40), gravada(2, 5, 38)]);

    await SalvarDistribuicaoService(21, [
      { userId: 1, weight: 5 },
      { userId: 2, weight: 5 }
    ]);

    expect(regras.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({ userId: 1, assignedCount: 40 }),
        expect.objectContaining({ userId: 2, assignedCount: 38 })
      ],
      expect.anything()
    );
  });

  it("alguém ENTRANDO zera todo mundo", async () => {
    /*
     * É o buraco que isto fecha: com contador zero contra os 40 dos
     * veteranos, o recém-chegado receberia TODOS os leads até alcançá-los —
     * dias de fila desviada para uma pessoa só.
     */
    regras.findAll.mockResolvedValue([gravada(1, 5, 40)]);

    await SalvarDistribuicaoService(21, [
      { userId: 1, weight: 5 },
      { userId: 2, weight: 5 }
    ]);

    expect(regras.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({ userId: 1, assignedCount: 0 }),
        expect.objectContaining({ userId: 2, assignedCount: 0 })
      ],
      expect.anything()
    );
  });

  it("mudar um peso zera", async () => {
    regras.findAll.mockResolvedValue([gravada(1, 5, 40)]);

    await SalvarDistribuicaoService(21, [{ userId: 1, weight: 7 }]);

    expect(regras.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ assignedCount: 0 })],
      expect.anything()
    );
  });
});

describe("o escopo da empresa", () => {
  it("os usuários são buscados COM o companyId, não filtrados depois", async () => {
    await SalvarDistribuicaoService(21, [{ userId: 1, weight: 5 }]);

    expect(usuarios.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 21 } })
    );
  });

  it("apagar e gravar acontecem na MESMA transação", async () => {
    // Sem ela, uma falha depois do destroy deixaria a empresa sem régua
    // nenhuma — e régua vazia com o interruptor ligado não distribui nada.
    await SalvarDistribuicaoService(21, [{ userId: 1, weight: 5 }]);

    expect(regras.destroy).toHaveBeenCalledWith(
      expect.objectContaining({ transaction: "TX" })
    );
    expect(regras.bulkCreate).toHaveBeenCalledWith(expect.anything(), {
      transaction: "TX"
    });
  });
});
