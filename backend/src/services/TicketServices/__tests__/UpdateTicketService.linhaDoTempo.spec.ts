/*
 * O que o UpdateTicketService REGISTRA na linha do tempo do atendimento.
 *
 * Os marcadores penduram nos MESMOS ifs que decidem o webhook do agente de
 * IA, de propósito: com uma régua própria, um dia o agente seria pausado sem
 * que a conversa mostrasse por quê — ou o contrário. Estes testes existem para
 * travar esse par.
 *
 * O serviço tem muita dependência de infraestrutura; aqui tudo o que não é a
 * decisão do evento vira mock.
 */
const ticketFake = {
  id: 77,
  uuid: "uuid-77",
  status: "open",
  queueId: 3,
  userId: 9,
  contact: { number: "5511999999999", name: "Cliente" },
  user: { id: 9 },
  companyId: 1,
  isGroup: false,
  update: jest.fn(),
  reload: jest.fn(),
  save: jest.fn()
};

jest.mock("../ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ update: jest.fn(), save: jest.fn() }))
}));
jest.mock("../DispatchTicketAcceptedWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../RemoverEtiquetaDeSuporteService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ removida: true }))
}));
jest.mock("../../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ enviada: false })
}));
jest.mock("../DispatchAutomationWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
/*
 * Quem decide o motivo é o resolvedor, e é dele que sai o texto gravado em
 * `Tickets.closeReason`. Pôr o motivo no ticket de entrada não serve: o
 * serviço o SOBRESCREVE com o que o resolvedor devolver.
 */
jest.mock(
  "../../TicketCloseReasonServices/ResolverMotivoDeFinalizacaoService",
  () => ({
    __esModule: true,
    default: jest.fn(async () => ({
      closeReasonId: 4,
      closeReason: "Orçamento recusado",
      closeNote: "cliente achou caro"
    }))
  })
);
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ value: "disabled" }))
}));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 9, name: "Atendente" }))
}));
jest.mock("../../WhatsappService/ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 1, greetingMessage: "" }))
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/wbotMessageListener", () => ({
  verifyMessage: jest.fn()
}));
jest.mock("../../../helpers/GetTicketWbot", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/CheckContactOpenTickets", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../helpers/SetTicketMessagesAsRead", () => ({
  __esModule: true,
  default: jest.fn()
}));
/*
 * O socket precisa CAPTURAR o que foi emitido, nao so engolir: e no payload
 * que mora a diferenca entre "o ticket sumiu" e "o ticket mudou de aba".
 * A cadeia .to().to().emit() devolve ela mesma, entao qualquer encadeamento
 * cai no mesmo emit.
 */
const mockEmits: { evento: string; payload: any }[] = [];
jest.mock("../../../libs/socket", () => {
  const cadeia: any = {
    to: () => cadeia,
    emit: (evento: string, payload: any) => {
      mockEmits.push({ evento, payload });
      return cadeia;
    }
  };
  return { getIO: () => cadeia };
});
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  // O serviço lê a configuração de avaliação logo no começo; sem isto ele
  // estoura antes de chegar ao webhook, e o erro é engolido pelo catch.
  default: { findOne: jest.fn(async () => null) }
}));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(async () => ({ id: 1 })) }
}));

import UpdateTicketService from "../UpdateTicketService";
import ShowTicketService from "../ShowTicketService";
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import DispatchTicketAcceptedWebhook from "../DispatchTicketAcceptedWebhook";

const mock = (fn: any) => fn as jest.Mock;

/**
 * Monta o ticket no estado ANTES da mudança.
 *
 * O `update` **ignora campo `undefined`**, como o do Sequelize: a tela de
 * "Retornar" manda só `status` e `userId`, então `queueId` chega indefinido e
 * o valor atual tem de sobreviver. Um mock que atribuísse `undefined` faria o
 * teste acusar perda de fila que não acontece na produção.
 */
const ticketComo = (estado: any) => {
  const t: any = {
    ...ticketFake,
    ...estado,
    update: jest.fn(async (dados: any) => {
      Object.entries(dados).forEach(([campo, valor]) => {
        if (valor !== undefined) t[campo] = valor;
      });
      return t;
    }),
    reload: jest.fn(async () => t),
    save: jest.fn()
  };
  return t;
};

import RegistrarEventoDoTicketService from "../../TicketEventServices/RegistrarEventoDoTicketService";

const mock2 = (fn: any) => fn as jest.Mock;

/** Os acontecimentos registrados na linha do tempo, na ordem. */
const registrados = (): string[] =>
  mock2(RegistrarEventoDoTicketService).mock.calls.map(c => c[0].type);

const registroDe = (tipo: string): any =>
  mock2(RegistrarEventoDoTicketService)
    .mock.calls.map(c => c[0])
    .find(r => r.type === tipo);

beforeEach(() => {
  jest.clearAllMocks();
  mockEmits.length = 0;
});

describe("aceitar (pending -> open)", () => {
  const aceitar = async () => {
    const t = ticketComo({ status: "pending", userId: null, user: undefined });
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);
  };

  it("registra `accepted` com quem aceitou", async () => {
    await aceitar();

    expect(registrados()).toContain("accepted");
    expect(registroDe("accepted").userId).toBe(9);
  });

  /*
   * Aceitar NÃO é transferir. Os dois casos moram no mesmo if/else e o ticket
   * ganha dono nos dois — se `transferred` saísse aqui, todo aceite viraria
   * duas linhas na conversa, uma delas dizendo "transferido de  para Ana".
   */
  it("não registra transferência junto", async () => {
    await aceitar();

    expect(registrados()).not.toContain("transferred");
  });
});

describe("aceite vindo do celular", () => {
  /*
   * O caso real que apareceu na PRIMEIRA meia hora em produção: três aceites
   * em três empresas, todos sem dono. Não era defeito — é o atendente
   * respondendo pelo aparelho (`AcceptTicketFromPhoneReply`), e o eco da
   * Coexistência não traz identidade: das 41.210 respostas de celular em 30
   * dias, zero têm userId.
   *
   * Sem a origem, a conversa mostraria "Atendimento aceito" sem nome e sem
   * explicação — justamente nas empresas em que quase tudo é respondido pelo
   * celular.
   */
  it("guarda o MEIO quando não há quem creditar", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: undefined });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open" },
      companyId: 1,
      actionOrigin: "phone"
    } as any);

    expect(registroDe("accepted").payload.via).toBe("phone");
    expect(registroDe("accepted").userId).toBeNull();
  });
});

describe("transferir para outro atendente", () => {
  const transferir = async () => {
    const t = ticketComo({
      status: "open",
      userId: 9,
      user: { id: 9, name: "Ana" }
    });
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 12 },
      companyId: 1,
      actionUserId: "3"
    } as any);
  };

  it("registra `transferred`", async () => {
    await transferir();

    expect(registrados()).toContain("transferred");
  });

  /*
   * A fotografia do NOME anterior é lida antes do update. Sem ela, a conversa
   * diria "Transferido de  para Bruno" no dia em que a Ana saísse da empresa e
   * a FK virasse nula.
   */
  it("guarda de quem era o atendimento, pelo nome", async () => {
    await transferir();

    expect(registroDe("transferred").payload).toEqual(
      expect.objectContaining({ fromUserId: 9, fromUserName: "Ana" })
    );
  });

  /*
   * Quem MOVEU não é nenhum dos dois lados: o supervisor passa o atendimento
   * de uma pessoa para outra. Creditar a transferência ao destinatário faria a
   * conversa dizer que ele pegou o ticket sozinho.
   */
  it("o autor é quem clicou, não quem recebeu", async () => {
    await transferir();

    expect(registroDe("transferred").userId).toBe(3);
  });
});

describe("devolver para a fila (open -> pending)", () => {
  const devolver = async () => {
    const t = ticketComo({
      status: "open",
      userId: 9,
      user: { id: 9, name: "Ana" }
    });
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1
    } as any);
  };

  it("registra `returned`", async () => {
    await devolver();

    expect(registrados()).toContain("returned");
  });

  /*
   * `ticket.userId` já é NULO neste ponto — é o estado depois da devolução.
   * Usá-lo como autor deixaria o marcador sem nome justamente no evento em que
   * a pergunta é "quem largou este atendimento?".
   */
  it("o autor é quem devolveu, e não o vazio que ficou", async () => {
    await devolver();

    expect(registroDe("returned").userId).toBe(9);
    expect(registroDe("returned").payload.previousUserName).toBe("Ana");
  });
});

describe("finalizar", () => {
  const finalizar = async () => {
    const t = ticketComo({
      status: "open",
      userId: 9,
      user: { id: 9, name: "Ana" }
    });
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);
  };

  it("registra `closed` com o motivo COPIADO", async () => {
    await finalizar();

    expect(registrados()).toContain("closed");
    expect(registroDe("closed").payload).toEqual(
      expect.objectContaining({ closeReason: "Orçamento recusado" })
    );
  });

  /*
   * Finalizar manda `userId: <quem clicou>` junto do `status: closed`, e é
   * exatamente por isso que o ramo da transferência exige `status !== closed`.
   * Sem essa guarda, encerrar o atendimento de outra pessoa registraria uma
   * transferência que nunca houve — e ainda pausaria o agente de IA num
   * atendimento que estava acabando.
   */
  it("encerrar não vira transferência", async () => {
    await finalizar();

    expect(registrados()).not.toContain("transferred");
  });
});
