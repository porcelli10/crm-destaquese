/*
 * A coluna do Kanban que NÃO deixa o agente de IA ser retomado.
 *
 * O que se protege aqui são as duas pontas da regra: a CONSULTA (que decide se
 * o card está travado, e cujo erro não pode virar silêncio) e a SAÍDA (que é a
 * única porta por onde o robô volta a falar). Errar a primeira para o lado
 * frouxo devolve o defeito original — o agente respondendo por cima de uma
 * etapa humana; errar a segunda deixa o contato mudo para sempre, sem ninguém
 * ligar o sintoma à coluna.
 */
jest.mock("../ControlarAgenteDeIaService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ despachado: true }))
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import {
  colunaTravaOAgente,
  EVENTOS_QUE_RETOMAM_O_AGENTE,
  ticketsComAgenteTravado,
  agenteTravadoPelaColuna,
  retomarAgenteAoSairDaColuna,
  etiquetaQueTravaOAgente
} from "../AgenteTravadoPelaColunaService";
import ControlarAgenteDeIaService from "../ControlarAgenteDeIaService";
import TicketTag from "../../../models/TicketTag";

const controlar = ControlarAgenteDeIaService as unknown as jest.Mock;
const buscarVinculos = TicketTag.findAll as unknown as jest.Mock;

const EMPRESA = 21;
const TRAVADA = { name: "Negociação", manterAgentePausado: true };
const LIVRE = { name: "Fechado", manterAgentePausado: false };

beforeEach(() => {
  controlar.mockClear();
  buscarVinculos.mockReset();
  buscarVinculos.mockResolvedValue([]);
});

describe("colunaTravaOAgente", () => {
  it("só a coluna marcada trava", () => {
    expect(colunaTravaOAgente(TRAVADA)).toBe(true);
    expect(colunaTravaOAgente(LIVRE)).toBe(false);
  });

  it("coluna ausente não trava — sair do funil não pode travar ninguém", () => {
    expect(colunaTravaOAgente(null)).toBe(false);
    expect(colunaTravaOAgente(undefined)).toBe(false);
    expect(colunaTravaOAgente({})).toBe(false);
  });
});

describe("EVENTOS_QUE_RETOMAM_O_AGENTE", () => {
  it("cobre as CINCO portas de retomada (follow-up e reabertura pelo cliente também despausam)", () => {
    expect([...EVENTOS_QUE_RETOMAM_O_AGENTE].sort()).toEqual([
      "agent.followup",
      "agent.resume",
      "ticket.closed",
      "ticket.reopened",
      "ticket.returned"
    ]);
  });

  it("NÃO inclui os eventos que pausam", () => {
    // Numa coluna cuja regra é "fique pausado", pausar é o comportamento
    // desejado. Bloqueá-los deixaria o agente falando justamente ali.
    expect(EVENTOS_QUE_RETOMAM_O_AGENTE.has("ticket.accepted")).toBe(false);
    expect(EVENTOS_QUE_RETOMAM_O_AGENTE.has("ticket.assigned")).toBe(false);
    expect(EVENTOS_QUE_RETOMAM_O_AGENTE.has("agent.pause")).toBe(false);
  });
});

describe("ticketsComAgenteTravado", () => {
  it("pergunta pelas colunas E etiquetas DAQUELA empresa que estão marcadas", async () => {
    await ticketsComAgenteTravado(EMPRESA, [7, 8]);

    const [opcoes] = buscarVinculos.mock.calls[0];
    const incluido = opcoes.include[0];

    expect(incluido.where).toEqual({
      companyId: EMPRESA,
      manterAgentePausado: true
    });
    // Sem `required: true` o include vira LEFT JOIN e a consulta devolveria
    // TODOS os tickets — ou seja, o sistema inteiro travado de uma vez.
    expect(incluido.required).toBe(true);
  });

  it("devolve o conjunto dos travados", async () => {
    buscarVinculos.mockResolvedValue([{ ticketId: 7 }, { ticketId: "9" }]);

    const travados = await ticketsComAgenteTravado(EMPRESA, [7, 8, 9]);

    expect(travados.has(7)).toBe(true);
    expect(travados.has(8)).toBe(false);
    // O driver pode devolver o id como string; um Set de strings não casaria
    // com o `has(9)` de quem chama.
    expect(travados.has(9)).toBe(true);
  });

  it("lista vazia não vai ao banco", async () => {
    const travados = await ticketsComAgenteTravado(EMPRESA, []);

    expect(travados.size).toBe(0);
    expect(buscarVinculos).not.toHaveBeenCalled();
  });
});

describe("agenteTravadoPelaColuna", () => {
  it("responde pelo ticket perguntado", async () => {
    buscarVinculos.mockResolvedValue([{ ticketId: 7 }]);
    expect(await agenteTravadoPelaColuna(EMPRESA, 7)).toBe(true);
  });

  it("falha de banco responde NÃO travado, e não lança", async () => {
    // Ela é chamada no caminho de eventos, que é best-effort. Respondendo
    // "travado" na dúvida, uma instabilidade engoliria um `ticket.closed` e o
    // contato ficaria pausado sem ninguém ter configurado nada — o defeito
    // mais difícil de diagnosticar que esta função poderia produzir.
    buscarVinculos.mockRejectedValue(new Error("banco fora"));

    await expect(agenteTravadoPelaColuna(EMPRESA, 7)).resolves.toBe(false);
  });
});

describe("retomarAgenteAoSairDaColuna", () => {
  it("solta o agente ao sair de uma coluna travada para uma livre", async () => {
    const soltou = await retomarAgenteAoSairDaColuna({
      ticketId: 7,
      companyId: EMPRESA,
      colunaAnterior: TRAVADA,
      colunaDestino: LIVRE
    });

    expect(soltou).toBe(true);
    const [pedido] = controlar.mock.calls[0];
    expect(pedido).toMatchObject({
      ticketId: 7,
      companyId: EMPRESA,
      acao: "retomar",
      // `toStep` é onde o card está AGORA: é por ele que o agente reconhece o
      // motivo da pausa e importa a fala do atendente antes de voltar a falar.
      coluna: "Fechado"
    });
  });

  it("sair do funil também solta o agente", async () => {
    await retomarAgenteAoSairDaColuna({
      ticketId: 7,
      companyId: EMPRESA,
      colunaAnterior: TRAVADA,
      colunaDestino: null
    });

    expect(controlar).toHaveBeenCalledTimes(1);
    expect(controlar.mock.calls[0][0].coluna).toBeNull();
  });

  it("de uma coluna travada para OUTRA travada não solta nada", async () => {
    // Duas etapas humanas em sequência. Soltar no meio poria o robô a
    // responder entre "Negociação" e "Financeiro".
    const soltou = await retomarAgenteAoSairDaColuna({
      ticketId: 7,
      companyId: EMPRESA,
      colunaAnterior: TRAVADA,
      colunaDestino: { name: "Financeiro", manterAgentePausado: true }
    });

    expect(soltou).toBe(false);
    expect(controlar).not.toHaveBeenCalled();
  });

  it("sair de uma coluna que NÃO travava não dispara retomada", async () => {
    // O movimento comum do quadro. Sem esta guarda, cada arrastar de card
    // mandaria um `agent.resume` — e o agente voltaria a falar em atendimentos
    // que uma pessoa acabara de assumir.
    await retomarAgenteAoSairDaColuna({
      ticketId: 7,
      companyId: EMPRESA,
      colunaAnterior: LIVRE,
      colunaDestino: TRAVADA
    });

    expect(controlar).not.toHaveBeenCalled();
  });

  it("NUNCA rejeita, mesmo quando falar com o agente falha", async () => {
    /*
     * Os dois chamadores a disparam SEM `await`, e no Node uma promessa
     * flutuante que rejeita **derruba o processo**. A garantia mora aqui e não
     * em cada chamador: é o tipo de obrigação que o terceiro esquece.
     */
    controlar.mockRejectedValue(new Error("agente fora"));

    await expect(
      retomarAgenteAoSairDaColuna({
        ticketId: 7,
        companyId: EMPRESA,
        colunaAnterior: TRAVADA,
        colunaDestino: LIVRE
      })
    ).resolves.toBe(false);
  });

  it("card que não estava em coluna nenhuma não dispara retomada", async () => {
    await retomarAgenteAoSairDaColuna({
      ticketId: 7,
      companyId: EMPRESA,
      colunaAnterior: null,
      colunaDestino: LIVRE
    });

    expect(controlar).not.toHaveBeenCalled();
  });
});

describe("etiquetaQueTravaOAgente", () => {
  const buscarUm = TicketTag.findOne as unknown as jest.Mock;
  beforeEach(() => buscarUm.mockReset());

  it("devolve o nome da etiqueta que trava", async () => {
    buscarUm.mockResolvedValue({ ticketId: 5, tag: { name: "IA Desligada" } });
    await expect(etiquetaQueTravaOAgente(EMPRESA, 5)).resolves.toBe("IA Desligada");
    expect(buscarUm.mock.calls[0][0].include[0].where).toEqual({
      companyId: EMPRESA,
      manterAgentePausado: true
    });
  });

  it("sem etiqueta que trava devolve null", async () => {
    buscarUm.mockResolvedValue(null);
    await expect(etiquetaQueTravaOAgente(EMPRESA, 5)).resolves.toBeNull();
  });

  it("erro de banco devolve null (a mensagem segue)", async () => {
    buscarUm.mockRejectedValue(new Error("banco fora"));
    await expect(etiquetaQueTravaOAgente(EMPRESA, 5)).resolves.toBeNull();
  });

  it("sem ticket nem consulta", async () => {
    await expect(etiquetaQueTravaOAgente(EMPRESA, null)).resolves.toBeNull();
    expect(buscarUm).not.toHaveBeenCalled();
  });
});
