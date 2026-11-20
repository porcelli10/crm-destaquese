jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findOrCreate: jest.fn() }
}));
jest.mock("../ColunasParadasDoKanbanService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../libs/socket", () => ({
  __esModule: true,
  getIO: jest.fn()
}));
jest.mock("../LembreteDeCardsService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import AvisarLembreteKanbanService from "../AvisarLembreteKanbanService";
import AvisosDeCardsDaEmpresaService from "../LembreteDeCardsService";
import Setting from "../../../models/Setting";
import { getIO } from "../../../libs/socket";
import ColunasParadasDoKanbanService from "../ColunasParadasDoKanbanService";
import { TEXTO_PADRAO } from "../../../helpers/lembreteDoKanban";

const mock = (fn: any) => fn as jest.Mock;

// 2026-09-21 é segunda; 2026-09-19 é sábado (mesma âncora do spec da recorrência).
const segunda = (hhmm: string) => Date.parse(`2026-09-21T${hhmm}:00-03:00`);
const sabado = (hhmm: string) => Date.parse(`2026-09-19T${hhmm}:00-03:00`);

let emit: jest.Mock;
let to: jest.Mock;

/**
 * Programa o `Setting.findAll`: a primeira chamada (empresas ligadas) devolve
 * `ligadas`; a segunda (as quatro chaves) devolve `linhas`.
 */
const comSettings = (
  ligadas: { companyId: number }[],
  linhas: { companyId: number; key: string; value: string }[]
) => {
  mock(Setting.findAll).mockImplementation(async ({ where }: any) => {
    if (where.key === "lembreteKanbanAtivo" && where.value === "enabled") {
      return ligadas;
    }
    return linhas;
  });
};

const linhaAtiva = (companyId: number, extra: Record<string, string> = {}) => [
  { companyId, key: "lembreteKanbanAtivo", value: "enabled" },
  ...Object.entries(extra).map(([key, value]) => ({ companyId, key, value }))
];

beforeEach(() => {
  jest.clearAllMocks();
  emit = jest.fn();
  to = jest.fn(() => ({ emit }));
  mock(getIO).mockReturnValue({ to } as any);
  mock(ColunasParadasDoKanbanService).mockResolvedValue([]);
  mock(Setting.findOrCreate).mockResolvedValue([{ update: jest.fn() }, true]);
});

describe("AvisarLembreteKanbanService", () => {
  it("na hora e no dia marcados, emite o popup central no canal da empresa", async () => {
    comSettings(
      [{ companyId: 21 }],
      linhaAtiva(21, { lembreteKanbanHorario: "17:00" })
    );

    await AvisarLembreteKanbanService(segunda("17:02"));

    expect(to).toHaveBeenCalledWith("company-21-mainchannel");
    expect(emit).toHaveBeenCalledTimes(1);
    const [evento, payload] = emit.mock.calls[0];
    expect(evento).toBe("company-21-kanbanReminder");
    expect(payload).toEqual({
      tipo: "lembreteKanban",
      central: true,
      mensagem: TEXTO_PADRAO
    });
  });

  it("fora da janela do horário não emite", async () => {
    comSettings(
      [{ companyId: 21 }],
      linhaAtiva(21, { lembreteKanbanHorario: "17:00" })
    );

    await AvisarLembreteKanbanService(segunda("17:10"));

    expect(emit).not.toHaveBeenCalled();
  });

  it("dia fora dos escolhidos (sábado, padrão seg–sex) não emite", async () => {
    comSettings(
      [{ companyId: 21 }],
      linhaAtiva(21, { lembreteKanbanHorario: "17:00" })
    );

    await AvisarLembreteKanbanService(sabado("17:02"));

    expect(emit).not.toHaveBeenCalled();
  });

  it("respeita os dias configurados: sábado quando a empresa escolheu sábado", async () => {
    comSettings(
      [{ companyId: 21 }],
      linhaAtiva(21, {
        lembreteKanbanHorario: "17:00",
        lembreteKanbanDias: '["saturday"]'
      })
    );

    await AvisarLembreteKanbanService(sabado("17:02"));

    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("manda o texto configurado quando existe", async () => {
    comSettings(
      [{ companyId: 9 }],
      linhaAtiva(9, {
        lembreteKanbanHorario: "17:00",
        lembreteKanbanTexto: "Atualize antes de sair"
      })
    );

    await AvisarLembreteKanbanService(segunda("17:02"));

    expect(emit.mock.calls[0][1].mensagem).toBe("Atualize antes de sair");
  });

  it("horário inválido simplesmente não dispara (sem derrubar)", async () => {
    comSettings(
      [{ companyId: 21 }],
      linhaAtiva(21, { lembreteKanbanHorario: "dezessete" })
    );

    await expect(
      AvisarLembreteKanbanService(segunda("17:02"))
    ).resolves.toBeUndefined();
    expect(emit).not.toHaveBeenCalled();
  });

  it("nenhuma empresa ligada: não consulta as outras chaves nem emite", async () => {
    comSettings([], []);

    await AvisarLembreteKanbanService(segunda("17:02"));

    expect(Setting.findAll).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();
  });

  it("duas empresas na hora: cada uma recebe no próprio canal", async () => {
    comSettings(
      [{ companyId: 9 }, { companyId: 21 }],
      [
        ...linhaAtiva(9, { lembreteKanbanHorario: "17:00" }),
        ...linhaAtiva(21, { lembreteKanbanHorario: "17:00" })
      ]
    );

    await AvisarLembreteKanbanService(segunda("17:02"));

    expect(to).toHaveBeenCalledWith("company-9-mainchannel");
    expect(to).toHaveBeenCalledWith("company-21-mainchannel");
    expect(emit).toHaveBeenCalledTimes(2);
  });

  describe("resumo de cards parados", () => {
    it("com cards parados, manda a lista por coluna e grava o último envio", async () => {
      comSettings(
        [{ companyId: 21 }],
        linhaAtiva(21, { lembreteKanbanHorario: "17:00" })
      );
      const agora = segunda("17:02");
      mock(ColunasParadasDoKanbanService).mockResolvedValue([
        {
          coluna: "Recuperar orçamento",
          total: 3,
          maisAntigoEm: new Date(agora - 11 * 86400000),
          jaEstavam: 0
        },
        {
          coluna: "Não compareceu",
          total: 16,
          maisAntigoEm: new Date(agora - 56 * 86400000),
          jaEstavam: 4
        }
      ]);

      await AvisarLembreteKanbanService(agora);

      const payload = emit.mock.calls[0][1];
      expect(payload.titulo).toBe("Kanban pra atualizar");
      expect(payload.central).toBe(true);
      expect(payload.itens).toEqual([
        { coluna: "Não compareceu", total: 16, diasMaisAntigo: 56, jaEstava: true },
        { coluna: "Recuperar orçamento", total: 3, diasMaisAntigo: 11, jaEstava: false }
      ]);
      expect(payload.mensagem).toMatch(/já estavam no aviso anterior/);
      expect(Setting.findOrCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { companyId: 21, key: "lembreteKanbanUltimoEnvio" }
        })
      );
    });

    it("passa o limiar e o último envio gravados para a consulta", async () => {
      comSettings(
        [{ companyId: 21 }],
        linhaAtiva(21, {
          lembreteKanbanHorario: "17:00",
          lembreteKanbanDiasParado: "10",
          lembreteKanbanUltimoEnvio: "2026-09-18T20:00:00.000Z",
          lembreteKanbanColunasIgnoradas: "[12, 40]"
        })
      );
      const agora = segunda("17:02");

      await AvisarLembreteKanbanService(agora);

      expect(ColunasParadasDoKanbanService).toHaveBeenCalledWith(
        21,
        10,
        new Date("2026-09-18T20:00:00.000Z"),
        agora,
        [12, 40]
      );
    });

    it("a consulta falhando não cala o lembrete: vai o texto de sempre", async () => {
      comSettings(
        [{ companyId: 21 }],
        linhaAtiva(21, { lembreteKanbanHorario: "17:00" })
      );
      mock(ColunasParadasDoKanbanService).mockRejectedValue(new Error("db"));

      await AvisarLembreteKanbanService(segunda("17:02"));

      expect(emit.mock.calls[0][1]).toEqual({
        tipo: "lembreteKanban",
        central: true,
        mensagem: TEXTO_PADRAO
      });
    });
  });

  describe("modo em cards (lembreteKanbanCards)", () => {
    const aviso = (ticketId: number) => ({
      tipo: "lembreteKanban",
      central: true,
      modo: "cards",
      cards: [{ ticketId }]
    });

    it("cada pessoa recebe o aviso DELA na sala user-<id>, e o canal da empresa fica calado", async () => {
      comSettings(
        [{ companyId: 21 }],
        linhaAtiva(21, {
          lembreteKanbanCards: "enabled",
          lembreteKanbanDiasParado: "10",
          lembreteKanbanColunasIgnoradas: "[40]"
        })
      );
      mock(AvisosDeCardsDaEmpresaService).mockResolvedValue(
        new Map([
          [10, aviso(1)],
          [12, aviso(2)]
        ])
      );
      const agora = segunda("17:02");

      await AvisarLembreteKanbanService(agora);

      expect(AvisosDeCardsDaEmpresaService).toHaveBeenCalledWith({
        companyId: 21,
        limiarBruto: "10",
        ignoradasBruto: "[40]",
        agora
      });
      expect(to.mock.calls.map(c => c[0])).toEqual(["user-10", "user-12"]);
      expect(emit.mock.calls.map(c => c[0])).toEqual([
        "company-21-kanbanReminder",
        "company-21-kanbanReminder"
      ]);
      expect(emit.mock.calls[0][1]).toEqual(aviso(1));
      expect(ColunasParadasDoKanbanService).not.toHaveBeenCalled();
      expect(Setting.findOrCreate).toHaveBeenCalled();
    });

    it("ninguém com card parado: não emite nada", async () => {
      comSettings([{ companyId: 21 }], linhaAtiva(21, { lembreteKanbanCards: "enabled" }));
      mock(AvisosDeCardsDaEmpresaService).mockResolvedValue(new Map());

      await AvisarLembreteKanbanService(segunda("17:02"));

      expect(emit).not.toHaveBeenCalled();
    });

    it("a montagem falhando cai no resumo de sempre, no canal da empresa", async () => {
      comSettings([{ companyId: 21 }], linhaAtiva(21, { lembreteKanbanCards: "enabled" }));
      mock(AvisosDeCardsDaEmpresaService).mockRejectedValue(new Error("db"));

      await AvisarLembreteKanbanService(segunda("17:02"));

      expect(to).toHaveBeenCalledWith("company-21-mainchannel");
      expect(emit.mock.calls[0][1]).toEqual({
        tipo: "lembreteKanban",
        central: true,
        mensagem: TEXTO_PADRAO
      });
    });

    it("empresa sem o modo ligado não consulta os cards", async () => {
      comSettings([{ companyId: 21 }], linhaAtiva(21));

      await AvisarLembreteKanbanService(segunda("17:02"));

      expect(AvisosDeCardsDaEmpresaService).not.toHaveBeenCalled();
      expect(to).toHaveBeenCalledWith("company-21-mainchannel");
    });
  });
});
