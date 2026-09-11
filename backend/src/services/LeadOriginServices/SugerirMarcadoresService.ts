import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import LeadOriginRule from "../../models/LeadOriginRule";
import {
  MINIMO_DE_CARACTERES,
  MINIMO_DE_CONTATOS,
  expressaoDoMarcador
} from "../../helpers/marcadorDeOrigem";

/**
 * As frases que PARECEM marcador de origem e ainda não foram decididas.
 *
 * ## Por que derivar, em vez de pedir a lista ao cliente
 *
 * Medido em 2026-08-19, agrupando a 1ª mensagem recebida de cada atendimento:
 * 7 empresas têm frase de marcação chegando ao vivo, e as maiores não contêm
 * "vim do" nem "anúncio" — "Preciso de reparos no meu aparelho!" (129 contatos
 * em 30 dias, empresa 13) é uma delas. Uma lista escrita à mão nasceria
 * incompleta, e ninguém descobriria o que ficou de fora.
 *
 * ## Nada aqui vira linha no banco
 *
 * A sugestão é calculada na hora. Só a DECISÃO de uma pessoa cria linha
 * (`LeadOriginRules`), e é por isso que a frase ignorada não volta: ela passa
 * a ter regra com status "ignorada" e sai desta lista.
 *
 * ## Só mensagem AO VIVO
 *
 * `importedHistory` fica de fora. O histórico importado do CRM antigo traz o
 * referral da Meta escrito dentro do corpo (`Url: https://fb.me/... | title:
 * ...`), um texto diferente por anúncio — dezenas de grupos que já têm caminho
 * próprio e vivo (`TicketReferrals`). Eles afogariam a lista com o que não
 * precisa de decisão nenhuma.
 */

interface Request {
  companyId: number;
  dias?: number;
  limite?: number;
}

export interface MarcadorSugerido {
  marcador: string;
  exemplo: string;
  contatos: number;
  atendimentos: number;
  primeiraEm: Date;
  ultimaEm: Date;
}

const DIAS_PADRAO = 180;
const LIMITE_PADRAO = 50;

const SugerirMarcadoresService = async ({
  companyId,
  dias = DIAS_PADRAO,
  limite = LIMITE_PADRAO
}: Request): Promise<MarcadorSugerido[]> => {
  const desde = new Date();
  desde.setDate(desde.getDate() - Math.max(1, Number(dias) || DIAS_PADRAO));

  // A normalização é a MESMA do backfill e a MESMA do JavaScript, e quem é
  // dono dela é `helpers/marcadorDeOrigem`. Escrevê-la aqui de novo faria as
  // duas divergirem em algum caractere, e uma frase confirmada na tela
  // deixaria de encontrar os atendimentos que a originaram — sem erro nenhum.
  const marcadorSql = expressaoDoMarcador("p.body");

  /*
   * A chave do GROUP BY é ordenada em `COLLATE "C"` (bytes), e não na collation
   * do banco (`en_US.utf8`).
   *
   * Medido na CB CONECT (empresa 25) em 2026-09-11: 641 mensagens cheias de
   * caracteres de largura zero levavam **104 s** só para ordenar — o `strcoll`
   * do glibc degenera com strings de caracteres que ele considera ignoráveis —
   * e a consulta estourava o timeout de 30 s. Em "C" as mesmas 26 mil linhas
   * ordenam em 0,24 s.
   *
   * A normalização já TIRA esses caracteres (`removerInvisiveis`), então o
   * caso medido não volta por aqui. O `COLLATE` é a rede para o próximo
   * caractere que a lista não conhece: ele muda só a ORDEM interna do
   * agrupamento, nunca quem cai no mesmo grupo (a collation do banco é
   * determinística, e igualdade ali já é byte a byte), e o resultado é
   * ordenado por `contatos`, não pelo marcador.
   */
  const chaveDoGrupo = `(${marcadorSql}) COLLATE "C"`;

  const linhas = await sequelize.query<{
    marcador: string;
    exemplo: string;
    contatos: string;
    atendimentos: string;
    primeiraem: Date;
    ultimaem: Date;
  }>(
    `
    WITH primeira AS (
      -- A 1ª mensagem RECEBIDA de cada atendimento. Medido na empresa 9: em
      -- 1.572 dos 1.604 atendimentos com marcador (98%) ela é essa. Os outros
      -- 32 são o mesmo cliente clicando no link de novo dentro de uma conversa
      -- já aberta — caso que o caminho ao vivo cobre, e que aqui só
      -- adicionaria ruído.
      SELECT DISTINCT ON (m."ticketId")
             m."ticketId", m."contactId", m.body, m."createdAt"
        FROM "Messages" m
       WHERE m."companyId" = :companyId
         AND m."fromMe" = false
         AND m."importedHistory" = false
         AND m.body IS NOT NULL
         AND m."createdAt" >= :desde
       ORDER BY m."ticketId", m."createdAt"
    ),
    normalizada AS (
      -- O marcador é calculado UMA vez por linha, aqui. Com a expressão
      -- repetida no SELECT e no HAVING, o COLLATE da chave fazia o Postgres
      -- não reconhecer o length(...) como a mesma expressão do GROUP BY
      -- ("must appear in the GROUP BY clause") — pego no ensaio contra a
      -- produção, não em teste.
      SELECT p."ticketId", p."contactId", p.body, p."createdAt",
             ${chaveDoGrupo} AS marcador
        FROM primeira p
    )
    SELECT n.marcador,
           -- O texto CRU de um dos casos, para a tela mostrar algo legível: a
           -- forma normalizada perde acento e maiúscula, e ninguém reconhece a
           -- própria campanha nela.
           (array_agg(btrim(n.body) ORDER BY n."createdAt" DESC))[1] AS exemplo,
           count(DISTINCT n."contactId") AS contatos,
           count(*) AS atendimentos,
           min(n."createdAt") AS primeiraEm,
           max(n."createdAt") AS ultimaEm
      FROM normalizada n
     WHERE length(n.marcador) >= :minCaracteres
     GROUP BY n.marcador
    HAVING count(DISTINCT n."contactId") >= :minContatos
     ORDER BY contatos DESC, ultimaEm DESC
     LIMIT :limite
    `,
    {
      type: QueryTypes.SELECT,
      replacements: {
        companyId,
        desde,
        minContatos: MINIMO_DE_CONTATOS,
        minCaracteres: MINIMO_DE_CARACTERES,
        limite: Math.max(1, Math.min(200, Number(limite) || LIMITE_PADRAO))
      }
    }
  );

  // Frase já decidida some da lista — inclusive a ignorada, que é justamente o
  // que impede a lista de mostrar sempre as mesmas recusas.
  const decididas = await LeadOriginRule.findAll({
    where: { companyId },
    attributes: ["marcador"]
  });
  const jaDecidida = new Set(decididas.map(r => r.marcador));

  return linhas
    .filter(l => !jaDecidida.has(l.marcador))
    .map(l => ({
      marcador: l.marcador,
      exemplo: l.exemplo,
      contatos: Number(l.contatos),
      atendimentos: Number(l.atendimentos),
      primeiraEm: l.primeiraem,
      ultimaEm: l.ultimaem
    }));
};

export default SugerirMarcadoresService;
