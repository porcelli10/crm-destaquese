/*
 * O popup de atribuição, do lado do UpdateTicketService: em QUAIS
 * transições ele é chamado, e com o quê.
 *
 * O aviso mora aqui, e não em quem chama, porque atribuir tem dois
 * caminhos — a transferência manual e a ação "Vincular Responsável" da
 * automação do Kanban. Duas implementações divergiriam justamente no
 * silêncio: um caminho avisaria e o outro não.
 *
 * O serviço tem muita dependência de infraestrutura; aqui tudo o que não é
 * a decisão do aviso vira mock.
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
jest.mock("../NotificarAtribuicaoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ enviada: false })
}));
jest.mock("../DispatchAutomationWebhook", () => ({
  __esModule: true,
  default: jest.fn()
}));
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


import NotificarAtribuicaoService from "../NotificarAtribuicaoService";

beforeEach(() => {
  jest.clearAllMocks();
  mockEmits.length = 0;
});

const chamada = () => mock(NotificarAtribuicaoService).mock.calls[0]?.[0];

describe("o popup de atribuição", () => {
  it("sai quando um supervisor transfere o atendimento para outra pessoa", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { userId: 12 },
      companyId: 1,
      actionUserId: "3"
    } as any);

    expect(NotificarAtribuicaoService).toHaveBeenCalledTimes(1);
    expect(chamada()).toMatchObject({ companyId: 1, actionUserId: 3, ativo: true });
  });

  /*
   * Aceitar o próprio atendimento também atribui o ticket a alguém. Quem
   * decide não avisar é o serviço (ele compara os dois ids) — aqui o que se
   * afirma é que o `actionUserId` CHEGA lá, senão a comparação nunca
   * aconteceria e todo mundo receberia popup do próprio clique.
   */
  it("leva quem fez a ação, para o serviço poder calar o popup do próprio clique", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);

    expect(chamada()).toMatchObject({ actionUserId: 9 });
  });

  it("a automação pode silenciar o próprio aviso e se identifica", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 54 },
      companyId: 1,
      actionOrigin: "system",
      avisoDeAtribuicao: { ativo: false, automacao: "Varejo → Karine" }
    } as any);

    expect(chamada()).toMatchObject({
      ativo: false,
      automacao: "Varejo → Karine"
    });
  });

  /*
   * Sem esta condição, toda mudança de status de um ticket que já tem dono
   * (finalizar, devolver, trocar de fila) viraria um popup — e a pessoa
   * receberia \"atendimento atribuído a você\" de conversas que já eram dela
   * desde ontem.
   */
  it("NÃO sai quando o dono não mudou", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);

    expect(NotificarAtribuicaoService).not.toHaveBeenCalled();
  });

  it("NÃO sai ao devolver para a fila, que deixa o ticket sem dono", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1
    } as any);

    expect(NotificarAtribuicaoService).not.toHaveBeenCalled();
  });
});
