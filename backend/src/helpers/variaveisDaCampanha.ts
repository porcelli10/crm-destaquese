import {
  montarComponentesDoCorpo,
  normalizarValorDeVariavel,
  VariaveisManuais
} from "./variaveisDeTemplate";

/**
 * As variáveis `{{n}}` de um template disparado EM MASSA.
 *
 * ## O que ela resolve
 *
 * `helpers/variaveisDeTemplate` monta o array de parâmetros a partir de
 * valores já prontos — serve ao disparo avulso, em que uma pessoa digita
 * "João" e aperta enviar. Numa campanha não há uma pessoa por envio: cada
 * contato precisa do SEU valor, e a configuração é feita uma vez.
 *
 * Este helper é a ponte: traduz a configuração da campanha
 * (`{{1}} = primeiro nome do contato`, `{{2}} = "10%"`) nos valores daquele
 * contato, e devolve o mesmo formato que o helper de sempre consome. A
 * montagem do array continua tendo UMA implementação — duas divergiriam na
 * ordem, e o cliente receberia o valor certo no lugar errado.
 *
 * ## O padrão de reserva não é opcional, e isso foi medido
 *
 * Em 2026-09-04, na produção: **45.871 dos 139.643 contatos (33%) têm o
 * número como nome** — na IBTECH são **56,6%**. São contatos que nasceram de
 * uma mensagem recebida e que ninguém nomeou.
 *
 * Sem guarda, um template `"Olá {{1}}"` com `{{1}} = nome` mandaria
 * **"Olá 5592933008264"** para um terço da base, e para mais da metade da
 * maior empresa. Não é um caso raro a tratar depois: é o caso comum.
 *
 * Por isso `ehNomeDeVerdade` recusa o que parece telefone, e o valor cai no
 * `padrao` da configuração. É também por isso que a tela mostra QUANTOS
 * contatos do público vão cair no padrão antes de alguém disparar.
 *
 * ## Vazio é recusado pela Meta, não ignorado
 *
 * Parâmetro vazio faz a Meta recusar a mensagem inteira. Um padrão em branco
 * seria pior do que o número: em vez de um "Olá 5592…" feio, seriam zero
 * mensagens entregues — e a campanha inteira falhando contato a contato.
 * `resolverVariaveisDaCampanha` devolve `null` quando não consegue preencher
 * uma variável, e quem chama PULA o contato em vez de tentar o envio.
 */

/** De onde sai o valor daquela variável. */
export type OrigemDaVariavel = "fixo" | "contato" | "card";

/**
 * Os campos do contato que podem virar variável.
 *
 * **`email` fica de fora de propósito.** Medido no mesmo dia: 139.613 dos
 * 139.643 contatos não têm e-mail — um campo que cai no padrão em 99,98% dos
 * envios não é uma opção, é uma armadilha com cara de opção.
 */
export type CampoDoContato = "nome" | "primeiroNome" | "numero";

export const CAMPOS_DO_CONTATO: CampoDoContato[] = [
  "nome",
  "primeiroNome",
  "numero"
];

export interface ConfigDaVariavel {
  origem: OrigemDaVariavel;
  /** Quando `origem` é `fixo`: o texto, igual para todos. */
  valor?: string | null;
  /**
   * Quando `origem` é `contato`: qual campo do contato. Quando é `card`: o
   * NOME do campo personalizado do card (TicketCustomFields), ex. "Valor da
   * promoção" — preenchido no card, lido no envio.
   */
  campo?: CampoDoContato | string | null;
  /** O que usar quando o campo do contato não serve. */
  padrao?: string | null;
}

/** A configuração da campanha: `{ "1": {...}, "2": {...} }`. */
export interface MapaDeVariaveis {
  [chave: string]: ConfigDaVariavel;
}

export interface ContatoDaCampanha {
  name?: string | null;
  number?: string | null;
  /**
   * Os campos do card, por `chaveDoCampoDoCard(nome)`. Só existe no envio por
   * AUTOMAÇÃO (Kanban e funil), onde há um atendimento; na campanha não há
   * card, e a variável de card cai no texto de reserva.
   */
  camposDoCard?: Record<string, string> | null;
}

/** Maiúscula, espaço nas pontas e acento não contam no nome do campo. */
export const chaveDoCampoDoCard = (nome: unknown): string =>
  String(nome ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * O nome serve para tratar alguém por ele?
 *
 * Recusa o que é só dígito e pontuação de telefone — que é como 33% dos
 * contatos estão gravados. Não tenta adivinhar mais do que isso: um nome
 * estranho ("Cliente 2", "Maria - loja") continua sendo um nome, e recusá-lo
 * trocaria um constrangimento por outro, o de chamar todo mundo de "cliente".
 */
export const ehNomeDeVerdade = (nome: unknown): boolean => {
  const texto = String(nome ?? "").trim();
  if (!texto) return false;
  return !/^[0-9+()\s.-]+$/.test(texto);
};

/**
 * A primeira palavra do nome.
 *
 * É o que se usa numa saudação — "Olá Maria" e não "Olá Maria Aparecida da
 * Silva Santos", que num template de marketing lê como mala direta.
 */
export const primeiroNome = (nome: unknown): string => {
  const texto = String(nome ?? "").trim();
  if (!texto) return "";
  return texto.split(/\s+/)[0];
};

/** O valor bruto daquele campo, ANTES de decidir se ele serve. */
const valorDoCampo = (
  campo: CampoDoContato,
  contato: ContatoDaCampanha
): string => {
  if (campo === "numero") return String(contato.number ?? "").trim();

  // Os dois campos de nome passam pela MESMA guarda: um "primeiro nome"
  // extraído de "5592933008264" seria o número inteiro, e sairia como
  // saudação.
  if (!ehNomeDeVerdade(contato.name)) return "";

  return campo === "primeiroNome"
    ? primeiroNome(contato.name)
    : String(contato.name ?? "").trim();
};

/**
 * Resolve a configuração nas variáveis daquele contato.
 *
 * Devolve `null` quando alguma variável ficaria VAZIA — a Meta recusa o envio
 * inteiro nesse caso (`132000`/`132012`), e é melhor pular o contato com um
 * motivo legível no relatório do que somar uma falha que ninguém consegue
 * explicar.
 */
export const resolverVariaveisDaCampanha = (
  mapa: MapaDeVariaveis | null | undefined,
  contato: ContatoDaCampanha
): VariaveisManuais | null => {
  if (!mapa || typeof mapa !== "object") return {};

  const resolvidas: VariaveisManuais = {};

  for (const chave of Object.keys(mapa)) {
    const config = mapa[chave] || ({} as ConfigDaVariavel);

    const bruto =
      config.origem === "card"
        ? String(
            contato.camposDoCard?.[chaveDoCampoDoCard(config.campo)] ?? ""
          )
        : config.origem === "contato" && config.campo
        ? valorDoCampo(config.campo as CampoDoContato, contato)
        : String(config.valor ?? "");

    // O padrão entra tanto para o campo vazio quanto para o campo que não
    // serve (o nome que é número). Quem escolhe "fixo" e deixa em branco cai
    // aqui também, e é o mesmo problema.
    const escolhido = bruto.trim() ? bruto : String(config.padrao ?? "");

    const valor = normalizarValorDeVariavel(escolhido);

    if (!valor) return null;

    resolvidas[chave] = valor;
  }

  return resolvidas;
};

/**
 * Quantos contatos deste público cairiam no padrão de reserva.
 *
 * Existe para a TELA, e o número é o ponto: "1.203 dos 3.410 contatos vão
 * receber o texto de reserva" é uma informação que muda o que a pessoa
 * escreve no padrão — e que ela não tem como descobrir sozinha antes de
 * disparar, porque o nome está gravado contato a contato.
 */
export const quantosCaemNoPadrao = (
  mapa: MapaDeVariaveis | null | undefined,
  contatos: ContatoDaCampanha[]
): number => {
  if (!mapa) return 0;

  const usaNome = Object.keys(mapa).some(chave => {
    const c = mapa[chave];
    return (
      c?.origem === "contato" &&
      (c.campo === "nome" || c.campo === "primeiroNome")
    );
  });

  if (!usaNome) return 0;

  return contatos.filter(contato => !ehNomeDeVerdade(contato.name)).length;
};

/**
 * O que está errado na configuração, para a tela dizer ANTES de salvar.
 *
 * Todos os erros de uma vez, senão a pessoa salva quatro vezes para achar os
 * quatro — a mesma régua da régua de cobrança e do funil de mensagens.
 */
export const conferirVariaveis = (
  mapa: MapaDeVariaveis | null | undefined
): string[] => {
  if (!mapa || typeof mapa !== "object") return [];

  const erros: string[] = [];

  for (const chave of Object.keys(mapa)) {
    const config = mapa[chave] || ({} as ConfigDaVariavel);
    const rotulo = `A variável {{${chave}}}`;

    if (config.origem === "card") {
      if (!String(config.campo ?? "").trim()) {
        erros.push(`${rotulo} precisa do nome do campo do card.`);
      }
      continue;
    }

    if (config.origem === "contato") {
      if (
        !config.campo ||
        !CAMPOS_DO_CONTATO.includes(config.campo as CampoDoContato)
      ) {
        erros.push(`${rotulo} precisa de um campo do contato.`);
        continue;
      }

      /*
       * Campo de NOME sem padrão é recusado, e é a validação que mais importa
       * aqui: sem ela, 33% dos contatos ficariam com a variável vazia e a Meta
       * recusaria o envio deles — a campanha "funcionaria" e um terço do
       * público simplesmente não receberia, sem nada na tela explicando.
       */
      if (
        (config.campo === "nome" || config.campo === "primeiroNome") &&
        !String(config.padrao ?? "").trim()
      ) {
        erros.push(
          `${rotulo} usa o nome do contato e precisa de um texto de reserva — ` +
            `1 em cada 3 contatos está salvo só com o número.`
        );
      }
      continue;
    }

    if (!String(config.valor ?? "").trim()) {
      erros.push(`${rotulo} precisa de um texto.`);
    }
  }

  return erros;
};

/**
 * As variáveis de um template disparado por AUTOMAÇÃO (ação de coluna do
 * Kanban, passo do funil de mensagens), já no formato que a Meta recebe.
 *
 * A configuração é a MESMA da campanha (`{ "1": {origem, campo, padrao} }`) e
 * é resolvida contra o contato do atendimento no instante do envio. Aceita o
 * mapa como objeto (o JSON das ações do Kanban) ou como texto (a coluna do
 * passo do funil).
 *
 * Devolve `ok: false` com o motivo quando alguma variável ficaria vazia — a
 * Meta recusaria o envio inteiro, e quem chama registra a falha em vez de
 * tentar. Sem mapa, `components` vem indefinido: o template sem variável sai
 * como sempre saiu.
 */
export const componentesPorContato = (
  bruto: unknown,
  contato: ContatoDaCampanha
): { ok: boolean; components?: any[]; motivo?: string } => {
  let mapa: any = bruto;
  if (typeof bruto === "string") {
    try {
      mapa = JSON.parse(bruto);
    } catch {
      mapa = null;
    }
  }
  if (!mapa || typeof mapa !== "object" || !Object.keys(mapa).length) {
    return { ok: true };
  }

  const resolvidas = resolverVariaveisDaCampanha(mapa as MapaDeVariaveis, contato);
  if (!resolvidas) {
    const vaziaDoCard = Object.keys(mapa).find(chave => {
      const c = mapa[chave];
      return (
        c?.origem === "card" &&
        !String(contato.camposDoCard?.[chaveDoCampoDoCard(c.campo)] ?? "").trim() &&
        !String(c.padrao ?? "").trim()
      );
    });
    return {
      ok: false,
      motivo: vaziaDoCard
        ? `o campo "${mapa[vaziaDoCard].campo}" do card está vazio (variável {{${vaziaDoCard}}})`
        : "uma variável do template ficaria vazia (falta o texto ou o texto de reserva)"
    };
  }

  return { ok: true, components: montarComponentesDoCorpo(resolvidas) };
};
