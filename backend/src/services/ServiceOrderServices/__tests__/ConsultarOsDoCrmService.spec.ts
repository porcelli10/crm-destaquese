jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

import { Op } from "sequelize";

import ConsultarOsDoCrmService from "../ConsultarOsDoCrmService";
import Contact from "../../../models/Contact";
import ServiceOrder from "../../../models/ServiceOrder";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 29;

const os = (extra: any = {}): any => ({
  id: 100,
  number: 12,
  status: "avaliacao",
  equipmentType: "Notebook",
  brand: "Lenovo",
  model: "IdeaPad",
  reportedIssue: "não liga",
  createdAt: new Date("2026-09-16T12:00:00Z"),
  deliveryForecast: null,
  closedAt: null,
  totalValue: "450.00",
  publicToken: "abc",
  internalNotes: "recado entre técnicos",
  diagnosis: "placa",
  devicePassword: "1234",
  ...extra
});

const consultaSql = (): string => {
  const where = mock(ServiceOrder.findAll).mock.calls[0][0].where;
  const literais = (where[Op.or] || []).filter((c: any) => c && c.val);
  return literais.map((l: any) => l.val).join(" ");
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.FRONTEND_URL = "https://atende.destaqueseagora.com.br";
  mock(Contact.findAll).mockResolvedValue([{ id: 7 }]);
  mock(ServiceOrder.findAll).mockResolvedValue([os()]);
});

describe("a regra de dono", () => {
  it("o telefone é o CRITÉRIO: contatos pelas grafias do 9º dígito, na empresa", async () => {
    await ConsultarOsDoCrmService({ companyId: EMPRESA, telefone: "83 98714-3679" });

    const where = mock(Contact.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(EMPRESA);
    expect(where.number[Op.in]).toEqual(
      expect.arrayContaining(["5583987143679", "558387143679"])
    );

    const whereOs = mock(ServiceOrder.findAll).mock.calls[0][0].where;
    expect(whereOs.companyId).toBe(EMPRESA);
    expect(whereOs[Op.or][0]).toEqual({ contactId: { [Op.in]: [7] } });
  });

  /*
   * 55 das 138 O.S. da base seguem sem contato: é o telefone digitado no
   * balcão que as alcança. Olha a STRING que chega ao driver — a barra do
   * `\D` dentro de template literal já sumiu uma vez neste projeto.
   */
  it("também acha pelo telefone digitado, com o `\\D` de duas barras no SQL", async () => {
    await ConsultarOsDoCrmService({ companyId: EMPRESA, telefone: "5583987143679" });

    const sql = consultaSql();
    expect(sql).toContain(`regexp_replace(COALESCE("customerPhone", ''), '\\D', '', 'g') IN (`);
    expect(sql).toContain("'5583987143679'");
    expect(sql).toContain("'558387143679'");
    expect(sql).not.toContain("'D'");
  });

  it("sem contato cadastrado, a busca continua só pelo telefone digitado", async () => {
    mock(Contact.findAll).mockResolvedValue([]);

    await ConsultarOsDoCrmService({ companyId: EMPRESA, telefone: "5583987143679" });

    const whereOs = mock(ServiceOrder.findAll).mock.calls[0][0].where;
    expect(whereOs[Op.or]).toHaveLength(1);
  });

  it("número de O.S. de OUTRA pessoa é 'nao_encontrada' — a mesma frase da inexistente", async () => {
    // A O.S. 13 não está no conjunto do telefone: para quem pergunta, ela
    // não existe. Distinguir os dois casos viraria um confirmador de números.
    const r = await ConsultarOsDoCrmService({
      companyId: EMPRESA,
      telefone: "5583987143679",
      numero: "13"
    });

    expect(r).toEqual({ ok: false, motivo: "nao_encontrada" });
  });

  it("sem telefone legível não consulta nada", async () => {
    const r = await ConsultarOsDoCrmService({ companyId: EMPRESA, telefone: "abc" });

    expect(r).toEqual({ ok: false, motivo: "sem_os_no_telefone" });
    expect(ServiceOrder.findAll).not.toHaveBeenCalled();
  });
});

describe("a resposta", () => {
  it("por número: a O.S. montada por inclusão, com o link público", async () => {
    const r = await ConsultarOsDoCrmService({
      companyId: EMPRESA,
      telefone: "5583987143679",
      numero: "OS 12"
    });

    expect(r.ok).toBe(true);
    expect(r.os).toEqual({
      numero: 12,
      status: "Em avaliação",
      equipamento: "Notebook · Lenovo · IdeaPad",
      problema: "não liga",
      aberturaEm: "2026-09-16T12:00:00.000Z",
      prazoEm: null,
      conclusaoEm: null,
      valorTotal: 450,
      link: "https://atende.destaqueseagora.com.br/os/abc"
    });
    const chaves = Object.keys(r.os as any);
    expect(chaves).not.toContain("internalNotes");
    expect(chaves).not.toContain("diagnosis");
    expect(chaves).not.toContain("devicePassword");
  });

  it("sem número: as 5 mais recentes e o total", async () => {
    mock(ServiceOrder.findAll).mockResolvedValue(
      [7, 6, 5, 4, 3, 2, 1].map(n => os({ id: n, number: n }))
    );

    const r = await ConsultarOsDoCrmService({ companyId: EMPRESA, telefone: "5583987143679" });

    expect(r.ok).toBe(true);
    expect(r.total).toBe(7);
    expect(r.lista!.map(o => o.numero)).toEqual([7, 6, 5, 4, 3]);
  });

  it("telefone sem nenhuma O.S. diz isso", async () => {
    mock(ServiceOrder.findAll).mockResolvedValue([]);

    const r = await ConsultarOsDoCrmService({ companyId: EMPRESA, telefone: "5583987143679" });

    expect(r).toEqual({ ok: false, motivo: "sem_os_no_telefone" });
  });
});
