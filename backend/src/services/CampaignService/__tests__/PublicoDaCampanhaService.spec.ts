/*
 * O público do disparo em massa: contar para a tela, materializar para o motor.
 *
 * O que se protege aqui é o que não tem desfazer. Mandar para o público errado
 * é uma mensagem na conversa de milhares de pessoas — e, no WhatsApp, cliente
 * incomodado bloqueia o número, bloqueio derruba a qualidade na Meta, e a loja
 * perde o número.
 */
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { count: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/ContactList", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/ContactListItem", () => ({
  __esModule: true,
  default: { destroy: jest.fn(), bulkCreate: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import {
  contarPublico,
  materializarPublico,
  lerFiltros,
  lerVariaveis
} from "../PublicoDaCampanhaService";
import Contact from "../../../models/Contact";
import ContactList from "../../../models/ContactList";
import ContactListItem from "../../../models/ContactListItem";

const contar = Contact.count as unknown as jest.Mock;
const buscarContatos = Contact.findAll as unknown as jest.Mock;
const acharLista = ContactList.findOne as unknown as jest.Mock;
const criarLista = ContactList.create as unknown as jest.Mock;
const apagarItens = ContactListItem.destroy as unknown as jest.Mock;
const gravarItens = ContactListItem.bulkCreate as unknown as jest.Mock;

const EMPRESA = 21;

const CAMPANHA = {
  id: 5,
  name: "Promoção de setembro",
  companyId: EMPRESA,
  contactListId: null as number | null,
  audienceFilters: JSON.stringify({ tagIds: [7] })
};

beforeEach(() => {
  jest.clearAllMocks();
  contar.mockResolvedValue(0);
  buscarContatos.mockResolvedValue([]);
  acharLista.mockResolvedValue(null);
  criarLista.mockResolvedValue({ id: 99 });
  apagarItens.mockResolvedValue(1);
  gravarItens.mockResolvedValue([]);
});

describe("contarPublico", () => {
  it("devolve o total e QUANTOS estão salvos só com o número", async () => {
    /*
     * O segundo número é o que muda o que a pessoa escreve no texto de
     * reserva: são 33% da base e 56,6% na maior empresa, e ninguém tem como
     * descobrir isso sozinho antes de disparar.
     */
    contar.mockResolvedValueOnce(3410).mockResolvedValueOnce(1203);

    const resumo = await contarPublico(EMPRESA, { tagIds: [7] });

    expect(resumo.total).toBe(3410);
    expect(resumo.semNome).toBe(1203);
  });

  it("conta os sem nome NO BANCO, sobre o mesmo filtro", async () => {
    // Trazer 22 mil contatos para contar nomes em memória funciona no teste e
    // derruba a produção.
    await contarPublico(EMPRESA, { tagIds: [7] });

    expect(buscarContatos).not.toHaveBeenCalled();
    expect(contar).toHaveBeenCalledTimes(2);

    const [primeira] = contar.mock.calls[0];
    const [segunda] = contar.mock.calls[1];

    expect(primeira.where.companyId).toBe(EMPRESA);
    expect(segunda.where.companyId).toBe(EMPRESA);
    // O mesmo recorte, mais a régua do nome.
    expect(segunda.where.name).toBeDefined();
  });

  it("descreve o filtro em português", async () => {
    const resumo = await contarPublico(EMPRESA, {});
    expect(resumo.descricao).toBe("todos os contatos da empresa");
  });
});

describe("materializarPublico", () => {
  it("apaga o público anterior ANTES de escrever o novo", async () => {
    /*
     * Sem isso, dois disparos da mesma campanha somariam os públicos e o
     * segundo mandaria de novo para quem já tinha recebido — o defeito que o
     * cliente percebe primeiro e do qual não há desfazer.
     */
    const ordem: string[] = [];
    apagarItens.mockImplementation(async () => {
      ordem.push("apagou");
      return 1;
    });
    gravarItens.mockImplementation(async () => {
      ordem.push("gravou");
      return [];
    });
    buscarContatos
      .mockResolvedValueOnce([{ id: 1, name: "Maria", number: "5511999" }])
      .mockResolvedValueOnce([]);

    await materializarPublico(CAMPANHA);

    expect(ordem).toEqual(["apagou", "gravou"]);
  });

  it("REUSA a lista da campanha em vez de criar outra a cada disparo", async () => {
    acharLista.mockResolvedValue({ id: 77 });

    const { contactListId } = await materializarPublico({
      ...CAMPANHA,
      contactListId: 77
    });

    expect(contactListId).toBe(77);
    expect(criarLista).not.toHaveBeenCalled();
  });

  it("cria a lista na primeira vez, com o nome da campanha", async () => {
    const { contactListId } = await materializarPublico(CAMPANHA);

    expect(contactListId).toBe(99);
    expect(criarLista.mock.calls[0][0]).toMatchObject({
      name: "Público · Promoção de setembro",
      companyId: EMPRESA
    });
  });

  it("pagina com ordem ESTÁVEL", async () => {
    /*
     * Sem `ORDER BY`, `limit`+`offset` no Postgres pode repetir e pular linhas
     * entre uma página e outra: o público sairia com gente duplicada e gente
     * faltando, sem erro nenhum.
     */
    buscarContatos
      .mockResolvedValueOnce([{ id: 1, name: "A", number: "1" }])
      .mockResolvedValueOnce([]);

    await materializarPublico(CAMPANHA);

    expect(buscarContatos.mock.calls[0][0].order).toEqual([["id", "ASC"]]);
  });

  it("o contato salvo só com o número entra com o NÚMERO como nome", async () => {
    // A régua é a mesma de `ehNomeDeVerdade`: duas divergiriam, e a tela
    // prometeria um número que o disparo não cumpre.
    buscarContatos
      .mockResolvedValueOnce([
        { id: 1, name: "Maria", number: "5511999" },
        { id: 2, name: "5592933008264", number: "5592933008264" }
      ])
      .mockResolvedValueOnce([]);

    await materializarPublico(CAMPANHA);

    const gravados = gravarItens.mock.calls[0][0];
    expect(gravados[0].name).toBe("Maria");
    expect(gravados[1].name).toBe("5592933008264");
  });

  it("devolve o total escrito", async () => {
    buscarContatos
      .mockResolvedValueOnce([{ id: 1, name: "A", number: "1" }])
      .mockResolvedValueOnce([{ id: 2, name: "B", number: "2" }])
      .mockResolvedValueOnce([]);

    const { total } = await materializarPublico(CAMPANHA);

    expect(total).toBe(2);
  });

  it("público vazio não grava nada e devolve zero", async () => {
    const { total } = await materializarPublico(CAMPANHA);

    expect(total).toBe(0);
    expect(gravarItens).not.toHaveBeenCalled();
  });
});

describe("lerFiltros e lerVariaveis", () => {
  it("leem o JSON gravado", () => {
    expect(lerFiltros('{"tagIds":[7]}')).toEqual({ tagIds: [7] });
    expect(lerVariaveis('{"1":{"origem":"fixo","valor":"x"}}')).toEqual({
      "1": { origem: "fixo", valor: "x" }
    });
  });

  it("JSON quebrado vira vazio, e não derruba o disparo", () => {
    // Um campo corrompido não pode impedir a campanha de rodar nem a tela de
    // corrigi-la. O aviso fica no log.
    expect(lerFiltros("{isso não é json")).toEqual({});
    expect(lerVariaveis("[")).toEqual({});
  });

  it("ausência vira vazio", () => {
    expect(lerFiltros(null)).toEqual({});
    expect(lerFiltros("")).toEqual({});
    expect(lerVariaveis(undefined)).toEqual({});
  });
});

describe("listarContatosDoPublico — a lista em que se marca quem recebe", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const { listarContatosDoPublico } = require("../PublicoDaCampanhaService");
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const Contato = require("../../../models/Contact").default;
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const { Op: Operadores } = require("sequelize");

  beforeEach(() => {
    Contato.count.mockReset().mockResolvedValue(120);
    Contato.findAll
      .mockReset()
      .mockResolvedValue([{ id: 1, name: "Ana", number: "5592991111111" }]);
  });

  it("usa o MESMO where do disparo — a lista revisada é a campanha", async () => {
    await listarContatosDoPublico(9, { somenteEscolhidos: true, contactIds: [4] });

    const where = Contato.findAll.mock.calls[0][0].where;
    const base = where[Operadores.and][0];
    expect(base.companyId).toBe(9);
    expect(base.isGroup).toBe(false);
    expect(base[Operadores.and]).toContainEqual({ id: { [Operadores.in]: [4] } });
  });

  it("devolve o total e as linhas enxutas", async () => {
    const r = await listarContatosDoPublico(9, {});

    expect(r.total).toBe(120);
    expect(r.contatos).toEqual([{ id: 1, name: "Ana", number: "5592991111111" }]);
    expect(r.porPagina).toBe(50);
  });

  it("pagina de 50 em 50, com ordem estável", async () => {
    await listarContatosDoPublico(9, {}, { pagina: 3 });

    const q = Contato.findAll.mock.calls[0][0];
    expect(q.limit).toBe(50);
    expect(q.offset).toBe(100);
    expect(q.order).toEqual([
      ["name", "ASC"],
      ["id", "ASC"]
    ]);
  });

  it("página inválida cai na primeira; página absurda é limitada", async () => {
    await listarContatosDoPublico(9, {}, { pagina: "abc" });
    expect(Contato.findAll.mock.calls[0][0].offset).toBe(0);

    Contato.findAll.mockClear();
    await listarContatosDoPublico(9, {}, { pagina: 999999 });
    expect(Contato.findAll.mock.calls[0][0].offset).toBe(99 * 50);
  });

  it("a busca entra no where: nome sem acento e número com dígitos", async () => {
    await listarContatosDoPublico(9, {}, { busca: "Reunião 5592" });

    const where = Contato.findAll.mock.calls[0][0].where;
    expect(where[Operadores.and]).toHaveLength(2);
    expect(where[Operadores.and][1][Operadores.or]).toHaveLength(2); // nome + número
  });

  it("busca só com letras não consulta o número", async () => {
    await listarContatosDoPublico(9, {}, { busca: "ana" });

    expect(
      Contato.findAll.mock.calls[0][0].where[Operadores.and][1][Operadores.or]
    ).toHaveLength(1);
  });

  it("sem busca, não acrescenta condição", async () => {
    await listarContatosDoPublico(9, {}, { busca: "   " });

    expect(Contato.findAll.mock.calls[0][0].where[Operadores.and]).toHaveLength(1);
  });
});
