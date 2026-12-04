/*
 * Devolver para a fila o atendimento que esfriou — e com isso despausar o
 * agente de IA naquele contato.
 *
 * O que importa aqui é QUANDO devolver e, principalmente, quando NÃO devolver:
 * errar para o lado de devolver demais põe o robô respondendo por cima de um
 * atendente que está no meio da conversa; errar para o lado de não devolver
 * devolve o defeito original — o agente pausado para sempre naquele contato.
 */
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ ticket: { status: "pending" } }))
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), update: jest.fn() }
}));
jest.mock("../EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../AgenteTravadoPelaColunaService", () => ({
  __esModule: true,
  ticketsComAgenteTravado: jest.fn(async () => new Set())
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import { Op } from "sequelize";
import DespausarAgenteInativoService, {
  CHAVE_DESPAUSAR,
  CHAVE_HORAS,
  CHAVE_PRESERVA_ATENDENTE,
  CHAVE_MINUTOS,
  CHAVE_SO_CLIENTE_ESPERANDO,
  CHAVE_IA_RESPONDE,
  HORAS_PADRAO,
  MAX_POR_RODADA,
  SEM_ETIQUETA_QUE_SEGURA_SQL,
  SEM_ETIQUETA_QUE_SEGURA_COM_IA_RESPONDE_SQL,
  IA_JA_ATENDEU_SQL,
  DIAS_CONVERSA_RECENTE
} from "../DespausarAgenteInativoService";
import UpdateTicketService from "../UpdateTicketService";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import Ticket from "../../../models/Ticket";
import Message from "../../../models/Message";
import { ticketsComAgenteTravado } from "../AgenteTravadoPelaColunaService";

const atualizar = UpdateTicketService as unknown as jest.Mock;
const lerSetting = ListSettingsServiceOne as unknown as jest.Mock;
const buscarTickets = Ticket.findAll as unknown as jest.Mock;
const gravarTicket = Ticket.update as unknown as jest.Mock;
const buscarMensagens = Message.findAll as unknown as jest.Mock;
const buscarTravados = ticketsComAgenteTravado as unknown as jest.Mock;

/** As três chaves respondidas de uma vez, na ordem em que o serviço as lê. */
const configurar = ({
  ligado = "enabled",
  horas,
  preservaAtendente,
  minutos,
  soCliente,
  iaResponde
}: {
  ligado?: string | null;
  horas?: string;
  preservaAtendente?: string;
  minutos?: string;
  soCliente?: string;
  iaResponde?: string;
} = {}) => {
  lerSetting.mockImplementation(async ({ key }: any) => {
    if (key === CHAVE_DESPAUSAR) {
      return ligado === null ? undefined : { value: ligado };
    }
    if (key === CHAVE_HORAS) {
      return horas === undefined ? undefined : { value: horas };
    }
    if (key === CHAVE_MINUTOS) {
      return minutos === undefined ? undefined : { value: minutos };
    }
    if (key === CHAVE_SO_CLIENTE_ESPERANDO) {
      return soCliente === undefined ? undefined : { value: soCliente };
    }
    if (key === CHAVE_IA_RESPONDE) {
      return iaResponde === undefined ? undefined : { value: iaResponde };
    }
    if (key === CHAVE_PRESERVA_ATENDENTE) {
      return preservaAtendente === undefined
        ? undefined
        : { value: preservaAtendente };
    }
    return undefined;
  });
};

const tickets = (...ids: number[]) =>
  ids.map(id => ({
    id,
    updatedAt: new Date("2026-08-01T10:00:00Z"),
    unreadMessages: 0
  }));

describe("DespausarAgenteInativoService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buscarTickets.mockResolvedValue([]);
    buscarMensagens.mockResolvedValue([]);
    gravarTicket.mockResolvedValue([1]);
    atualizar.mockResolvedValue({ ticket: { status: "pending" } });
    buscarTravados.mockResolvedValue(new Set());
  });

  describe("o contador de não lidas", () => {
    /*
     * `UpdateTicketService` começa por `SetTicketMessagesAsRead`, que ZERA o
     * `unreadMessages`. Isso é honesto no botão Retornar — apertado por quem
     * acabou de ler a conversa — e não aqui: o job não leu nada. Medido em
     * 2026-08-28, 1.843 dos 2.717 vencidos têm o contador em 1, e perdê-lo
     * apagaria o badge de "cliente escreveu e ninguém respondeu" na aba FixIA.
     */
    it("é restaurado com o valor EXATO que estava lá", async () => {
      configurar();
      buscarTickets.mockResolvedValue([
        { id: 101, updatedAt: new Date(), unreadMessages: 3 }
      ]);

      await DespausarAgenteInativoService(9);

      expect(gravarTicket).toHaveBeenCalledWith(
        { unreadMessages: 3 },
        expect.objectContaining({
          where: { id: 101, companyId: 9 },
          silent: true
        })
      );
    });

    it("NÃO inventa badge onde o contador já era zero", async () => {
      // O `MarcarComoNaoLidoService` tem piso 1 — reusá-lo aqui criaria badge
      // em 874 conversas cuja última mensagem foi NOSSA, ou seja, em que quem
      // deve resposta é o cliente.
      configurar();
      buscarTickets.mockResolvedValue(tickets(101));

      await DespausarAgenteInativoService(9);

      expect(gravarTicket).not.toHaveBeenCalled();
    });

    it("não é restaurado quando a devolução não aconteceu", async () => {
      configurar();
      buscarTickets.mockResolvedValue([
        { id: 101, updatedAt: new Date(), unreadMessages: 2 }
      ]);
      atualizar.mockResolvedValue({ ticket: { status: "open" } });

      await DespausarAgenteInativoService(9);

      expect(gravarTicket).not.toHaveBeenCalled();
    });

    it("falhar ao restaurar não invalida a devolução", async () => {
      configurar();
      buscarTickets.mockResolvedValue([
        { id: 101, updatedAt: new Date(), unreadMessages: 1 }
      ]);
      gravarTicket.mockRejectedValue(new Error("banco fora"));

      const resumo = await DespausarAgenteInativoService(9);

      expect(resumo.devolvidos).toBe(1);
      expect(resumo.falhas).toBe(0);
    });
  });

  it("devolve para a fila com userId nulo — é o que despausa o agente", async () => {
    configurar();
    buscarTickets.mockResolvedValue(tickets(101));

    const resumo = await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledTimes(1);
    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 101,
        companyId: 9,
        ticketData: { status: "pending", userId: null }
      })
    );
    expect(resumo.devolvidos).toBe(1);
  });

  it("marca a devolução como do SISTEMA, para a linha do tempo não creditar quem não fez nada", async () => {
    // Sem isto o marcador escreveria "Fulano devolveu o atendimento para a
    // fila" — e o Fulano estava dormindo.
    configurar();
    buscarTickets.mockResolvedValue(tickets(101));

    await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({ actionOrigin: "system" })
    );
  });

  it("manda o motivo 'inatividade', para o agente só soltar a pausa e esperar o cliente chamar", async () => {
    configurar();
    buscarTickets.mockResolvedValue(tickets(101));

    await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({ devolucaoAoAgente: { motivo: "inatividade" } })
    );
  });

  it("com 'IA responde' ligado na empresa, manda a bandeira junto do motivo", async () => {
    configurar({ iaResponde: "enabled" });
    buscarTickets.mockResolvedValue(tickets(101));

    await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({
        devolucaoAoAgente: { motivo: "inatividade", iaResponde: true }
      })
    );
  });

  it("'IA responde' só liga com 'enabled' explícito", async () => {
    configurar({ iaResponde: "disabled" });
    buscarTickets.mockResolvedValue(tickets(101));

    await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({ devolucaoAoAgente: { motivo: "inatividade" } })
    );
  });

  it("não faz NADA quando o interruptor da empresa está desligado", async () => {
    configurar({ ligado: "disabled" });

    const resumo = await DespausarAgenteInativoService(9);

    expect(resumo.desligado).toBe(true);
    expect(buscarTickets).not.toHaveBeenCalled();
    expect(atualizar).not.toHaveBeenCalled();
  });

  it("empresa sem a chave gravada nasce DESLIGADA", async () => {
    // Ausente = desligado, ao contrário dos avisos de atribuição: ligar isto
    // devolve centenas de atendimentos de uma vez, e essa é decisão de quem
    // opera — não efeito de um deploy.
    configurar({ ligado: null });

    const resumo = await DespausarAgenteInativoService(9);

    expect(resumo.desligado).toBe(true);
    expect(buscarTickets).not.toHaveBeenCalled();
  });

  it("descarta o candidato que teve MENSAGEM depois do corte", async () => {
    /*
     * O caso perigoso, e ele é real: medido em 2026-08-28, 118 dos 2.956
     * atendimentos abertos têm mensagem gravada DEPOIS do `updatedAt`. Pelo
     * `updatedAt` sozinho eles pareceriam parados, e devolver conversa viva
     * põe o robô respondendo por cima do atendente.
     */
    configurar();
    buscarTickets.mockResolvedValue(tickets(101, 102));
    buscarMensagens.mockResolvedValue([
      { ticketId: 102, ultima: new Date("2026-08-28T12:00:00Z") }
    ]);

    const resumo = await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledTimes(1);
    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 101 })
    );
    expect(resumo.comInteracaoRecente).toBe(1);
  });

  it("procura só mensagem VIVA — histórico importado não conta como interação", async () => {
    configurar();
    buscarTickets.mockResolvedValue(tickets(101));

    await DespausarAgenteInativoService(9);

    const where = buscarMensagens.mock.calls[0][0].where;
    expect(where.importedHistory).toBe(false);
    expect(where.companyId).toBe(9);
  });

  it("olha só atendimentos ABERTOS e não-grupo, do mais parado para o menos", async () => {
    // `pending` e `closed` já estão com o agente retomado: devolvê-los seria
    // mais um evento para o agente sem nada ter mudado.
    configurar();
    buscarTickets.mockResolvedValue(tickets(101));

    await DespausarAgenteInativoService(9);

    const args = buscarTickets.mock.calls[0][0];
    expect(args.where.status).toBe("open");
    expect(args.where.isGroup).toBe(false);
    expect(args.where.companyId).toBe(9);
    expect(args.order).toEqual([["updatedAt", "ASC"]]);
  });

  describe("o atendimento com vendedor atribuído", () => {
    /*
     * Os `open` desta operação são de dois tipos: a maioria não tem dono
     * (aceite pelo eco da Coexistência, que não traz identidade) e um punhado
     * tem o nome de quem assumiu de propósito. Devolver o segundo tira a
     * conversa do vendedor que a conhece e põe o robô no lugar — e há loja
     * que quer justamente o contrário. Por isso é escolha da empresa.
     */
    it("é PRESERVADO quando a empresa pediu: nem vira candidato", async () => {
      configurar({ preservaAtendente: "enabled" });
      buscarTickets.mockResolvedValue(tickets(101));

      await DespausarAgenteInativoService(9);

      // No `where`, e não numa peneira em memória: se os 200 mais parados
      // fossem todos de vendedor, a peneira devolveria zero para sempre.
      const args = buscarTickets.mock.calls[0][0];
      expect(args.where.userId).toBeNull();
    });

    it("continua sendo devolvido por padrão — chave ausente é desligado", async () => {
      // Nascer ligada mudaria num deploy o que o job já faz nas empresas que o
      // ligaram, e o sintoma seria "o agente parou de voltar".
      configurar();
      buscarTickets.mockResolvedValue(tickets(101));

      await DespausarAgenteInativoService(9);

      const args = buscarTickets.mock.calls[0][0];
      expect("userId" in args.where).toBe(false);
    });

    it("só o 'enabled' explícito liga a preservação", async () => {
      configurar({ preservaAtendente: "disabled" });
      buscarTickets.mockResolvedValue(tickets(101));

      await DespausarAgenteInativoService(9);

      const args = buscarTickets.mock.calls[0][0];
      expect("userId" in args.where).toBe(false);
    });
  });

  it("o corte usa o prazo da empresa, e não o padrão, quando ele está gravado", async () => {
    configurar({ horas: "8" });
    buscarTickets.mockResolvedValue([]);
    const antes = Date.now();

    await DespausarAgenteInativoService(9);

    const corte: Date = buscarTickets.mock.calls[0][0].where.updatedAt[Op.lt];
    const horasAtras = (antes - corte.getTime()) / 3600000;
    expect(horasAtras).toBeGreaterThanOrEqual(7.99);
    expect(horasAtras).toBeLessThan(8.05);
  });

  it("sem prazo gravado, usa o padrão de 3 horas", async () => {
    configurar();
    buscarTickets.mockResolvedValue([]);
    const antes = Date.now();

    await DespausarAgenteInativoService(9);

    const corte: Date = buscarTickets.mock.calls[0][0].where.updatedAt[Op.lt];
    const horasAtras = (antes - corte.getTime()) / 3600000;
    expect(HORAS_PADRAO).toBe(3);
    expect(horasAtras).toBeGreaterThanOrEqual(2.99);
    expect(horasAtras).toBeLessThan(3.05);
  });

  it.each(["0", "0.5", "-3", "abc", "1000"])(
    "prazo inválido (%s) NÃO cai no padrão: a empresa fica de fora",
    async valor => {
      // Cair em 3h caladamente faria a empresa operar com um prazo que ninguém
      // configurou, e não haveria como descobrir por quê.
      configurar({ horas: valor });

      const resumo = await DespausarAgenteInativoService(9);

      expect(resumo.desligado).toBe(true);
      expect(buscarTickets).not.toHaveBeenCalled();
    }
  );

  it("devolve no máximo MAX_POR_RODADA e conta o resto como adiado", async () => {
    /*
     * O teto é o que impede a primeira rodada de virar rajada: 2.708
     * atendimentos estavam vencidos em 2026-08-28, 409 numa empresa só, e cada
     * devolução dispara um webhook contra o agente.
     */
    configurar();
    const muitos = tickets(...Array.from({ length: 130 }, (_, i) => i + 1));
    buscarTickets.mockResolvedValue(muitos);

    const resumo = await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledTimes(MAX_POR_RODADA);
    expect(resumo.devolvidos).toBe(MAX_POR_RODADA);
    expect(resumo.adiados).toBe(130 - MAX_POR_RODADA);
  });

  it("lê MAIS candidatos que o teto, senão uma fila de descartados travaria o job", async () => {
    // Lendo exatamente 50, uma empresa cujos 50 mais antigos tivessem todos
    // conversa recente não devolveria nada — nem nessa rodada nem em nenhuma
    // das seguintes, porque os mesmos 50 viriam sempre na frente.
    configurar();

    await DespausarAgenteInativoService(9);

    expect(buscarTickets.mock.calls[0][0].limit).toBeGreaterThan(MAX_POR_RODADA);
  });

  it("um ticket que falha não derruba os outros", async () => {
    configurar();
    buscarTickets.mockResolvedValue(tickets(101, 102, 103));
    atualizar
      .mockResolvedValueOnce({ ticket: { status: "pending" } })
      .mockRejectedValueOnce(new Error("banco fora"))
      .mockResolvedValueOnce({ ticket: { status: "pending" } });

    const resumo = await DespausarAgenteInativoService(9);

    expect(atualizar).toHaveBeenCalledTimes(3);
    expect(resumo.devolvidos).toBe(2);
    expect(resumo.falhas).toBe(1);
  });

  it("não conta como devolvido o ticket que não mudou de status", async () => {
    /*
     * O `UpdateTicketService` engole o próprio erro e devolve `undefined`. Sem
     * conferir o retorno, o resumo diria "devolvido" para um atendimento que
     * continua em Equipe com o agente pausado — foi assim que um script de
     * reclassificação relatou "3 movidos, 0 falhas" com os três parados.
     */
    configurar();
    buscarTickets.mockResolvedValue(tickets(101, 102));
    atualizar
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ ticket: { status: "open" } });

    const resumo = await DespausarAgenteInativoService(9);

    expect(resumo.devolvidos).toBe(0);
    expect(resumo.falhas).toBe(2);
  });

  it("sem candidato, não consulta mensagem nenhuma", async () => {
    configurar();
    buscarTickets.mockResolvedValue([]);

    const resumo = await DespausarAgenteInativoService(9);

    expect(buscarMensagens).not.toHaveBeenCalled();
    expect(resumo.devolvidos).toBe(0);
  });

  /*
   * A coluna marcada com `manterAgentePausado`.
   *
   * Aqui não basta deixar o `ticket.returned` ser engolido lá na frente:
   * devolver mexe no atendimento de verdade — o status vai para `pending` e o
   * dono some. O card cairia na FixIA sem gente E sem robô, órfão dos dois
   * lados, que é pior do que o problema que este job existe para resolver.
   */
  describe("a coluna que mantém o agente pausado", () => {
    it("não devolve o card que está numa coluna travada", async () => {
      configurar();
      buscarTickets.mockResolvedValue(tickets(101, 102));
      buscarTravados.mockResolvedValue(new Set([102]));

      const resumo = await DespausarAgenteInativoService(9);

      expect(atualizar).toHaveBeenCalledTimes(1);
      expect(atualizar.mock.calls[0][0].ticketId).toBe(101);
      expect(resumo.devolvidos).toBe(1);
      expect(resumo.travadosPelaColuna).toBe(1);
    });

    it("pergunta em LOTE, só pelos que sobraram do filtro de mensagem", async () => {
      // Uma consulta por ticket seriam 200 idas ao banco a cada dez minutos,
      // para sempre. E perguntar pelos descartados é trabalho sem uso.
      configurar();
      buscarTickets.mockResolvedValue(tickets(101, 102, 103));
      buscarMensagens.mockResolvedValue([{ ticketId: 102, ultima: new Date() }]);

      await DespausarAgenteInativoService(9);

      expect(buscarTravados).toHaveBeenCalledTimes(1);
      expect(buscarTravados).toHaveBeenCalledWith(9, [101, 103]);
    });

    it("falha ao conferir as colunas ADIA a rodada inteira", async () => {
      /*
       * O inverso do "na dúvida siga" do resto do sistema, e de propósito:
       * seguir aqui significa acordar o robô numa fila humana, e adiar custa
       * dez minutos até a rodada seguinte. O preço dos dois erros não é o
       * mesmo.
       */
      configurar();
      buscarTickets.mockResolvedValue(tickets(101, 102));
      buscarTravados.mockRejectedValue(new Error("banco fora"));

      const resumo = await DespausarAgenteInativoService(9);

      expect(atualizar).not.toHaveBeenCalled();
      expect(resumo.devolvidos).toBe(0);
      expect(resumo.falhas).toBe(0);
      expect(resumo.adiados).toBe(2);
    });
  });
});

describe("prazo em minutos e cliente esperando (Mac Fix, 2026-11-18)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buscarTickets.mockResolvedValue([]);
    buscarMensagens.mockResolvedValue([]);
    buscarTravados.mockResolvedValue(new Set());
  });

  it("os minutos vencem as horas", async () => {
    configurar({ horas: "8", minutos: "10" });
    const antes = Date.now();
    await DespausarAgenteInativoService(94);
    const corte: Date = buscarTickets.mock.calls[0][0].where.updatedAt[Op.lt];
    const minutosAtras = (antes - corte.getTime()) / 60000;
    expect(minutosAtras).toBeGreaterThanOrEqual(9.99);
    expect(minutosAtras).toBeLessThan(10.1);
  });

  it.each(["0", "4", "2.5", "abc", "20000"])(
    "minuto inválido (%s) deixa a empresa de fora, sem cair nas horas",
    async valor => {
      configurar({ horas: "3", minutos: valor });
      const resumo = await DespausarAgenteInativoService(94);
      expect(resumo.desligado).toBe(true);
      expect(buscarTickets).not.toHaveBeenCalled();
    }
  );

  it("com cliente esperando ligado, só entra quem o cliente falou por último", async () => {
    configurar({ minutos: "10", soCliente: "enabled" });
    await DespausarAgenteInativoService(94);
    expect(buscarTickets.mock.calls[0][0].where.lastMessageFromMe).toBe(false);
  });

  it("desligado, não filtra por quem falou por último", async () => {
    configurar({ minutos: "10" });
    await DespausarAgenteInativoService(94);
    expect(buscarTickets.mock.calls[0][0].where).not.toHaveProperty(
      "lastMessageFromMe"
    );
  });

  it("nunca devolve atendimento com a etiqueta IA Desligada nem Suporte (filtro no where)", async () => {
    configurar();
    buscarTickets.mockResolvedValue([]);

    await DespausarAgenteInativoService(9);

    const where = buscarTickets.mock.calls[0][0].where;
    const sql = where[Op.and].map((l: any) => l.val).join(" ");
    expect(where[Op.and][0].val).toBe(SEM_ETIQUETA_QUE_SEGURA_SQL);
    expect(sql).toContain("NOT EXISTS");
    expect(sql).toContain("'ia desligada'");
    expect(sql).toContain("'suporte'");
    expect(sql).not.toContain("'ia pausada'");
    expect(sql).toContain('tt."ticketId" = "Ticket"."id"');
  });

  it("com 'IA responde' ligado, Suporte volta só com o cliente esperando; IA Desligada segura sempre", async () => {
    configurar({ iaResponde: "enabled" });
    buscarTickets.mockResolvedValue([]);

    await DespausarAgenteInativoService(9);

    const filtro = buscarTickets.mock.calls[0][0].where[Op.and][0].val;
    expect(filtro).toBe(SEM_ETIQUETA_QUE_SEGURA_COM_IA_RESPONDE_SQL);
    // IA Desligada: NOT EXISTS sozinho, sem escape pelo "cliente falou por último".
    expect(filtro).toMatch(/^\(NOT EXISTS \([\s\S]*'ia desligada'[\s\S]*?\) AND \(/);
    // Suporte: ou não tem a etiqueta, ou o cliente falou por último.
    expect(filtro).toMatch(
      /AND \(NOT EXISTS \([\s\S]*'suporte'[\s\S]*\) OR "Ticket"\."lastMessageFromMe" = false\)\)$/
    );
  });

  it("só devolve contato que a IA já atendeu (família, fornecedor e equipe ficam com a loja)", async () => {
    configurar();
    buscarTickets.mockResolvedValue([]);

    await DespausarAgenteInativoService(9);

    const sqls = buscarTickets.mock.calls[0][0].where[Op.and].map((l: any) => l.val);
    expect(sqls).toContain(IA_JA_ATENDEU_SQL);
    expect(IA_JA_ATENDEU_SQL).toContain(`m."origin" = 'ai'`);
    expect(IA_JA_ATENDEU_SQL).toContain('t2."contactId" = "Ticket"."contactId"');
  });

  it("só devolve conversa com mensagem nos últimos dias (ligar a opção não acorda o passivo)", async () => {
    configurar();
    buscarTickets.mockResolvedValue([]);
    const antes = Date.now();

    await DespausarAgenteInativoService(9);

    const sql = buscarTickets.mock.calls[0][0].where[Op.and].map((l: any) => l.val).join(" ");
    const m = sql.match(/mr."createdAt" >= '([^']+)'/);
    expect(m).not.toBeNull();
    const desde = Date.parse(m![1]);
    const esperado = antes - DIAS_CONVERSA_RECENTE * 24 * 60 * 60 * 1000;
    expect(Math.abs(desde - esperado)).toBeLessThan(60 * 1000);
    expect(sql).toContain('mr."importedHistory" = false');
  });
});
