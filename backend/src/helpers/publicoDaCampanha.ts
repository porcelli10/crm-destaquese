import { Op, literal } from "sequelize";

/**
 * Quem recebe um disparo em massa.
 *
 * ## Por que a lista de campanha não servia
 *
 * O módulo de campanhas só sabia falar com `ContactList` — um cadastro
 * separado, alimentado por importação de CSV. Medido em 2026-09-04, na
 * produção: **1 contato** em todas as listas da base ("teste"), contra
 * **139.643 contatos reais** em `Contacts` (22.665 só na Ritech). Ninguém
 * mantém a lista paralela, e por isso não havia uma única campanha na base.
 *
 * Aqui o público sai da base de verdade, por filtro. O filtro é resolvido no
 * INÍCIO do disparo e não na hora de salvar a campanha — uma lista tirada na
 * criação é uma fotografia que envelhece: quem virou cliente depois não
 * entraria, e quem pediu para não ser incomodado continuaria dentro.
 *
 * ## As etiquetas são do TICKET, não do contato
 *
 * Não existe `ContactTags` neste banco; quem carrega etiqueta é o atendimento
 * (`TicketTags`), e é assim que o Kanban e o agente de IA marcam as coisas —
 * "Orgânico", "Meta", "Suporte", as colunas do funil. Então "contatos com a
 * etiqueta X" é, necessariamente, "contatos que TÊM um atendimento com a
 * etiqueta X". Um filtro que procurasse etiqueta no contato não acharia nada.
 *
 * ## A exclusão por etiqueta é o freio que existe hoje
 *
 * **Não há descadastro de WhatsApp neste CRM** (há de SMS e de e-mail). Num
 * disparo de marketing isso importa mais do que parece: cliente incomodado
 * bloqueia o número, bloqueio derruba a qualidade na Meta, e a loja perde o
 * número — não a campanha. `tagIdsExcluidos` é o que permite montar isso com
 * o vocabulário que já existe: a loja cria uma etiqueta "Não perturbe" e a põe
 * na exclusão. É pouco, e é o que dá para ter sem uma tabela nova.
 *
 * ## Tudo aqui vira SQL cru
 *
 * Os `EXISTS` entram por `literal`, então **nenhum valor passa sem checagem**:
 * ids por `paraIds` (inteiro positivo ou fora) e datas por `ehData`. É a mesma
 * régua do `TicketsReportService`, e as duas quebras de SQL cru que este
 * projeto já levou não apareceram no `tsc` nem em teste com model mockado.
 */

export interface FiltrosDoPublico {
  /** Contatos que têm atendimento com estas etiquetas. */
  tagIds?: any;
  /** `any` = qualquer uma (padrão); `all` = todas. */
  tagMode?: string;
  /** Contatos que têm atendimento com alguma destas etiquetas ficam FORA. */
  tagIdsExcluidos?: any;
  /** A conexão pela qual o contato entrou. */
  whatsappIds?: any;
  /** Cadastro do contato, `YYYY-MM-DD`. */
  criadoDe?: any;
  criadoAte?: any;
  /** Última mensagem do contato, `YYYY-MM-DD`. */
  interagiuDe?: any;
  interagiuAte?: any;
  /**
   * Contatos ESCOLHIDOS um a um. Com `somenteEscolhidos` ligado o público é
   * exatamente estes (cruzado com os outros filtros, se houver); desligado, o
   * campo é ignorado.
   */
  contactIds?: any;
  /**
   * O modo "escolher contatos" é explícito, e não deduzido de a lista ter
   * gente. Deduzido, escolher o modo e ainda não marcar ninguém gravaria um
   * filtro vazio — que numa campanha quer dizer "todos os contatos da
   * empresa", o disparo mais caro que existe aqui.
   */
  somenteEscolhidos?: boolean;
  /**
   * Contatos que o filtro alcançaria e a pessoa TIROU da lista ("revisar o
   * resultado"). Ficam fora mesmo que o filtro volte a incluí-los amanhã.
   */
  contactIdsExcluidos?: any;
}

/**
 * Ids chegam do corpo da requisição (string, array, lixo). Vira inteiro
 * positivo ou não entra.
 */
export const paraIds = (valor: any): number[] => {
  if (valor === undefined || valor === null || valor === "") return [];
  const lista = Array.isArray(valor) ? valor : [valor];
  return lista
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0);
};

export const ehData = (valor: any): boolean =>
  typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);

/** Os dois modos de cruzar etiquetas. Valor de fora cai em `any`. */
export const modoDeEtiqueta = (valor: any): "any" | "all" =>
  valor === "all" ? "all" : "any";

/**
 * O `where` do `Contacts.findAll` para aquele filtro.
 *
 * Uma implementação só, usada pela prévia (que conta) e pelo disparo (que
 * materializa). Duas divergiriam, e a divergência apareceria do pior jeito:
 * a tela prometendo 3.410 contatos e a campanha saindo para outro número.
 * É a mesma razão do `buildWhere` dos Relatórios.
 */
export const montarWhereDoPublico = (
  companyId: number,
  filtros: FiltrosDoPublico = {}
): any => {
  const condicoes: any[] = [];

  /*
   * Grupo nunca entra. A Cloud API não fala com grupo, e um número de grupo no
   * público viraria falha contato a contato no relatório.
   */
  const where: any = { companyId, isGroup: false };

  const tagIds = paraIds(filtros.tagIds);
  if (tagIds.length) {

    if (modoDeEtiqueta(filtros.tagMode) === "all") {
      /*
       * TODAS as etiquetas: um `EXISTS` POR ETIQUETA, e não um
       * `count(DISTINCT …) = N` correlacionado.
       *
       * O caminho do `count` é o que se escreve primeiro e custa **1000×**:
       * medido na produção em 2026-09-04, na Ritech (22.665 contatos), ele
       * levou **3.243 ms** contra **2,9 ms** do modo "qualquer uma". O
       * Postgres não consegue transformar o `count` correlacionado em
       * semi-join e o executa uma vez POR CONTATO — a mesma armadilha que o
       * relatório de atendimentos já documenta.
       *
       * "Tem A e tem B" é exatamente `EXISTS(A) AND EXISTS(B)`: idêntico no
       * resultado, e cada um vira um semi-join que o banco resolve com índice.
       * De quebra some a necessidade do `DISTINCT` — que existia só porque
       * dois atendimentos com a MESMA etiqueta inflariam a contagem.
       */
      for (const tagId of tagIds) {
        condicoes.push(
          literal(`EXISTS (
            SELECT 1 FROM "Tickets" t
            JOIN "TicketTags" tt ON tt."ticketId" = t.id
            WHERE t."contactId" = "Contact".id
              AND t."companyId" = ${Number(companyId)}
              AND tt."tagId" = ${Number(tagId)}
          )`)
        );
      }
    } else {
      condicoes.push(
        literal(`EXISTS (
          SELECT 1 FROM "Tickets" t
          JOIN "TicketTags" tt ON tt."ticketId" = t.id
          WHERE t."contactId" = "Contact".id
            AND t."companyId" = ${Number(companyId)}
            AND tt."tagId" IN (${tagIds.join(",")})
        )`)
      );
    }
  }

  const excluidas = paraIds(filtros.tagIdsExcluidos);
  if (excluidas.length) {
    condicoes.push(
      literal(`NOT EXISTS (
        SELECT 1 FROM "Tickets" t
        JOIN "TicketTags" tt ON tt."ticketId" = t.id
        WHERE t."contactId" = "Contact".id
          AND t."companyId" = ${Number(companyId)}
          AND tt."tagId" IN (${excluidas.join(",")})
      )`)
    );
  }

  const whatsappIds = paraIds(filtros.whatsappIds);
  if (whatsappIds.length) {
    where.whatsappId = { [Op.in]: whatsappIds };
  }

  if (ehData(filtros.criadoDe) || ehData(filtros.criadoAte)) {
    const faixa: any = {};
    // O fuso é o do Brasil, cravado, como em todo corte de data deste projeto:
    // o container roda em UTC e "criado até hoje" descartaria o dia inteiro.
    if (ehData(filtros.criadoDe)) {
      faixa[Op.gte] = literal(`'${filtros.criadoDe} 00:00:00-03:00'`);
    }
    if (ehData(filtros.criadoAte)) {
      faixa[Op.lte] = literal(`'${filtros.criadoAte} 23:59:59-03:00'`);
    }
    where.createdAt = faixa;
  }

  if (ehData(filtros.interagiuDe) || ehData(filtros.interagiuAte)) {
    const partes: string[] = [];
    if (ehData(filtros.interagiuDe)) {
      partes.push(`m."createdAt" >= '${filtros.interagiuDe} 00:00:00-03:00'`);
    }
    if (ehData(filtros.interagiuAte)) {
      partes.push(`m."createdAt" <= '${filtros.interagiuAte} 23:59:59-03:00'`);
    }

    /*
     * Passa pelo TICKET, e não por `Messages."contactId"`.
     *
     * Não existe índice em `Messages.contactId` — a tabela tem só a chave
     * primária e `(companyId, ticketId)`. Filtrando por contato, o Postgres
     * varria as mensagens do PERÍODO e descartava por contato: medido na
     * produção, **2.253.384 linhas descartadas** e 969 ms num filtro
     * combinado. Pelo ticket, ele usa `contactid_companyid_unique` em
     * `Tickets` e depois `idx_ms_company_id_ticket_id`.
     *
     * `fromMe = false` porque a pergunta é "esta pessoa FALOU comigo", e não
     * "eu falei com ela". Sem isso, quem só recebeu a campanha do mês passado
     * contaria como quem interagiu — e o filtro serviria justamente para
     * escolher quem cutucar de novo.
     *
     * `importedHistory` fica de fora: aquela mensagem é gravada com a data
     * ORIGINAL dela, e uma conversa importada de fevereiro contaria como
     * interação de fevereiro numa base que só a recebeu em agosto. É a mesma
     * guarda que o relatório de tempo de resposta documenta.
     */
    condicoes.push(
      literal(`EXISTS (
        SELECT 1 FROM "Tickets" t
        JOIN "Messages" m
          ON m."ticketId" = t.id AND m."companyId" = ${Number(companyId)}
        WHERE t."contactId" = "Contact".id
          AND t."companyId" = ${Number(companyId)}
          AND m."fromMe" = false
          AND m."importedHistory" = false
          AND ${partes.join(" AND ")}
      )`)
    );
  }

  /*
   * Contatos escolhidos à mão. `somenteEscolhidos` sem ninguém marcado dá
   * público VAZIO (`1 = 0`), nunca "todos": é a trava que impede um
   * formulário pela metade de virar disparo para a base inteira.
   */
  if (filtros.somenteEscolhidos === true) {
    const escolhidos = paraIds(filtros.contactIds);
    condicoes.push(
      escolhidos.length
        ? { id: { [Op.in]: escolhidos } }
        : literal("1 = 0")
    );
  }

  const tirados = paraIds(filtros.contactIdsExcluidos);
  if (tirados.length) {
    condicoes.push({ id: { [Op.notIn]: tirados } });
  }

  if (condicoes.length) {
    where[Op.and] = condicoes;
  }

  return where;
};

/**
 * As duas grafias do público, normalizadas.
 *
 * Só `contacts` é `contacts`; qualquer outra coisa cai em `list`, que é o
 * comportamento de antes. Um valor de fora não pode virar 'a base inteira'
 * por acidente — é o disparo mais caro que existe aqui.
 */
export const origemDoPublico = (valor: any): "list" | "contacts" =>
  valor === "contacts" ? "contacts" : "list";

/**
 * Guarda sempre TEXTO.
 *
 * A tela manda objeto e a API pode mandar a string pronta; sem normalizar,
 * o mesmo campo chegaria ao motor nos dois formatos e ele só sabe ler um.
 * Filtro vazio vira `null` — um `"{}"` no banco pareceria configuração e
 * não é.
 */
export const serializarFiltros = (bruto: any): string | null => {
  if (!bruto) return null;

  let objeto: any = bruto;
  if (typeof bruto === "string") {
    try {
      objeto = JSON.parse(bruto);
    } catch {
      return null;
    }
  }

  if (!objeto || typeof objeto !== "object") return null;

  /*
   * Só os campos CONHECIDOS entram, já limpos.
   *
   * O corpo da requisição é de quem chama: sem esta peneira, um campo
   * inventado ficaria gravado e passaria a ser lido pelo `montarWhere` do
   * dia em que alguém acrescentasse um filtro com aquele nome — com um
   * valor que ninguém escolheu.
   */
  const limpo: FiltrosDoPublico = {};
  const tags = paraIds(objeto.tagIds);
  if (tags.length) {
    limpo.tagIds = tags;
    limpo.tagMode = modoDeEtiqueta(objeto.tagMode);
  }

  const fora = paraIds(objeto.tagIdsExcluidos);
  if (fora.length) limpo.tagIdsExcluidos = fora;

  const conexoes = paraIds(objeto.whatsappIds);
  if (conexoes.length) limpo.whatsappIds = conexoes;

  if (objeto.somenteEscolhidos === true) {
    limpo.somenteEscolhidos = true;
    // Sem teto: cortar a lista em silêncio mandaria a campanha para MENOS
    // gente do que a pessoa escolheu, sem nada dizendo. A tela limita o que
    // aceita; aqui o que chega é o que se grava.
    limpo.contactIds = paraIds(objeto.contactIds);
  }

  const tirados = paraIds(objeto.contactIdsExcluidos);
  if (tirados.length) limpo.contactIdsExcluidos = tirados;

  for (const campo of ["criadoDe", "criadoAte", "interagiuDe", "interagiuAte"]) {
    if (ehData(objeto[campo])) (limpo as any)[campo] = objeto[campo];
  }

  return Object.keys(limpo).length ? JSON.stringify(limpo) : null;
};

/** Um resumo legível do filtro, para o log e para o histórico da campanha. */
export const descreverFiltros = (filtros: FiltrosDoPublico = {}): string => {
  const partes: string[] = [];

  const tags = paraIds(filtros.tagIds);
  if (tags.length) {
    partes.push(
      `etiquetas ${modoDeEtiqueta(filtros.tagMode) === "all" ? "TODAS" : "qualquer"} [${tags.join(",")}]`
    );
  }

  const fora = paraIds(filtros.tagIdsExcluidos);
  if (fora.length) partes.push(`excluindo [${fora.join(",")}]`);

  const conexoes = paraIds(filtros.whatsappIds);
  if (conexoes.length) partes.push(`conexões [${conexoes.join(",")}]`);

  if (ehData(filtros.criadoDe) || ehData(filtros.criadoAte)) {
    partes.push(
      `cadastrado ${filtros.criadoDe || "…"} a ${filtros.criadoAte || "…"}`
    );
  }

  if (ehData(filtros.interagiuDe) || ehData(filtros.interagiuAte)) {
    partes.push(
      `interagiu ${filtros.interagiuDe || "…"} a ${filtros.interagiuAte || "…"}`
    );
  }

  if (filtros.somenteEscolhidos === true) {
    partes.unshift(`${paraIds(filtros.contactIds).length} contato(s) escolhido(s)`);
  }

  const tirados = paraIds(filtros.contactIdsExcluidos);
  if (tirados.length) partes.push(`sem ${tirados.length} tirado(s) da lista`);

  return partes.length ? partes.join(" · ") : "todos os contatos da empresa";
};
