/*
 * O filtro que escolhe quem recebe o disparo em massa.
 *
 * Tudo aqui vira SQL CRU, então os testes olham a **string que chega ao
 * driver** e não só o formato do objeto: as duas quebras de SQL cru deste
 * projeto não apareceram no `tsc` nem em teste com model mockado, e uma delas
 * não falhava — só passava a casar com a coisa errada, calada.
 */
import { Op } from "sequelize";
import {
  paraIds,
  ehData,
  modoDeEtiqueta,
  montarWhereDoPublico,
  descreverFiltros,
  serializarFiltros
} from "../publicoDaCampanha";

/** O SQL de todas as condições cruas, junto, para inspeção. */
const sqlDoWhere = (where: any): string =>
  ((where[Op.and] as any[]) || []).map(c => String(c.val ?? c)).join("\n");

describe("paraIds", () => {
  it("aceita só inteiro positivo", () => {
    expect(paraIds([1, "2", 3])).toEqual([1, 2, 3]);
    expect(paraIds("7")).toEqual([7]);
  });

  it("descarta o resto — é o que impede injeção no literal", () => {
    expect(paraIds(["1; DROP TABLE", "abc", -1, 0, 1.5, null])).toEqual([]);
    expect(paraIds(undefined)).toEqual([]);
    expect(paraIds("")).toEqual([]);
  });
});

describe("ehData", () => {
  it("aceita só YYYY-MM-DD", () => {
    expect(ehData("2026-09-04")).toBe(true);
    expect(ehData("2026/09/04")).toBe(false);
    expect(ehData("hoje")).toBe(false);
    expect(ehData("2026-09-04'; DROP")).toBe(false);
  });
});

describe("modoDeEtiqueta", () => {
  it("só `all` é `all`; qualquer outra coisa cai em `any`", () => {
    expect(modoDeEtiqueta("all")).toBe("all");
    expect(modoDeEtiqueta("any")).toBe("any");
    expect(modoDeEtiqueta("TODAS")).toBe("any");
    expect(modoDeEtiqueta(undefined)).toBe("any");
  });
});

describe("montarWhereDoPublico", () => {
  it("sempre escopa por empresa e exclui GRUPO", () => {
    // A Cloud API não fala com grupo: um jid de grupo no público viraria falha
    // contato a contato no relatório.
    const where = montarWhereDoPublico(21);

    expect(where.companyId).toBe(21);
    expect(where.isGroup).toBe(false);
  });

  it("sem filtro nenhum não gera condição crua", () => {
    expect(montarWhereDoPublico(21)[Op.and]).toBeUndefined();
  });

  it("etiqueta em modo `any` vira EXISTS sobre os atendimentos", () => {
    // As etiquetas são do TICKET — não existe `ContactTags` neste banco.
    const sql = sqlDoWhere(montarWhereDoPublico(21, { tagIds: [7, 9] }));

    expect(sql).toContain("EXISTS");
    expect(sql).toContain('"TicketTags"');
    expect(sql).toContain('tt."tagId" IN (7,9)');
    expect(sql).toContain('t."companyId" = 21');
  });

  it("modo `all` vira um EXISTS POR etiqueta", () => {
    /*
     * O caminho óbvio — `count(DISTINCT …) = N` correlacionado — custa 1000×:
     * medido na produção, 3.243 ms contra 2,9 ms, porque o Postgres o executa
     * uma vez por contato em vez de virar semi-join.
     */
    const where = montarWhereDoPublico(21, { tagIds: [7, 9], tagMode: "all" });
    const sql = sqlDoWhere(where);

    expect(where[Op.and]).toHaveLength(2);
    expect(sql).toContain('tt."tagId" = 7');
    expect(sql).toContain('tt."tagId" = 9');
    expect(sql).not.toContain("count(");
  });

  it("modo `all` com UMA etiqueta é igual ao modo `any`", () => {
    // Sem isso, "todas" de uma etiqueta só poderia divergir de "qualquer" de
    // uma etiqueta só — duas respostas para a mesma pergunta.
    const todas = montarWhereDoPublico(21, { tagIds: [7], tagMode: "all" });
    const qualquer = montarWhereDoPublico(21, { tagIds: [7] });

    expect((todas[Op.and] as any[]).length).toBe(
      (qualquer[Op.and] as any[]).length
    );
  });

  it("a exclusão por etiqueta vira NOT EXISTS", () => {
    // É o único freio de "não perturbe" que existe hoje: não há descadastro
    // de WhatsApp neste CRM.
    const sql = sqlDoWhere(
      montarWhereDoPublico(21, { tagIdsExcluidos: [42] })
    );

    expect(sql).toContain("NOT EXISTS");
    expect(sql).toContain("tt.\"tagId\" IN (42)");
  });

  it("inclusão e exclusão convivem", () => {
    const sql = sqlDoWhere(
      montarWhereDoPublico(21, { tagIds: [7], tagIdsExcluidos: [42] })
    );

    expect(sql).toContain("tt.\"tagId\" IN (7)");
    expect(sql).toContain("NOT EXISTS");
  });

  it("conexão entra no where do Sequelize, não em SQL cru", () => {
    const where = montarWhereDoPublico(21, { whatsappIds: [33, 34] });

    expect(where.whatsappId).toEqual({ [Op.in]: [33, 34] });
    expect(where[Op.and]).toBeUndefined();
  });

  it("as datas de cadastro cravam o fuso do Brasil", () => {
    /*
     * O container roda em UTC. Sem o `-03:00`, "criado até hoje" descartaria o
     * dia inteiro para quem está no Brasil — o defeito mais fácil de não
     * notar, porque a tela fica só um pouco mais vazia.
     */
    const where = montarWhereDoPublico(21, {
      criadoDe: "2026-08-01",
      criadoAte: "2026-08-31"
    });

    expect(String(where.createdAt[Op.gte].val)).toBe(
      "'2026-08-01 00:00:00-03:00'"
    );
    expect(String(where.createdAt[Op.lte].val)).toBe(
      "'2026-08-31 23:59:59-03:00'"
    );
  });

  it("data inválida é IGNORADA, nunca interpolada", () => {
    const where = montarWhereDoPublico(21, {
      criadoDe: "2026-08-01'; DROP TABLE \"Contacts\"; --"
    });

    expect(where.createdAt).toBeUndefined();
  });

  it("a interação descarta o histórico IMPORTADO", () => {
    /*
     * Mensagem importada é gravada com a data ORIGINAL: uma conversa de
     * fevereiro trazida em agosto contaria como interação de fevereiro, e o
     * filtro "quem falou nos últimos 90 dias" deixaria de significar isso.
     */
    const sql = sqlDoWhere(
      montarWhereDoPublico(21, { interagiuDe: "2026-06-01" })
    );

    expect(sql).toContain('"Messages"');
    expect(sql).toContain('m."importedHistory" = false');
    expect(sql).toContain("'2026-06-01 00:00:00-03:00'");
  });

  it("a interação é mensagem DO CONTATO, e passa pelo ticket", () => {
    /*
     * `fromMe = false` porque a pergunta é "esta pessoa falou comigo": sem
     * isso, quem só RECEBEU a campanha do mês passado contaria como quem
     * interagiu — e é justamente essa gente que o filtro existe para separar.
     *
     * E o caminho é pelo `Tickets`, não por `Messages."contactId"`: aquela
     * coluna não tem índice, e medindo na produção o filtro combinado levava
     * 969 ms descartando 2,2 milhões de linhas.
     */
    const sql = sqlDoWhere(
      montarWhereDoPublico(21, { interagiuDe: "2026-06-01" })
    );

    expect(sql).toContain('m."fromMe" = false');
    expect(sql).toContain('m."ticketId" = t.id');
    expect(sql).toContain('t."contactId" = "Contact".id');
    expect(sql).not.toContain('m."contactId"');
  });

  it("id não numérico não chega ao SQL", () => {
    const where = montarWhereDoPublico(21, {
      tagIds: ["1); DROP TABLE \"Tags\"; --"]
    });

    expect(where[Op.and]).toBeUndefined();
  });

  it("NENHUM literal fica com `:nome` pendurado", () => {
    /*
     * `[[:space:]]` e qualquer `:palavra` fazem o Sequelize procurar um
     * replacement que não existe e a chamada morre com "Named parameter has no
     * value". Não aparece no `tsc`, não aparece em teste com model mockado, e
     * não aparece rodando a consulta no psql.
     */
    const sql = sqlDoWhere(
      montarWhereDoPublico(21, {
        tagIds: [7],
        tagIdsExcluidos: [8],
        interagiuDe: "2026-06-01",
        interagiuAte: "2026-09-01"
      })
    );

    expect(sql).not.toMatch(/(^|[^:]):[a-zA-Z]/);
  });

  it("não sobra barra de escape comida pelo template literal", () => {
    // `'\s+'` com uma barra só vira `'s+'` no JavaScript, e passa a casar com
    // a LETRA s — sem erro nenhum.
    const sql = sqlDoWhere(
      montarWhereDoPublico(21, { tagIds: [7], interagiuDe: "2026-06-01" })
    );

    expect(sql).not.toContain("\\");
  });
});

describe("descreverFiltros", () => {
  it("diz em português o que o filtro faz", () => {
    expect(
      descreverFiltros({ tagIds: [7], tagIdsExcluidos: [42] })
    ).toContain("etiquetas qualquer [7]");
    expect(descreverFiltros({ tagIds: [7], tagMode: "all" })).toContain(
      "TODAS"
    );
  });

  it("sem filtro, diz que é a base inteira", () => {
    // Um resumo vazio deixaria o log e o histórico da campanha sem dizer que
    // aquele disparo foi para TODO mundo, que é o caso mais caro de todos.
    expect(descreverFiltros({})).toBe("todos os contatos da empresa");
  });
});

describe("contatos escolhidos à mão", () => {
  const condicoes = (where: any) => (where[Op.and] as any[]) || [];

  it("somenteEscolhidos restringe o público a esses ids", () => {
    const where = montarWhereDoPublico(9, {
      somenteEscolhidos: true,
      contactIds: [4, 5, 6]
    });

    expect(condicoes(where)).toContainEqual({ id: { [Op.in]: [4, 5, 6] } });
  });

  it("modo escolher SEM ninguém marcado dá público VAZIO, nunca a base inteira", () => {
    const where = montarWhereDoPublico(9, {
      somenteEscolhidos: true,
      contactIds: []
    });

    // Um formulário pela metade não pode virar disparo para todo mundo.
    expect(sqlDoWhere(where)).toContain("1 = 0");
  });

  it("sem somenteEscolhidos, contactIds é ignorado", () => {
    const where = montarWhereDoPublico(9, { contactIds: [4, 5] });
    expect(where[Op.and]).toBeUndefined();
  });

  it("os tirados da lista ficam FORA mesmo que o filtro os inclua", () => {
    const where = montarWhereDoPublico(9, { contactIdsExcluidos: [7, "8"] });
    expect(condicoes(where)).toContainEqual({ id: { [Op.notIn]: [7, 8] } });
  });

  it("id que não é inteiro positivo é descartado (nada entra cru no SQL)", () => {
    const where = montarWhereDoPublico(9, {
      somenteEscolhidos: true,
      contactIds: ["1; DROP TABLE", 3, -1]
    });
    expect(condicoes(where)).toContainEqual({ id: { [Op.in]: [3] } });
  });

  it("cruza com os outros filtros: escolhidos E etiqueta", () => {
    const where = montarWhereDoPublico(9, {
      somenteEscolhidos: true,
      contactIds: [1],
      tagIds: [2]
    });
    expect(condicoes(where).length).toBe(2);
  });

  describe("serializarFiltros", () => {
    it("grava o modo escolher MESMO sem ninguém — para a prévia dizer zero", () => {
      const lido = JSON.parse(
        serializarFiltros({ somenteEscolhidos: true, contactIds: [] }) as string
      );
      expect(lido).toEqual({ somenteEscolhidos: true, contactIds: [] });
    });

    it("não corta a lista em silêncio", () => {
      const ids = Array.from({ length: 6000 }, (_, i) => i + 1);
      const lido = JSON.parse(
        serializarFiltros({ somenteEscolhidos: true, contactIds: ids }) as string
      );
      expect(lido.contactIds).toHaveLength(6000);
    });

    it("somenteEscolhidos tem de ser true dito com todas as letras", () => {
      expect(serializarFiltros({ somenteEscolhidos: "true", contactIds: [1] })).toBeNull();
      expect(serializarFiltros({ somenteEscolhidos: 1, contactIds: [1] })).toBeNull();
    });

    it("sem o modo, a lista de escolhidos não é gravada", () => {
      expect(serializarFiltros({ contactIds: [1, 2] })).toBeNull();
    });

    it("guarda os tirados da lista", () => {
      const lido = JSON.parse(
        serializarFiltros({ tagIds: [1], contactIdsExcluidos: [9, "x", 10] }) as string
      );
      expect(lido.contactIdsExcluidos).toEqual([9, 10]);
    });
  });

  it("descreve em português", () => {
    expect(
      descreverFiltros({ somenteEscolhidos: true, contactIds: [1, 2, 3] })
    ).toContain("3 contato(s) escolhido(s)");
    expect(descreverFiltros({ contactIdsExcluidos: [1, 2] })).toContain(
      "sem 2 tirado(s) da lista"
    );
  });
});
