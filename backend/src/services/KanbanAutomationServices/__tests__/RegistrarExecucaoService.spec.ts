/*
 * O registro de execução das automações.
 *
 * O teste que justifica o arquivo é o do `parcial`: a fila de ações é
 * best-effort — uma que falha NÃO interrompe as seguintes. Colapsar isso em
 * sucesso/falha esconderia justamente o caso que se vai investigar (o template
 * não saiu, mas o card se moveu).
 */
jest.mock("../../../models/KanbanAutomationRun", () => ({
  __esModule: true,
  default: { create: jest.fn() }
}));

import RegistrarExecucaoService, {
  statusDaExecucao
} from "../RegistrarExecucaoService";
import KanbanAutomationRun from "../../../models/KanbanAutomationRun";

const mock = (fn: any) => fn as jest.Mock;

const base = {
  ticketId: 42,
  companyId: 21,
  automationId: 9,
  tagId: 216,
  automationName: "Varejo",
  columnName: "Varejo",
  event: "on_enter"
};

describe("statusDaExecucao", () => {
  it("tudo certo é sucesso; nada certo é falha", () => {
    expect(statusDaExecucao([{ type: "template", ok: true }])).toBe("sucesso");
    expect(
      statusDaExecucao([
        { type: "template", ok: true },
        { type: "notify", ok: true }
      ])
    ).toBe("sucesso");
    expect(statusDaExecucao([{ type: "template", ok: false }])).toBe("falha");
  });

  /*
   * O caso que motivou os três valores: o template não saiu (janela de 24h) e
   * o card se moveu assim mesmo. "sucesso" esconderia o defeito; "falha"
   * afirmaria que nada aconteceu. As duas leituras mandam para o lugar errado.
   */
  it("algumas sim e outras não é PARCIAL", () => {
    expect(
      statusDaExecucao([
        { type: "template", ok: false, motivo: "janela de 24h fechada" },
        { type: "move_column", ok: true }
      ])
    ).toBe("parcial");
  });
});

describe("RegistrarExecucaoService", () => {
  it("grava a fotografia dos nomes e as ações em JSON", async () => {
    await RegistrarExecucaoService({
      ...base,
      acoes: [
        { type: "template", ok: false, motivo: "janela de 24h fechada" },
        { type: "notify", ok: true }
      ]
    });

    const linha = mock(KanbanAutomationRun.create).mock.calls[0][0];
    expect(linha).toMatchObject({
      ticketId: 42,
      companyId: 21,
      automationId: 9,
      tagId: 216,
      automationName: "Varejo",
      columnName: "Varejo",
      event: "on_enter",
      status: "parcial"
    });
    expect(JSON.parse(linha.actions)).toEqual([
      { type: "template", ok: false, motivo: "janela de 24h fechada" },
      { type: "notify", ok: true }
    ]);
  });

  /*
   * Automação salva pela metade executaria "com sucesso" e encheria a gaveta de
   * linhas que não dizem nada. O que existe é configuração incompleta, e isso
   * se vê no builder.
   */
  it("automação sem ação nenhuma não vira linha", async () => {
    await RegistrarExecucaoService({ ...base, acoes: [] });
    expect(KanbanAutomationRun.create).not.toHaveBeenCalled();

    await RegistrarExecucaoService({ ...base, acoes: undefined as any });
    expect(KanbanAutomationRun.create).not.toHaveBeenCalled();
  });

  /*
   * NUNCA lança: ele roda DEPOIS de a automação já ter mandado template, movido
   * card e avisado gente. Um erro ao ANOTAR não pode desfazer o que aconteceu.
   */
  it("não lança quando o banco falha", async () => {
    mock(KanbanAutomationRun.create).mockRejectedValue(new Error("banco fora"));

    await expect(
      RegistrarExecucaoService({ ...base, acoes: [{ type: "notify", ok: true }] })
    ).resolves.toBeUndefined();
  });
});
