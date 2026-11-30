/*
 * O card do lead que nasce fechado e SEM mensagem.
 *
 * O quadro esconde atendimento `closed` que nunca teve uma única mensagem —
 * guarda de 2026-08-14, contra lista importada em massa (uma empresa tinha
 * 5.986 assim, 95,6% do quadro dela).
 *
 * A roleta premiada criou o caso que ela não previa: o lead nasce `closed` de
 * propósito — quem preencheu um formulário não está esperando resposta — e,
 * tendo só preenchido o formulário, não tem mensagem nenhuma. O card sumia do
 * quadro, e o lojista lia isso como "a campanha não cadastrou no funil que eu
 * selecionei". Medido em 2026-08-27: 6 atendimentos fechados sem mensagem na
 * base inteira, e só 1 com funil ou coluna — justamente o lead da roleta.
 *
 * Estes testes olham a STRING que chega ao driver, e não o resultado: é onde a
 * condição vive, e as duas quebras de SQL cru que este projeto já levou não
 * apareceram no `tsc` nem em teste com model mockado.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
// Sem conexão padrão: o recorte por conexão do atendente não entra.
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn(async () => ({ id: 6 }))
}));

import ListTicketsServiceKanban from "../ListTicketsServiceKanban";
import Ticket from "../../../models/Ticket";

const buscar = Ticket.findAndCountAll as unknown as jest.Mock;

const guarda = (): string => {
  const where: any = buscar.mock.calls[0][0].where;
  // O `literal` do Sequelize guarda o SQL cru em `.val`.
  const condicoes = (where[Object.getOwnPropertySymbols(where).find(
    s => String(s) === "Symbol(and)"
  ) as any] || []) as any[];
  return condicoes.map(c => c?.val || "").join(" ");
};

beforeEach(async () => {
  jest.clearAllMocks();
  buscar.mockResolvedValue({ count: 0, rows: [] });

  await ListTicketsServiceKanban({
    companyId: 1,
    userId: 1,
    profile: "admin",
    queueIds: [],
    pageNumber: "1"
  } as any);
});

describe("a guarda do atendimento fechado sem mensagem", () => {
  it("deixa passar quem está num FUNIL — o lead da roleta", () => {
    expect(guarda()).toContain(`"Ticket"."pipelineId" IS NOT NULL`);
  });

  it("NÃO paga por um EXISTS sobre as tags — foi medido e não compensa", () => {
    // Ele cobriria o ticket com coluna e sem funil (494 na base, legado), mas
    // entre os fechados SEM mensagem — o único caso que esta guarda decide —
    // são zero. E custava 10x: 25 ms para 251 ms na empresa 9, no caminho mais
    // pesado do quadro.
    expect(guarda()).not.toContain(`"TicketTags"`);
  });

  it("continua escondendo o fechado sem mensagem, sem funil e sem coluna", () => {
    // A guarda original não pode ter sido removida junto: são 5 registros na
    // base que devem seguir fora do quadro, e eram milhares antes das limpezas.
    const sql = guarda();
    expect(sql).toContain(`"Ticket"."status" <> 'closed'`);
    expect(sql).toContain(`FROM "Messages" m`);
  });

  it("mantém o companyId no EXISTS das mensagens", () => {
    // Ele existe para casar com o índice `idx_ms_company_id_ticket_id`, cuja
    // primeira coluna é o `companyId` — sem isso a consulta mais pesada do
    // quadro perde o índice.
    expect(guarda()).toContain(`m."companyId" = "Ticket"."companyId"`);
  });

  it("não deixa um :nome do Sequelize solto na condição", () => {
    // Duas quebras de SQL cru deste projeto vieram daqui: `[[:space:]]` virou
    // um replacement inexistente, e `'\s+'` num template literal perdeu a
    // barra e passou a casar a letra s.
    expect(guarda()).not.toMatch(/(^|[^:]):[a-zA-Z]/);
  });
});
