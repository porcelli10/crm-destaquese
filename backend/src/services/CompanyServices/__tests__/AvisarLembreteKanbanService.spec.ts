jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({
  __esModule: true,
  getIO: jest.fn()
}));

import AvisarLembreteKanbanService from "../AvisarLembreteKanbanService";
import Setting from "../../../models/Setting";
import { getIO } from "../../../libs/socket";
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
});
