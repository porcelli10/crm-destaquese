import { Op, Sequelize } from "sequelize";
import Contact from "../../models/Contact";
import ContactList from "../../models/ContactList";
import ContactListItem from "../../models/ContactListItem";
import {
  FiltrosDoPublico,
  montarWhereDoPublico,
  descreverFiltros
} from "../../helpers/publicoDaCampanha";
import {
  MapaDeVariaveis,
  ehNomeDeVerdade,
  quantosCaemNoPadrao
} from "../../helpers/variaveisDaCampanha";
import { logger } from "../../utils/logger";
import { colunaSemAcento, semAcento } from "../../helpers/buscaSemAcento";
import { escaparLike } from "../../helpers/buscaNaConversa";

/**
 * Quem recebe o disparo em massa — a contagem para a tela e a materialização
 * para o motor.
 *
 * ## Por que MATERIALIZAR numa lista em vez de mudar o pipeline
 *
 * O motor de campanha inteiro fala com `ContactListItem`: é para lá que
 * `CampaignShipping.contactId` aponta, e é dele que saem os lotes, o
 * `PrepareContact` e o relatório de entregas. Trocar isso por `Contacts`
 * significaria mexer na chave estrangeira de uma tabela de histórico e em
 * quatro etapas da fila — para chegar ao mesmo lugar.
 *
 * Aqui o filtro é resolvido e ESCRITO na lista da campanha, no início do
 * disparo. O pipeline segue intacto, e de quebra fica registrado quem
 * exatamente recebeu aquele disparo — que é a pergunta que aparece depois
 * ("por que fulano recebeu isso?").
 *
 * ## Resolvido no DISPARO, nunca ao salvar
 *
 * É a diferença entre um público e uma fotografia. Salvando na criação, quem
 * virou cliente no intervalo não entraria, e quem foi marcado como "não
 * perturbe" continuaria dentro — justamente o caso em que o erro custa caro.
 *
 * ## A lista gerada é VISÍVEL, e isso é escolha
 *
 * Ela aparece na tela de Listas de contato com o nome `Público · <campanha>`.
 * Escondê-la exigiria uma coluna nova, e visível ela responde sozinha "quem
 * recebeu a campanha do dia 12?". O preço é uma linha a mais naquela tela por
 * campanha, e a lista é REUSADA a cada disparo em vez de criar outra.
 */

/** Quantos contatos aquele filtro alcança hoje, e quantos não têm nome. */
export interface ResumoDoPublico {
  total: number;
  /**
   * Contatos cujo nome não serve para tratar alguém (é o próprio número).
   *
   * Vai para a tela porque muda o que a pessoa escreve no texto de reserva:
   * medido em 2026-09-04, são 33% da base e 56,6% na maior empresa. Ninguém
   * tem como descobrir isso sozinho antes de disparar.
   */
  semNome: number;
  /** O filtro em português, para a tela confirmar o que vai acontecer. */
  descricao: string;
}

/**
 * O tamanho do público, para a prévia.
 *
 * Duas consultas e não uma: o `count` é barato e responde o número grande, e a
 * amostra do nome é feita sobre o mesmo `where`. Um `findAll` completo de
 * 22.665 contatos só para contar seria pago a cada tecla digitada no filtro.
 */
export const contarPublico = async (
  companyId: number,
  filtros: FiltrosDoPublico = {}
): Promise<ResumoDoPublico> => {
  const where = montarWhereDoPublico(companyId, filtros);

  const [total, semNome] = await Promise.all([
    Contact.count({ where }),
    /*
     * Quem não tem nome utilizável. É contado no BANCO e não em memória: o
     * público pode ter dezenas de milhares de contatos, e trazê-los todos para
     * contar nomes é o tipo de coisa que funciona no teste e derruba a
     * produção.
     *
     * A régua é a mesma de `ehNomeDeVerdade` — só dígito e pontuação de
     * telefone não é nome. Duas réguas divergiriam justamente aqui, e a tela
     * prometeria um número que o disparo não cumpre.
     */
    Contact.count({
      where: {
        ...where,
        // `*` e não `+`: nome VAZIO também não serve para tratar alguém, e com
        // `+` ele ficaria de fora da conta. Nome NULO não é contado (regexp
        // não casa nulo) — medido, não existe nenhum na base.
        name: { [Op.regexp]: "^[0-9+()\\s.-]*$" }
      }
    })
  ]);

  return { total, semNome, descricao: descreverFiltros(filtros) };
};

export interface ContatoDoPublico {
  id: number;
  name: string;
  number: string;
}

/** O mesmo teto de página dos outros seletores: o suficiente para rolar, sem pesar. */
const POR_PAGINA = 50;
const PAGINA_MAXIMA = 100;

/**
 * Os contatos de um público, em páginas — para a tela ESCOLHER entre eles.
 *
 * Serve a dois usos com o mesmo `where` do disparo (`montarWhereDoPublico`):
 *
 * - **filtros vazios**: busca na base inteira, para marcar contatos um a um;
 * - **filtros de verdade**: o resultado do filtro, para revisar e tirar quem
 *   não deve receber. Uma implementação só garante que o que a pessoa vê e
 *   revisa é o que a campanha dispara.
 *
 * `busca` procura no nome (sem acento, sem maiúscula) e no número (só dígitos).
 * Curinga digitado vira texto.
 */
export const listarContatosDoPublico = async (
  companyId: number,
  filtros: FiltrosDoPublico = {},
  opcoes: { busca?: any; pagina?: any } = {}
): Promise<{
  total: number;
  pagina: number;
  porPagina: number;
  contatos: ContatoDoPublico[];
}> => {
  const base = montarWhereDoPublico(companyId, filtros);
  const condicoes: any[] = [base];

  const termo = semAcento(
    String(opcoes.busca ?? "")
      .replace(/\s+/g, " ")
      .trim()
  );
  if (termo) {
    const padrao = `%${escaparLike(termo)}%`;
    const digitos = termo.replace(/\D/g, "");

    const alternativas: any[] = [
      Sequelize.where(colunaSemAcento("Contact.name"), { [Op.like]: padrao })
    ];
    // Número só entra quando a busca TEM dígito: "ana" casaria com o telefone
    // de ninguém, mas a consulta custaria igual.
    if (digitos.length >= 3) {
      alternativas.push({ number: { [Op.like]: `%${digitos}%` } });
    }
    condicoes.push({ [Op.or]: alternativas });
  }

  const where = { [Op.and]: condicoes };

  const numero = Math.floor(Number(opcoes.pagina));
  const pagina =
    Number.isFinite(numero) && numero >= 1 ? Math.min(numero, PAGINA_MAXIMA) : 1;

  const [total, linhas] = await Promise.all([
    Contact.count({ where }),
    Contact.findAll({
      where,
      attributes: ["id", "name", "number"],
      // Nome primeiro, que é como a pessoa procura; o id desempata para a
      // página não repetir nem pular linha entre uma consulta e outra.
      order: [
        ["name", "ASC"],
        ["id", "ASC"]
      ],
      limit: POR_PAGINA,
      offset: (pagina - 1) * POR_PAGINA,
      raw: true
    })
  ]);

  return {
    total,
    pagina,
    porPagina: POR_PAGINA,
    contatos: (linhas as any[]).map(c => ({
      id: c.id,
      name: c.name,
      number: c.number
    }))
  };
};

/**
 * Escreve o público na lista da campanha e devolve o id dela.
 *
 * Reusa a lista que a campanha já tem — uma por campanha, sobrescrita a cada
 * disparo. Criar uma nova por rodada encheria a tela de Listas de uma lista
 * por vez que alguém apertasse "disparar".
 */
export const materializarPublico = async (campaign: {
  id: number;
  name: string;
  companyId: number;
  contactListId?: number | null;
  audienceFilters?: string | null;
}): Promise<{ contactListId: number; total: number }> => {
  const filtros = lerFiltros(campaign.audienceFilters);
  const where = montarWhereDoPublico(campaign.companyId, filtros);

  const lista = await acharOuCriarLista(campaign);

  /*
   * Apaga o público anterior ANTES de escrever o novo.
   *
   * Sem isso, dois disparos da mesma campanha somariam os públicos e o
   * segundo mandaria de novo para quem já tinha recebido — o defeito que o
   * cliente percebe primeiro e do qual não há desfazer.
   */
  await ContactListItem.destroy({ where: { contactListId: lista.id } });

  const LOTE = 1000;
  let offset = 0;
  let total = 0;

  for (;;) {
    const contatos = await Contact.findAll({
      where,
      attributes: ["id", "name", "number", "email"],
      // Ordem estável: sem ela, `limit`+`offset` no Postgres pode repetir e
      // pular linhas entre uma página e outra, e o público sairia com gente
      // duplicada e gente faltando — sem erro nenhum.
      order: [["id", "ASC"]],
      limit: LOTE,
      offset,
      raw: true
    });

    if (!contatos.length) break;

    await ContactListItem.bulkCreate(
      contatos.map((c: any) => ({
        name: ehNomeDeVerdade(c.name) ? c.name : String(c.number ?? ""),
        number: String(c.number ?? ""),
        email: c.email || "",
        contactListId: lista.id,
        companyId: campaign.companyId,
        // O motor não valida número: quem valida é o `numeroDeDestino` do
        // envio, com a régua do 9º dígito. Marcar `true` aqui só evita que o
        // pipeline antigo descarte o contato antes de chegar lá.
        isWhatsappValid: true
      })) as any,
      { ignoreDuplicates: true }
    );

    total += contatos.length;
    offset += LOTE;
  }

  logger.info(
    `[campanha ${campaign.id}] público materializado: ${total} contatos — ${descreverFiltros(
      filtros
    )}`
  );

  return { contactListId: lista.id, total };
};

/** A lista dedicada da campanha, criada na primeira vez. */
const acharOuCriarLista = async (campaign: {
  id: number;
  name: string;
  companyId: number;
  contactListId?: number | null;
}): Promise<ContactList> => {
  if (campaign.contactListId) {
    const existente = await ContactList.findOne({
      where: { id: campaign.contactListId, companyId: campaign.companyId }
    });
    if (existente) return existente;
  }

  return ContactList.create({
    name: `Público · ${campaign.name}`.slice(0, 250),
    companyId: campaign.companyId
  } as any);
};

/**
 * O filtro gravado, que é TEXTO no banco.
 *
 * JSON quebrado vira filtro VAZIO — e filtro vazio é "todo mundo". Por isso
 * quem chama nunca deve materializar sem antes conferir o resumo: um JSON
 * corrompido não pode virar um disparo para a base inteira em silêncio. É por
 * isso que `lerFiltros` loga.
 */
export const lerFiltros = (bruto?: string | null): FiltrosDoPublico => {
  if (!bruto) return {};

  try {
    const lido = JSON.parse(bruto);
    return lido && typeof lido === "object" ? lido : {};
  } catch (erro: any) {
    logger.warn(
      `[campanha] filtro de público ilegível, tratado como vazio: ${erro?.message}`
    );
    return {};
  }
};

/** As variáveis gravadas no canal, que também são TEXTO. */
export const lerVariaveis = (bruto?: string | null): MapaDeVariaveis => {
  if (!bruto) return {};

  try {
    const lido = JSON.parse(bruto);
    return lido && typeof lido === "object" ? lido : {};
  } catch (erro: any) {
    logger.warn(
      `[campanha] variáveis de template ilegíveis, tratadas como vazias: ${erro?.message}`
    );
    return {};
  }
};

export { quantosCaemNoPadrao };
