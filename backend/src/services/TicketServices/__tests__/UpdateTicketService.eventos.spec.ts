/*
 * O que o UpdateTicketService DISPARA em cada mudança de status: os eventos
 * do webhook de automação e os do socket.
 *
 * Quais eventos o webhook de automação recebe em cada mudança de status.
 *
 * É o contrato com o agente de IA (`agente-atendimento-whatsapp`, em
 * `lib/crm.ts`): `ticket.accepted`/`ticket.assigned` pausam o agente,
 * `ticket.closed`/`ticket.resolved`/`ticket.returned` o retomam. Errar aqui
 * não dá erro em lugar nenhum — só faz o robô responder por cima do humano,
 * ou o cliente ficar sem resposta de ninguém.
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

import RemoverEtiquetaDeSuporteService from "../RemoverEtiquetaDeSuporteService";
import EnviarPesquisaDeSatisfacaoService from "../../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService";

const eventosEnviados = (): string[] =>
  mock(DispatchAutomationWebhook).mock.calls.map(c => c[1].event);

const payloadDo = (evento: string): any =>
  mock(DispatchAutomationWebhook).mock.calls.map(c => c[1]).find(p => p.event === evento);

beforeEach(() => {
  jest.clearAllMocks();
  mockEmits.length = 0;
});

describe("devolver para a fila (open -> pending)", () => {
  const devolver = async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1
    } as any);
  };

  it("dispara ticket.returned", async () => {
    await devolver();

    expect(eventosEnviados()).toContain("ticket.returned");
  });

  it("o payload diz de quem era o atendimento e que agora não é de ninguém", async () => {
    await devolver();

    const payload = payloadDo("ticket.returned");
    expect(payload).toMatchObject({
      event: "ticket.returned",
      number: "5511999999999",
      contactName: "Cliente",
      ticketId: 77,
      ticketUuid: "uuid-77",
      queueId: 3,
      userId: null,
      previousUserId: 9,
      companyId: 1
    });
  });

  it("devolução do job de inatividade leva motivoDevolucao no ticket.returned", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1,
      actionOrigin: "system",
      devolucaoAoAgente: { motivo: "inatividade" }
    } as any);

    expect(payloadDo("ticket.returned")).toMatchObject({ motivoDevolucao: "inatividade" });
    expect(payloadDo("ticket.returned")).not.toHaveProperty("iaRespondeNaDevolucao");
  });

  it("inatividade com 'IA responde' ligado leva iaRespondeNaDevolucao no ticket.returned", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1,
      actionOrigin: "system",
      devolucaoAoAgente: { motivo: "inatividade", iaResponde: true }
    } as any);

    expect(payloadDo("ticket.returned")).toMatchObject({
      motivoDevolucao: "inatividade",
      iaRespondeNaDevolucao: true
    });
  });

  it("devolução pelo botão NÃO leva motivoDevolucao", async () => {
    await devolver();

    expect(payloadDo("ticket.returned")).not.toHaveProperty("motivoDevolucao");
  });

  it("não dispara accepted nem assigned junto", async () => {
    await devolver();

    expect(DispatchTicketAcceptedWebhook).not.toHaveBeenCalled();
    expect(eventosEnviados()).not.toContain("ticket.assigned");
    expect(eventosEnviados()).not.toContain("ticket.closed");
  });

  /*
   * Aceitar NÃO tira da coluna Suporte (desde 2026-10-17).
   *
   * A aba já saía pelo status, mas no Kanban o card ficava parado no
   * Suporte: a fila de handoff mostrava como pendente o que alguém tinha
   * acabado de pegar. Sem coluna, o card cai na raia padrão do quadro
   * ("Em aberto").
   *
   * Isto INVERTEU a decisão de 2026-08-18; 2026-09-30 passou a tirar só com
   * etapa anterior; 2026-10-17 voltou a NÃO tirar (o card sumia do Suporte
   * ao aceitar pelo "Conversa" do Kanban). O teste existe para a próxima
   * inversão ser de propósito.
   */
  it("aceitar TIRA a etiqueta Suporte (decisão de 2026-10-28)", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);

    expect(RemoverEtiquetaDeSuporteService).toHaveBeenCalledWith({
      ticketId: 77,
      companyId: 1,
      manterSeFicarSemEtapa: true
    });
  });

  it("falhar ao tirar a etiqueta NÃO desfaz o aceite", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);
    mock(RemoverEtiquetaDeSuporteService).mockRejectedValueOnce(new Error("banco"));

    const r = await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    expect(r?.ticket?.status).toBe("open");
    expect(DispatchTicketAcceptedWebhook).toHaveBeenCalled();
  });

  it("finalizar TIRA o ticket da coluna de Suporte", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);

    expect(mock(RemoverEtiquetaDeSuporteService)).toHaveBeenCalledWith({
      ticketId: 77,
      companyId: 1
    });
  });

  /*
   * Mas só quando ele ESTAVA aberto. Reencerrar um ticket que já era `closed`
   * não é um encerramento, e mexer na etiqueta ali reclassificaria um card
   * parado — o mesmo cuidado do `oldStatus !== "closed"` do webhook.
   */
  it("ticket que JÁ era closed não tem a etiqueta mexida de novo", async () => {
    const t = ticketComo({ status: "closed", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "9"
    } as any);

    expect(RemoverEtiquetaDeSuporteService).not.toHaveBeenCalled();
  });

  it("tira o ticket da fila de Suporte", async () => {
    /*
     * A aba "Suporte" é `pending` COM a etiqueta; "Aguardando" é `pending`
     * SEM ela. Devolver mexia só em status e atendente, então o atendimento
     * reaparecia na MESMA fila de onde tinha acabado de sair.
     */
    await devolver();

    expect(mock(RemoverEtiquetaDeSuporteService)).toHaveBeenCalledWith({
      ticketId: 77,
      companyId: 1
    });
  });

  it("falhar ao tirar da fila de Suporte NÃO impede a devolução", async () => {
    /*
     * Ticket na aba errada é um incômodo; botão que não funciona é um
     * atendimento preso com quem já saiu.
     */
    mock(RemoverEtiquetaDeSuporteService).mockRejectedValueOnce(
      new Error("banco fora")
    );

    await expect(devolver()).resolves.toBeDefined();
    expect(eventosEnviados()).toContain("ticket.returned");
  });
});

describe("o que já existia continua igual", () => {
  /*
   * ATENÇÃO: aqui existia `it("aceitar NÃO tira da fila de Suporte")`, que
   * guardava a decisão de 2026-08-18. Ela foi INVERTIDA em 2026-08-21: o
   * card ficava parado na coluna Suporte do Kanban depois de aceito, e a
   * fila de handoff mostrava como pendente o que alguém já tinha pegado.
   *
   * Quem cobre a regra de hoje é `it("aceitar tira o ticket da coluna de
   * Suporte")`, no bloco de cima. Não reintroduza o teste antigo sem
   * decidir a questão de novo.
   */

  it("aceitar (pending -> open) dispara ticket.accepted, e não returned", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: undefined });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    expect(DispatchTicketAcceptedWebhook).toHaveBeenCalled();
    expect(eventosEnviados()).not.toContain("ticket.returned");
  });

  it("encerrar dispara ticket.closed, e não returned", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1
    } as any);

    expect(eventosEnviados()).toContain("ticket.closed");
    expect(eventosEnviados()).not.toContain("ticket.returned");
  });

  /*
   * A pesquisa de satisfação sai ao finalizar, e quem é avaliado é quem
   * estava com o atendimento — não quem clicou em Finalizar.
   */
  it("finalizar pede a pesquisa, avaliando o dono anterior", async () => {
    const t = ticketComo({
      status: "open",
      userId: 9,
      user: { id: 9, name: "Ana" }
    });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "3"
    } as any);

    expect(EnviarPesquisaDeSatisfacaoService).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 1,
        actionUserId: "3",
        atendenteId: 9,
        atendenteNome: "Ana"
      })
    );
  });

  it("reencerrar um ticket que já era closed não pede pesquisa de novo", async () => {
    const t = ticketComo({ status: "closed", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 9 },
      companyId: 1,
      actionUserId: "3"
    } as any);

    expect(EnviarPesquisaDeSatisfacaoService).not.toHaveBeenCalled();
  });
});

/*
 * O "delete" do socket significa DUAS coisas neste sistema, e quem está com a
 * conversa aberta escuta o mesmo canal da lista:
 *
 *   sem motivo            o ticket foi apagado (DELETE /tickets/:id)
 *   motivo mudouDePainel  ele só saiu da lista do status antigo
 *
 * Sem essa distinção, aceitar um atendimento expulsava quem aceitou: a lista
 * ia para Atendendo e a conversa da direita voltava para "Selecione um
 * ticket". O bug não dá erro em lugar nenhum — some com a tela e pronto.
 */
describe("o delete do socket diz POR QUE o card saiu", () => {
  const deletesEmitidos = () =>
    mockEmits.filter(e => e.payload?.action === "delete").map(e => e.payload);

  it("aceitar (pending -> open) manda o motivo mudouDePainel", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    const deletes = deletesEmitidos();

    expect(deletes.length).toBeGreaterThan(0);
    deletes.forEach(d => {
      expect(d.motivo).toBe("mudouDePainel");
      expect(d.ticketId).toBe(77);
    });
  });

  it("devolver para a fila (open -> pending) também", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "pending", userId: null },
      companyId: 1
    } as any);

    deletesEmitidos().forEach(d => expect(d.motivo).toBe("mudouDePainel"));
  });

  /*
   * Status igual e mesmo atendente não tiram o card de lista nenhuma, então
   * não há por que anunciar saída.
   */
  it("mudança que não troca de painel não emite delete", async () => {
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    expect(deletesEmitidos()).toHaveLength(0);
  });

  /*
   * O update continua saindo com o ticket inteiro: é ele que entrega o
   * atendimento já no painel novo, e é dele que a conversa aberta tira o
   * status novo.
   */
  it("o update do ticket continua sendo emitido", async () => {
    const t = ticketComo({ status: "pending", userId: null, user: null });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1
    } as any);

    const updates = mockEmits.filter(e => e.payload?.action === "update");

    expect(updates.length).toBeGreaterThan(0);
    expect(updates[0].payload.ticket.id).toBe(77);
    expect(updates[0].payload.motivo).toBeUndefined();
  });
});

describe("finalizar não pode parecer uma transferência", () => {
  /*
   * Os dois botões de finalizar mandam `userId: <quem clicou>` junto do
   * `status: closed`. Quem fecha um atendimento que era de outra pessoa — ou
   * que não tinha dono — fazia o CRM anunciar `ticket.assigned` E
   * `ticket.closed` no mesmo instante.
   *
   * Um manda o agente de IA PAUSAR e o outro manda RETOMAR; os dois saem sem
   * `await` e chegam na ordem que a rede decidir (medido em produção,
   * 2026-08-20: três segundos de diferença). Chegando o "pausar" por último, o
   * agente fica mudo num atendimento fechado.
   */
  const finalizar = async (dono?: number) => {
    const t = ticketComo(
      dono
        ? { status: "open", userId: dono, user: { id: dono } }
        : { status: "pending", userId: null, user: null }
    );
    mock(ShowTicketService).mockResolvedValue(t);

    return UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "closed", userId: 42 },
      companyId: 1
    } as any);
  };

  it("fechar um atendimento de OUTRO atendente não dispara assigned", async () => {
    await finalizar(9);

    expect(eventosEnviados()).toContain("ticket.closed");
    expect(eventosEnviados()).not.toContain("ticket.assigned");
  });

  it("fechar um atendimento SEM dono também não dispara assigned", async () => {
    await finalizar();

    expect(eventosEnviados()).toContain("ticket.closed");
    expect(eventosEnviados()).not.toContain("ticket.assigned");
  });

  it("transferir (sem fechar) continua disparando assigned", async () => {
    // A guarda é sobre o ENCERRAMENTO, não sobre a troca de dono: quem
    // realmente transfere precisa continuar pausando o agente.
    const t = ticketComo({ status: "open", userId: 9, user: { id: 9 } });
    mock(ShowTicketService).mockResolvedValue(t);

    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 42 },
      companyId: 1
    } as any);

    expect(eventosEnviados()).toContain("ticket.assigned");
    expect(eventosEnviados()).not.toContain("ticket.closed");
  });
});

describe("dar dono a um atendimento em espera é aceitá-lo (2026-10-28)", () => {
  /*
   * Transferir e o "Responsável" do card do Kanban mandam só `userId`. Num
   * `pending` isso deixava o atendimento em espera COM dono — continuava na
   * aba Suporte e não aparecia na Equipe de quem recebeu (IBTECH, 27/10).
   */
  const atribuir = async (estado: any, ticketData: any) => {
    const t = ticketComo(estado);
    mock(ShowTicketService).mockResolvedValue(t);
    await UpdateTicketService({
      ticketId: 77,
      ticketData,
      companyId: 1,
      actionUserId: "42"
    } as any);
    return t;
  };

  it("pendente que ganha dono SEM status vira aberto, e é aceite", async () => {
    const t = await atribuir(
      { status: "pending", userId: null, user: null },
      { userId: 42 }
    );

    expect(t.status).toBe("open");
    expect(t.userId).toBe(42);
    expect(DispatchTicketAcceptedWebhook).toHaveBeenCalled();
  });

  it("o pendente que JÁ tinha dono (o estado quebrado) também abre", async () => {
    const t = await atribuir(
      { status: "pending", userId: 42, user: { id: 42 } },
      { userId: 42 }
    );

    expect(t.status).toBe("open");
  });

  it("status pending explícito (rateio, Vincular Responsável) continua pending", async () => {
    const t = await atribuir(
      { status: "pending", userId: null, user: null },
      { status: "pending", userId: 42 }
    );

    expect(t.status).toBe("pending");
  });

  it("tirar o dono (userId nulo) não abre nada", async () => {
    const t = await atribuir(
      { status: "pending", userId: 42, user: { id: 42 } },
      { userId: null }
    );

    expect(t.status).toBe("pending");
  });

  it("grupo continua pendente (vive na aba Grupos)", async () => {
    const t = await atribuir(
      { status: "pending", userId: null, user: null, isGroup: true },
      { userId: 42 }
    );

    expect(t.status).toBe("pending");
  });

  it("encerrado que ganha dono sem status não é reaberto", async () => {
    const t = await atribuir(
      { status: "closed", userId: null, user: null },
      { userId: 42 }
    );

    expect(t.status).toBe("closed");
  });
});

describe("reabrir um atendimento finalizado pausa o agente (2026-11-12)", () => {
  /*
   * Regra do Fabio: finalizar solta o agente; a loja voltar a falar reabre e
   * pausa. O campo de resposta do painel só libera com o ticket aberto: a
   * pessoa clica em Reabrir (closed -> open) e responde. Antes esta transição
   * não mandava nada e o agente pausava só 2 h pela fala solta.
   */
  const reabrir = async (estado: any, extra: any = {}) => {
    const t = ticketComo(estado);
    mock(ShowTicketService).mockResolvedValue(t);
    await UpdateTicketService({
      ticketId: 77,
      ticketData: { status: "open", userId: 9 },
      companyId: 1,
      ...extra
    } as any);
    return t;
  };

  it("closed -> open dispara ticket.accepted", async () => {
    await reabrir({ status: "closed", userId: 9, user: { id: 9 } });
    expect(DispatchTicketAcceptedWebhook).toHaveBeenCalledTimes(1);
  });

  it("vale também quando quem reabre não é quem tinha fechado", async () => {
    await reabrir({ status: "closed", userId: 5, user: { id: 5 } });
    expect(DispatchTicketAcceptedWebhook).toHaveBeenCalledTimes(1);
  });

  it("naoPausarAgente segue segurando o aviso", async () => {
    await reabrir({ status: "closed", userId: null, user: null }, { naoPausarAgente: true });
    expect(DispatchTicketAcceptedWebhook).not.toHaveBeenCalled();
  });

  it("não manda retomada junto", async () => {
    await reabrir({ status: "closed", userId: 9, user: { id: 9 } });
    expect(eventosEnviados()).not.toContain("ticket.closed");
    expect(eventosEnviados()).not.toContain("ticket.returned");
  });
});
