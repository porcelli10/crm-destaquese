jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findAll: jest.fn(), destroy: jest.fn() } }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import ManterUmaEtiquetaPorGrupo, {
  grupoDaEtiqueta,
  lerGruposExclusivos,
  lerGruposLista,
  montarResolverDeGrupo,
  etiquetasParaTirar,
  CHAVE_GRUPOS_EXCLUSIVOS,
  CHAVE_GRUPOS_EXCLUSIVOS_LISTA
} from "../ManterUmaEtiquetaPorGrupoService";
import Setting from "../../../models/Setting";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";

const m = (x: unknown) => x as unknown as jest.Mock;

/*
 * Uma etiqueta por GRUPO (RC Tech, 29/10): FLUXO é estado — o passo novo
 * substitui o anterior. Só onde a empresa ligou, só nos grupos que ela listou,
 * só etiqueta comum, e sem nunca lançar. Desde 07/11 (Igor/IBTECH) um grupo
 * também pode ser declarado por LISTA de etiquetas, sem o prefixo "GRUPO | ".
 */
const ETIQUETAS = [
  { id: 1, name: "FLUXO | Ag. Envio" },
  { id: 2, name: "FLUXO | Apare. Enviado" },
  { id: 3, name: "ASSUNTO | Reparo" },
  { id: 4, name: "ASSUNTO | Programa de Troca" },
  { id: 5, name: "RESULTADO | Sem Retorno" },
  { id: 6, name: "IA Pausada" },
  { id: 7, name: "IBTECH Ponta Negra" },
  { id: 8, name: "IBTECH Adrianópolis" }
];

// Resolver só por prefixo (o caso histórico), pra testar etiquetasParaTirar sem lista.
const porPrefixo = (valor: string) => montarResolverDeGrupo(lerGruposExclusivos(valor), []);

describe("regras puras", () => {
  it("grupo é o que vem antes do primeiro ' | ', sem maiúscula nem espaço", () => {
    expect(grupoDaEtiqueta("FLUXO | Ag. Envio")).toBe("fluxo");
    expect(grupoDaEtiqueta("  Fluxo  |x")).toBe("fluxo");
    expect(grupoDaEtiqueta("IA Pausada")).toBeNull();
    expect(grupoDaEtiqueta("| sem grupo")).toBeNull();
    expect(grupoDaEtiqueta("FLUXO |")).toBeNull();
    expect([...lerGruposExclusivos(" FLUXO, resultado ;MODALIDADE ")]).toEqual(["fluxo", "resultado", "modalidade"]);
    expect(lerGruposExclusivos(null).size).toBe(0);
  });

  it("a que entrou substitui a do mesmo grupo; grupo fora da lista acumula", () => {
    const r = porPrefixo("FLUXO,RESULTADO");
    expect(etiquetasParaTirar([ETIQUETAS[1]], ETIQUETAS, r)).toEqual([1]);
    expect(etiquetasParaTirar([ETIQUETAS[3]], ETIQUETAS, r)).toEqual([]);
  });

  it("etiqueta que trava o agente não sai pela troca do grupo (RC Tech 18/11, Diverso)", () => {
    const r = porPrefixo("ASSUNTO");
    const diverso = { id: 9, name: "ASSUNTO | Diverso", fixa: true };
    expect(etiquetasParaTirar([ETIQUETAS[2]], [diverso, ETIQUETAS[2]], r)).toEqual([]);
    expect(etiquetasParaTirar([ETIQUETAS[2]], [{ ...diverso, fixa: false }, ETIQUETAS[2]], r)).toEqual([9]);
  });

  it("duas do mesmo grupo de uma vez: a ÚLTIMA vence", () => {
    const r = porPrefixo("FLUXO");
    expect(etiquetasParaTirar([ETIQUETAS[0], ETIQUETAS[1]], ETIQUETAS, r)).toEqual([1]);
  });

  describe("grupo por LISTA explícita (sem prefixo no nome)", () => {
    it("lê o JSON e descarta lixo", () => {
      expect(lerGruposLista(null)).toEqual([]);
      expect(lerGruposLista("não é json")).toEqual([]);
      expect(lerGruposLista('{"grupo":"x"}')).toEqual([]); // não-array
      expect(lerGruposLista('[{"grupo":"IBTECH","tags":["A","B"]},{"grupo":"","tags":["C"]},{"grupo":"Z","tags":[]}]'))
        .toEqual([{ grupo: "IBTECH", tags: ["A", "B"] }]);
    });

    it("duas etiquetas da lista no mesmo lead: a nova tira a outra, mantendo os nomes", () => {
      const r = montarResolverDeGrupo(
        new Set(),
        [{ grupo: "IBTECH", tags: ["IBTECH Ponta Negra", "IBTECH Adrianópolis"] }]
      );
      // entrou Ponta Negra (id 7) — tira Adrianópolis (id 8)
      expect(etiquetasParaTirar([ETIQUETAS[6]], ETIQUETAS, r)).toEqual([8]);
      // entrou Adrianópolis (id 8) — tira Ponta Negra (id 7)
      expect(etiquetasParaTirar([ETIQUETAS[7]], ETIQUETAS, r)).toEqual([7]);
    });

    it("casa por nome normalizado (caixa/espaço) e não toca em etiqueta fora da lista", () => {
      const r = montarResolverDeGrupo(
        new Set(),
        [{ grupo: "IBTECH", tags: ["ibtech  ponta negra", "IBTECH ADRIANÓPOLIS"] }]
      );
      expect(etiquetasParaTirar([ETIQUETAS[6]], ETIQUETAS, r)).toEqual([8]);
      // ASSUNTO | Reparo (id 3) não está na lista nem em prefixo ligado → nada sai
      expect(etiquetasParaTirar([ETIQUETAS[2]], ETIQUETAS, r)).toEqual([]);
    });

    it("lista e prefixo convivem; a lista vence quando a etiqueta está nas duas", () => {
      const r = montarResolverDeGrupo(
        lerGruposExclusivos("FLUXO"),
        [{ grupo: "IBTECH", tags: ["IBTECH Ponta Negra", "IBTECH Adrianópolis"] }]
      );
      expect(etiquetasParaTirar([ETIQUETAS[1]], ETIQUETAS, r)).toEqual([1]); // prefixo FLUXO segue valendo
      expect(etiquetasParaTirar([ETIQUETAS[6]], ETIQUETAS, r)).toEqual([8]); // lista IBTECH
    });
  });
});

describe("ManterUmaEtiquetaPorGrupo", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(TicketTag.findAll).mockResolvedValue(ETIQUETAS.map(t => ({ tagId: t.id })));
    m(Tag.findAll).mockResolvedValue(ETIQUETAS);
    m(TicketTag.destroy).mockResolvedValue(1);
  });

  // Setting.findOne é consultado 2x (prefixo + lista): responde por `key`.
  const settings = (opts: { prefixo?: string | null; lista?: string | null }) =>
    m(Setting.findOne).mockImplementation(({ where }: { where: { key: string } }) => {
      if (where.key === CHAVE_GRUPOS_EXCLUSIVOS) return Promise.resolve(opts.prefixo != null ? { value: opts.prefixo } : null);
      if (where.key === CHAVE_GRUPOS_EXCLUSIVOS_LISTA) return Promise.resolve(opts.lista != null ? { value: opts.lista } : null);
      return Promise.resolve(null);
    });

  it("empresa sem nenhuma Setting: não toca em nada (nem lê o atendimento)", async () => {
    settings({});
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [2] })).resolves.toEqual([]);
    expect(TicketTag.findAll).not.toHaveBeenCalled();
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("prefixo ligado: tira a anterior do grupo e devolve os ids tirados", async () => {
    settings({ prefixo: "FLUXO,RESULTADO,MODALIDADE" });
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [2] })).resolves.toEqual([1]);
    expect(m(TicketTag.destroy).mock.calls[0][0].where.ticketId).toBe(9);
    expect(m(Tag.findAll).mock.calls[0][0].where).toMatchObject({ companyId: 52, kanban: 0 });
  });

  it("lista explícita ligada (IBTECH): entrou Ponta Negra, sai Adrianópolis", async () => {
    settings({ lista: '[{"grupo":"IBTECH","tags":["IBTECH Ponta Negra","IBTECH Adrianópolis"]}]' });
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [7] })).resolves.toEqual([8]);
    expect(m(TicketTag.destroy).mock.calls[0][0].where.ticketId).toBe(9);
  });

  it("etiqueta sem grupo ou de grupo não exclusivo: nada sai", async () => {
    settings({ prefixo: "FLUXO" });
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [6, 4] })).resolves.toEqual([]);
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("nunca lança, e ignora chamada vazia", async () => {
    m(Setting.findOne).mockRejectedValue(new Error("banco fora"));
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [2] })).resolves.toEqual([]);
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [] })).resolves.toEqual([]);
  });
});
