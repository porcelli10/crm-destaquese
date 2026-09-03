/*
 * Dar dono ao lead que acabou de chegar.
 *
 * Os dois erros caros aqui são silenciosos, e é por eles que estes testes
 * existem:
 *
 * 1. **Pausar o agente de IA sem que ninguém tenha pedido.** Atribuir despacha
 *    `ticket.accepted`/`ticket.assigned`, e em 14 das 16 empresas com agente é
 *    o robô que atende primeiro — ligar o rateio calaria a IA em todo lead
 *    novo, e a operação inteira pararia de responder no dia do deploy.
 * 2. **Apagar o contador de não lidas.** O `UpdateTicketService` zera
 *    `unreadMessages`, e a mensagem do cliente chegou há milissegundos: sem
 *    restaurar, o badge de "escreveu e ninguém respondeu" some de TODO lead.
 */
jest.mock("../../../database", () => ({
  __esModule: true,
  default: {
    transaction: jest.fn(async (cb: any) =>
      cb({ LOCK: { UPDATE: "UPDATE" } })
    )
  }
}));
jest.mock("../../TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/TicketDistributionRule", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import DistribuirAtendimentoService, {
  CHAVE_DISTRIBUICAO,
  CHAVE_PAUSA_AGENTE,
  CHAVE_STATUS
} from "../DistribuirAtendimentoService";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import EmitTicketUpdate from "../../TicketServices/EmitTicketUpdate";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import Ticket from "../../../models/Ticket";
import TicketDistributionRule from "../../../models/TicketDistributionRule";
import { logger } from "../../../utils/logger";

const settings = ListSettingsServiceOne as jest.Mock;
const atualizarTicket = UpdateTicketService as unknown as jest.Mock;
const regras = (TicketDistributionRule as any).findAll as jest.Mock;

/** Uma linha da régua, com o `update` que o serviço chama para contar. */
const linha = (userId: number, weight: number, assignedCount = 0) => ({
  id: userId * 10,
  userId,
  weight,
  assignedCount,
  update: jest.fn()
});

/** Configura os três ajustes da empresa. */
const configurar = ({
  ligado = "enabled",
  pausa = null as string | null,
  status = null as string | null
} = {}) => {
  settings.mockImplementation(async ({ key }: any) => {
    if (key === CHAVE_DISTRIBUICAO) return { value: ligado };
    if (key === CHAVE_PAUSA_AGENTE) return pausa ? { value: pausa } : null;
    if (key === CHAVE_STATUS) return status ? { value: status } : null;
    return null;
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  configurar();
  regras.mockResolvedValue([linha(1, 5), linha(2, 5)]);
  (Ticket as any).findByPk.mockResolvedValue({ id: 7, unreadMessages: 3 });
  atualizarTicket.mockImplementation(async ({ ticketData }: any) => ({
    ticket: { id: 7, userId: ticketData.userId, status: ticketData.status }
  }));
});

describe("quando NÃO distribui", () => {
  it("não faz nada com o interruptor desligado, e só paga UMA consulta", async () => {
    configurar({ ligado: "disabled" });

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.desligado).toBe(true);
    expect(settings).toHaveBeenCalledTimes(1);
    expect(regras).not.toHaveBeenCalled();
    expect(atualizarTicket).not.toHaveBeenCalled();
  });

  it("ausente conta como DESLIGADO", async () => {
    // Ligar por padrão daria dono a todo lead de 31 empresas no dia do deploy.
    settings.mockResolvedValue(null);

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.desligado).toBe(true);
    expect(atualizarTicket).not.toHaveBeenCalled();
  });

  it("ignora quem NÃO nasceu agora — conversa reaberta não é redistribuída", async () => {
    /*
     * O `FindOrCreateTicketService` limpa o `userId` de quem volta de `closed`,
     * mas quem escreve de novo depois de meses não é um lead novo: tirá-lo de
     * quem já o conhecia é o oposto do que se quer.
     */
    const r = await DistribuirAtendimentoService(7, 21, false);

    expect(r).toEqual({});
    expect(settings).not.toHaveBeenCalled();
  });

  it("régua vazia não atribui, e DEIXA RASTRO", async () => {
    /*
     * Sair calado aqui reproduziria o defeito da automação "Vincular
     * Responsável" montada sem usuário: nada acontece e não há como descobrir
     * por quê.
     */
    regras.mockResolvedValue([]);

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.semAlvos).toBe(true);
    expect(atualizarTicket).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });
});

describe("o agente de IA", () => {
  it("por padrão atribui SEM pausar", async () => {
    await DistribuirAtendimentoService(7, 21, true);

    expect(atualizarTicket).toHaveBeenCalledWith(
      expect.objectContaining({ naoPausarAgente: true })
    );
  });

  it("pausa só quando a empresa escolheu isso, com todas as letras", async () => {
    configurar({ pausa: "enabled" });

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(atualizarTicket).toHaveBeenCalledWith(
      expect.objectContaining({ naoPausarAgente: false })
    );
    expect(r.pausouAgente).toBe(true);
  });
});

describe("em que aba o atendimento nasce", () => {
  it("padrão é pending — o card fica na FixIA, à vista de todos", async () => {
    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(atualizarTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketData: expect.objectContaining({ status: "pending" })
      })
    );
    expect(r.status).toBe("pending");
  });

  it("open manda direto para a aba Equipe do atendente", async () => {
    configurar({ status: "open" });

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.status).toBe("open");
  });

  it("valor inválido cai no padrão e AVISA, em vez de tentar um status que não existe", async () => {
    configurar({ status: "aguardando" });

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.status).toBe("pending");
    expect(logger.warn).toHaveBeenCalled();
  });
});

describe("a linha do tempo e o contador", () => {
  it("credita ao SISTEMA, nunca a quem recebeu", async () => {
    // Sem isto a conversa escreveria "Fulano aceitou o atendimento", e o Fulano
    // não clicou em nada — foi escalado.
    await DistribuirAtendimentoService(7, 21, true);

    expect(atualizarTicket).toHaveBeenCalledWith(
      expect.objectContaining({ actionOrigin: "system" })
    );
  });

  it("restaura o contador de não lidas que o UpdateTicketService zerou", async () => {
    await DistribuirAtendimentoService(7, 21, true);

    expect((Ticket as any).update).toHaveBeenCalledWith(
      { unreadMessages: 3 },
      expect.objectContaining({
        where: { id: 7, companyId: 21 },
        // `silent` para não carimbar o updatedAt de novo: a lista ordena por
        // ele, e o instante que vale é o do UpdateTicketService.
        silent: true
      })
    );
    expect(EmitTicketUpdate).toHaveBeenCalledWith(7, 21);
  });

  it("não inventa badge quando não havia não lidas", async () => {
    (Ticket as any).findByPk.mockResolvedValue({ id: 7, unreadMessages: 0 });

    await DistribuirAtendimentoService(7, 21, true);

    expect((Ticket as any).update).not.toHaveBeenCalled();
  });
});

describe("a escolha e a contagem", () => {
  it("conta a vez de quem foi escolhido", async () => {
    const alvos = [linha(1, 5, 2), linha(2, 5, 0)];
    regras.mockResolvedValue(alvos);

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.atribuidoA).toBe(2);
    expect(alvos[1].update).toHaveBeenCalledWith(
      expect.objectContaining({ assignedCount: 1 }),
      expect.anything()
    );
    expect(alvos[0].update).not.toHaveBeenCalled();
  });

  it("lê a régua sob TRAVA e em ordem fixa", async () => {
    /*
     * Sem `FOR UPDATE`, duas mensagens simultâneas leriam os mesmos contadores
     * e escolheriam a mesma pessoa — e leads chegam em rajada. Sem `ORDER BY
     * id`, duas transações que peguem as mesmas linhas em ordens diferentes
     * travam uma na outra.
     */
    await DistribuirAtendimentoService(7, 21, true);

    expect(regras).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 21, active: true },
        order: [["id", "ASC"]],
        lock: "UPDATE"
      })
    );
  });
});

describe("nunca derruba o webhook", () => {
  it("engole o erro e devolve vazio", async () => {
    // Roda depois de a mensagem do cliente já estar gravada: um erro ao
    // ESCOLHER um dono não pode custar o recebimento.
    regras.mockRejectedValue(new Error("banco fora"));

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r).toEqual({});
    expect(logger.error).toHaveBeenCalled();
  });

  it("CONFERE o retorno do UpdateTicketService em vez de confiar nele", async () => {
    /*
     * Ele engole o próprio erro e devolve `undefined`. Sem conferir, um
     * atendimento que não mudou seria contado como distribuído — foi assim que
     * um script relatou "3 movidos, 0 falhas" com os três parados.
     */
    atualizarTicket.mockResolvedValue(undefined);

    const r = await DistribuirAtendimentoService(7, 21, true);

    expect(r.atribuidoA).toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
    expect((Ticket as any).update).not.toHaveBeenCalled();
  });
});
