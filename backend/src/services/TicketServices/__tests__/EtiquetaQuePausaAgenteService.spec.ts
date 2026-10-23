/*
 * A etiqueta que desliga o agente de IA num contato.
 *
 * Pôr pausa, tirar retoma, e nada aqui pode rejeitar: os chamadores disparam
 * sem `await`. A trava (nenhuma retomada passa enquanto ela estiver lá) é da
 * guarda do DispatchAutomationWebhook e está coberta no spec da coluna.
 */
jest.mock("../ControlarAgenteDeIaService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ despachado: true }))
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import {
  reagirAEtiquetasDoAtendimento,
  garantirEtiquetaDePausa,
  NOME_ETIQUETA_DE_PAUSA
} from "../EtiquetaQuePausaAgenteService";
import ControlarAgenteDeIaService from "../ControlarAgenteDeIaService";
import Tag from "../../../models/Tag";

const controlar = ControlarAgenteDeIaService as unknown as jest.Mock;
const buscarTags = Tag.findAll as unknown as jest.Mock;
const acharTag = Tag.findOne as unknown as jest.Mock;
const criarTag = Tag.create as unknown as jest.Mock;

const EMPRESA = 21;
const PAUSA = { id: 50, name: "IA Desligada" };

beforeEach(() => {
  controlar.mockClear();
  buscarTags.mockReset();
  acharTag.mockReset();
  criarTag.mockReset();
});

describe("reagirAEtiquetasDoAtendimento", () => {
  it("pôr a etiqueta de pausa PAUSA o agente", async () => {
    buscarTags.mockResolvedValue([PAUSA]);
    const r = await reagirAEtiquetasDoAtendimento({
      ticketId: 9,
      companyId: EMPRESA,
      adicionadas: [50]
    });
    expect(r).toBe("pausar");
    expect(controlar).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 9, companyId: EMPRESA, acao: "pausar", etiqueta: PAUSA.name })
    );
  });

  it("tirar a etiqueta de pausa RETOMA o agente", async () => {
    buscarTags.mockResolvedValue([PAUSA]);
    const r = await reagirAEtiquetasDoAtendimento({
      ticketId: 9,
      companyId: EMPRESA,
      removidas: ["50"]
    });
    expect(r).toBe("retomar");
    expect(controlar).toHaveBeenCalledWith(expect.objectContaining({ acao: "retomar" }));
  });

  it("só consulta etiquetas comuns MARCADAS daquela empresa", async () => {
    buscarTags.mockResolvedValue([]);
    await reagirAEtiquetasDoAtendimento({ ticketId: 9, companyId: EMPRESA, adicionadas: [7] });
    const [opcoes] = buscarTags.mock.calls[0];
    expect(opcoes.where).toEqual(
      expect.objectContaining({ companyId: EMPRESA, kanban: 0, manterAgentePausado: true })
    );
  });

  it("etiqueta comum sem a marca não mexe no agente", async () => {
    buscarTags.mockResolvedValue([]);
    const r = await reagirAEtiquetasDoAtendimento({
      ticketId: 9,
      companyId: EMPRESA,
      adicionadas: [7],
      removidas: [8]
    });
    expect(r).toBeNull();
    expect(controlar).not.toHaveBeenCalled();
  });

  it("pôr uma e tirar outra de pausa ao mesmo tempo: pausa vence", async () => {
    buscarTags.mockResolvedValue([PAUSA, { id: 51, name: "Sem robô" }]);
    const r = await reagirAEtiquetasDoAtendimento({
      ticketId: 9,
      companyId: EMPRESA,
      adicionadas: [50],
      removidas: [51]
    });
    expect(r).toBe("pausar");
  });

  it("nada mudou → não vai ao banco", async () => {
    const r = await reagirAEtiquetasDoAtendimento({ ticketId: 9, companyId: EMPRESA });
    expect(r).toBeNull();
    expect(buscarTags).not.toHaveBeenCalled();
  });

  it("NUNCA rejeita — os chamadores disparam sem await", async () => {
    buscarTags.mockRejectedValue(new Error("banco caiu"));
    await expect(
      reagirAEtiquetasDoAtendimento({ ticketId: 9, companyId: EMPRESA, adicionadas: [50] })
    ).resolves.toBeNull();
  });
});

describe("garantirEtiquetaDePausa", () => {
  it("empresa sem nenhuma → cria a etiqueta marcada", async () => {
    acharTag.mockResolvedValue(null);
    await garantirEtiquetaDePausa(EMPRESA);
    expect(criarTag).toHaveBeenCalledWith(
      expect.objectContaining({
        name: NOME_ETIQUETA_DE_PAUSA,
        companyId: EMPRESA,
        kanban: 0,
        manterAgentePausado: true
      })
    );
  });

  it("já tem uma marcada (mesmo renomeada) → não cria outra", async () => {
    acharTag.mockResolvedValueOnce({ id: 3, name: "Robô off" });
    await garantirEtiquetaDePausa(EMPRESA);
    expect(criarTag).not.toHaveBeenCalled();
  });

  it("homônima sem a marca → marca em vez de duplicar", async () => {
    const update = jest.fn();
    acharTag.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 4, update });
    await garantirEtiquetaDePausa(EMPRESA);
    expect(update).toHaveBeenCalledWith({ manterAgentePausado: true });
    expect(criarTag).not.toHaveBeenCalled();
  });

  it("o nome NÃO é 'IA Pausada' — essa é a etiqueta que o agente põe e tira sozinho", () => {
    expect(NOME_ETIQUETA_DE_PAUSA.toLowerCase()).not.toBe("ia pausada");
  });
});
