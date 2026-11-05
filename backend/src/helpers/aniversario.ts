import { diaCivil } from "./periodoDoRelatorio";

/**
 * A mensagem de aniversário: quem é aniversariante hoje, e o que se escreve.
 *
 * Helper PURO, sem model e sem banco, pelo mesmo motivo do
 * `reguaDeCobranca`: mandar mensagem para o cliente errado — ou no dia errado
 * — é a parte cara, e ela precisa ser testável sem subir nada.
 */

export const CHAVE_ANIVERSARIO_LIGADO = "birthdayGreetingEnabled";
export const CHAVE_MENSAGEM_ANIVERSARIO = "birthdayGreetingMessage";
export const CHAVE_CANAIS_ANIVERSARIO = "birthdayGreetingChannels";
export const CHAVE_TEMPLATE_ANIVERSARIO = "birthdayGreetingTemplate";
export const CHAVE_HORA_ANIVERSARIO = "birthdayGreetingHour";

/**
 * A que horas a felicitação sai, no fuso da loja (UTC-3).
 *
 * 9h e não 0h: a mensagem chega quando a pessoa está acordada. Meia-noite
 * parece atencioso e na prática acorda gente — e uma loja não é namorado.
 */
export const HORA_PADRAO = 9;

/** As variáveis aceitas no texto. A lista vai para a tela. */
export const VARIAVEIS_DE_ANIVERSARIO = [
  { key: "{{cliente}}", label: "Nome do cliente" },
  { key: "{{primeiroNome}}", label: "Primeiro nome do cliente" },
  { key: "{{empresa}}", label: "Nome da sua empresa" },
  { key: "{{idade}}", label: "Idade que está fazendo (vazio se o ano não for conhecido)" }
];

/**
 * O padrão é curto e **sem acento**, pelo mesmo motivo do texto de cobrança:
 * ele também sai por SMS, onde um único caractere fora do GSM-03.38 derruba o
 * segmento de 160 para 70 caracteres. A loja pode reescrever como quiser; quem
 * mostra o preço de cada versão é o contador de segmentos.
 *
 * Sem promessa de desconto, de propósito: um "ganhe 10%" no texto padrão
 * comprometeria a loja com um brinde que ela não escolheu dar.
 */
export const MENSAGEM_PADRAO_ANIVERSARIO =
  "Feliz aniversario, {{primeiroNome}}! Que seu dia seja otimo. " +
  "Um abraco da equipe {{empresa}}.";

/** Partes de uma data `YYYY-MM-DD`, sem passar por `Date`. Ver o porquê abaixo. */
const partes = (valor: unknown): [number, number, number] | null => {
  if (!valor) return null;

  const texto =
    valor instanceof Date
      ? valor.toISOString().slice(0, 10)
      : String(valor).slice(0, 10);

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return null;

  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

/**
 * O dia civil da loja (ano, mês, dia), no fuso do Brasil.
 *
 * `hoje.getDate()` leria o fuso do PROCESSO — em produção, UTC, porque o
 * container roda assim. Entre 21:00 e a meia-noite do Brasil o UTC já está no
 * dia seguinte, e a felicitação sairia **um dia cedo, todo ano**: o cliente
 * receberia "feliz aniversário" na véspera.
 *
 * Quem resolve é o `diaCivil` do `periodoDoRelatorio`, que já existia pelo
 * mesmo motivo — e a régua de cobrança usa o mesmo. Três implementações de
 * fuso divergiriam exatamente nas três horas em que o defeito aparece.
 */
/**
 * O que veio digitado como data de nascimento, normalizado para `YYYY-MM-DD`.
 *
 * Aceita `YYYY-MM-DD` (o `input type="date"`) e `dd/mm/aaaa`. Data que não
 * existe (30/02), ano antes de 1900 ou no futuro vira `null` — a coluna é
 * DATEONLY e o Postgres recusaria, derrubando o salvar da O.S. por causa de um
 * campo opcional. Vazio também é `null`.
 */
export const normalizarDataDeNascimento = (
  valor: unknown,
  hoje = new Date()
): string | null => {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  let a: number;
  let m: number;
  let d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  if (iso) [a, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (br) [d, m, a] = [Number(br[1]), Number(br[2]), Number(br[3])];
  else return null;

  const data = new Date(Date.UTC(a, m - 1, d));
  if (
    data.getUTCFullYear() !== a ||
    data.getUTCMonth() !== m - 1 ||
    data.getUTCDate() !== d
  ) {
    return null;
  }
  if (a < 1900) return null;

  const [anoHoje, mesHoje, diaHoje] = hojeNaLoja(hoje);
  const chave = a * 10000 + m * 100 + d;
  if (chave > anoHoje * 10000 + mesHoje * 100 + diaHoje) return null;

  const dois = (n: number) => String(n).padStart(2, "0");
  return `${a}-${dois(m)}-${dois(d)}`;
};

/**
 * A condição SQL "faz aniversário hoje" sobre uma coluna DATEONLY. Uma
 * implementação para a felicitação e para o aviso no painel: com duas, o
 * painel anunciaria um aniversariante que a mensagem não alcança (29/02 é
 * onde elas divergiriam). Devolve o SQL e os replacements `mes`/`dia`.
 */
export const condicaoDeAniversarioSql = (
  coluna: string,
  hoje = new Date()
): { sql: string; mes: number; dia: number } => {
  const [ano, mes, dia] = hojeNaLoja(hoje);
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  // Em 28/02 de ano comum, quem nasceu em 29/02 também é aniversariante.
  const pegaVinteNove = !bissexto && mes === 2 && dia === 28;
  const sql = `(
    (EXTRACT(MONTH FROM ${coluna}) = :mes AND EXTRACT(DAY FROM ${coluna}) = :dia)
    ${pegaVinteNove ? `OR (EXTRACT(MONTH FROM ${coluna}) = 2 AND EXTRACT(DAY FROM ${coluna}) = 29)` : ""}
  )`;
  return { sql, mes, dia };
};

export const hojeNaLoja = (hoje = new Date()): [number, number, number] => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaCivil(hoje.getTime()));

  // `diaCivil` sempre devolve neste formato; o ramo existe para o tipo.
  if (!m) return [hoje.getFullYear(), hoje.getMonth() + 1, hoje.getDate()];

  return [Number(m[1]), Number(m[2]), Number(m[3])];
};

/**
 * É aniversário hoje?
 *
 * A data de nascimento **não passa por `Date`** (`new Date("1990-05-01")` é
 * meia-noite UTC) e o "hoje" sai do `hojeNaLoja` — ver acima. As duas pontas
 * precisam do cuidado, por motivos diferentes.
 *
 * ## 29 de fevereiro cai em 28 nos anos comuns
 *
 * Não é detalhe: quem nasceu em 29/02 receberia felicitação **uma vez a cada
 * quatro anos** — que é justamente a piada que essas pessoas ouvem a vida
 * toda, e não é o que uma loja quer fazer. A escolha de 28 (e não 1º de março)
 * é a mesma da maioria dos sistemas civis brasileiros.
 */
export const ehAniversarioHoje = (
  nascimento: unknown,
  hoje = new Date()
): boolean => {
  const p = partes(nascimento);
  if (!p) return false;

  const [, mes, dia] = p;
  const [anoHoje, mesHoje, diaHoje] = hojeNaLoja(hoje);

  if (mes === mesHoje && dia === diaHoje) return true;

  if (mes === 2 && dia === 29) {
    const bissexto =
      (anoHoje % 4 === 0 && anoHoje % 100 !== 0) || anoHoje % 400 === 0;

    if (!bissexto && mesHoje === 2 && diaHoje === 28) return true;
  }

  return false;
};

/**
 * Já foi felicitado este ano?
 *
 * Compara o ANO, não as 24 horas. Um contato felicitado às 9h não pode receber
 * de novo às 9h05 numa segunda rodada — e no ano seguinte precisa receber, o
 * que uma janela em horas resolveria mal.
 */
export const jaFelicitouEsteAno = (
  ultima: Date | string | null | undefined,
  hoje = new Date()
): boolean => {
  if (!ultima) return false;

  const quando = new Date(ultima);
  if (!Number.isFinite(quando.getTime())) return false;

  /*
   * Os dois lados pelo MESMO fuso. Comparar o ano do carimbo pelo relógio do
   * processo com o ano da loja abriria uma janela de três horas na virada do
   * ano em que a pessoa seria felicitada duas vezes — ou nenhuma.
   */
  return hojeNaLoja(quando)[0] === hojeNaLoja(hoje)[0];
};

/**
 * A idade que está fazendo, ou vazio.
 *
 * Vazio quando o ano é claramente palpite — antes de 1900 ou no futuro — e
 * quando ele não existe. Uma frase que diz "fazendo 126 anos" porque alguém
 * digitou 1900 para "não sei o ano" é pior do que uma frase sem idade.
 */
export const idadeQueFaz = (
  nascimento: unknown,
  hoje = new Date()
): string => {
  const p = partes(nascimento);
  if (!p) return "";

  const [ano] = p;
  const idade = hojeNaLoja(hoje)[0] - ano;

  if (ano < 1900 || idade < 0 || idade > 120) return "";

  return String(idade);
};

const primeiroNome = (nome?: string | null): string =>
  String(nome || "").trim().split(/\s+/)[0] || "";

export const variaveisDoAniversario = (dados: {
  clienteNome?: string | null;
  empresaNome?: string | null;
  nascimento?: unknown;
  hoje?: Date;
}): Record<string, string> => ({
  cliente: String(dados.clienteNome || "").trim(),
  primeiroNome: primeiroNome(dados.clienteNome),
  empresa: String(dados.empresaNome || "").trim(),
  idade: idadeQueFaz(dados.nascimento, dados.hoje || new Date())
});

/**
 * Troca os `{{n}}` pelos valores.
 *
 * Marcador desconhecido fica como está, como no `renderizarCobranca`: apagá-lo
 * deixaria uma frase que parece pronta e não está.
 */
export const renderizarAniversario = (
  modelo: string,
  dados: {
    clienteNome?: string | null;
    empresaNome?: string | null;
    nascimento?: unknown;
    hoje?: Date;
  }
): string => {
  const valores = variaveisDoAniversario(dados);

  return String(modelo || "")
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (marcador, nome) =>
      valores[nome] !== undefined ? valores[nome] : marcador
    )
    /*
     * A idade pode sair vazia, e aí sobra espaço duplo no meio da frase
     * ("fazendo  anos"). Colapsar depois da substituição é mais simples do que
     * pedir à loja que escreva um texto que funcione com e sem a variável.
     */
    .replace(/[ \t]{2,}/g, " ")
    .trim();
};

export const lerModeloDeAniversario = (bruto?: string | null): string => {
  const texto = String(bruto || "").trim();
  return texto || MENSAGEM_PADRAO_ANIVERSARIO;
};

/**
 * O assunto do e-mail de aniversário.
 *
 * Sem o nome da pessoa: o assunto é lido na lista da caixa de entrada, e um
 * "Feliz aniversário, João!" vindo de uma loja lê como disparo de marketing —
 * que é o que é, mas dizê-lo com o nome no assunto é o padrão que os filtros
 * pontuam.
 */
export const assuntoDoAniversario = (empresaNome?: string | null): string => {
  const empresa = String(empresaNome || "").trim();
  return empresa ? `Feliz aniversario! | ${empresa}` : "Feliz aniversario!";
};

export interface CanaisDoAniversario {
  email?: boolean;
  whatsapp?: boolean;
  sms?: boolean;
}

/**
 * Os canais gravados, com o padrão por baixo.
 *
 * O padrão é **só WhatsApp**: é o canal em que a loja fala com o cliente todo
 * dia, e onde uma felicitação soa como a loja e não como lista de e-mail. O
 * e-mail fica de fora por medida — 9 dos 95.987 contatos têm endereço — e o
 * SMS porque custa dinheiro por mensagem, e ninguém quer pagar segmento para
 * dar parabéns.
 */
export const lerCanaisDoAniversario = (
  bruto?: string | null
): CanaisDoAniversario => {
  if (!bruto) return { whatsapp: true };

  try {
    const lido = JSON.parse(bruto);

    return {
      email: Boolean(lido?.email),
      whatsapp: Boolean(lido?.whatsapp),
      sms: Boolean(lido?.sms)
    };
  } catch {
    /*
     * JSON quebrado cai no padrão em vez de derrubar o job. O valor vem de
     * `Settings`, que é TEXT: um dia alguém edita à mão pelo banco.
     */
    return { whatsapp: true };
  }
};
