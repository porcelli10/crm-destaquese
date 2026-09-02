/**
 * O aviso que leva o número do lead para o celular de quem vai ligar.
 *
 * Regras puras: montam o payload do ntfy e decidem o que é telefone. Quem
 * fala com a rede é `NtfyServices/EnviarNumeroParaNtfyService`.
 */

/**
 * E.164 cabe em **15 dígitos**, e é isso que separa telefone de identificador.
 *
 * `Contact.number` nem sempre é telefone: no canal Instagram ele guarda o
 * IGSID, de **17 dígitos** — está escrito no CLAUDE.md e já enganou o envio de
 * SMS e o público da Meta, onde o IGSID vira "um hash que não casa com
 * ninguém". Aqui o estrago seria pior porque é visível: a pessoa recebe a
 * notificação, aperta ligar e o discador abre com um número que não existe.
 *
 * O piso é 8 porque telefone fixo brasileiro sem DDD tem 8 dígitos — abaixo
 * disso é cadastro pela metade, não número curto de operadora.
 */
export const DIGITOS_MINIMOS = 8;
export const DIGITOS_MAXIMOS = 15;

export const ehNumeroDiscavel = (numero?: string | null): boolean => {
  const digitos = String(numero || "").replace(/\D/g, "");
  return digitos.length >= DIGITOS_MINIMOS && digitos.length <= DIGITOS_MAXIMOS;
};

/** Só dígitos, com o `+` que o discador precisa para ligação internacional. */
export const paraDiscagem = (numero: string): string =>
  `+${String(numero).replace(/\D/g, "")}`;

/**
 * O endereço que ABRE O DISCADOR.
 *
 * O esquema `tel:` não é enfeite: sem ele o `Click` do ntfy e a URL da ação
 * viram um texto que não é URL, e tocar na notificação não faz nada. Foi com
 * `tel:` que o formato foi conferido contra o servidor real em 2026-09-02 —
 * ele aceitou o esquema não-http tanto no `Click` quanto na `Actions`.
 */
export const paraTel = (numero: string): string =>
  `tel:${paraDiscagem(numero)}`;

/**
 * O número como uma pessoa lê: `+55 11 91565-6962`.
 *
 * A formatação é **só para o Brasil** (12 ou 13 dígitos começando em 55).
 * Qualquer outro formato sai com o `+` e os dígitos, sem inventar um
 * agrupamento que pode não ser o do país — um espaço no lugar errado num
 * número estrangeiro atrapalha justamente quem vai ditá-lo ao telefone.
 */
export const paraLeitura = (numero: string): string => {
  const d = String(numero).replace(/\D/g, "");

  if (/^55\d{10,11}$/.test(d)) {
    const ddd = d.slice(2, 4);
    const resto = d.slice(4);
    const meio = resto.length === 9 ? resto.slice(0, 5) : resto.slice(0, 4);
    const fim = resto.length === 9 ? resto.slice(5) : resto.slice(4);
    return `+55 ${ddd} ${meio}-${fim}`;
  }

  return `+${d}`;
};

export interface AvisoDeLigacao {
  /** O corpo da notificação. **É só o número, e isso é o ponto.** */
  message: string;
  title: string;
  tags: string[];
  /** Tocar na notificação abre o discador. */
  click: string;
  actions: string;
}

/**
 * Monta o aviso.
 *
 * ## O corpo é SÓ o número, e o nome vai no título
 *
 * É a decisão que faz o recurso servir para o que foi pedido. Um toque longo
 * na notificação copia o **corpo inteiro**; com "Carlos Silva — +55 11 …"
 * ali, o que vai para a área de transferência é a frase, e a pessoa tem de
 * editar o texto no discador. Conferido contra o ntfy real: o endpoint `/raw`
 * de um tópico devolve exatamente o corpo, e com esta escolha ele devolve o
 * número e mais nada.
 *
 * ## Três caminhos para a mesma ligação, de propósito
 *
 * O `click` (tocar na notificação) e o botão **Ligar** abrem o discador via
 * `tel:`; o corpo cobre o caso em que nenhum dos dois funciona no aparelho —
 * aí a pessoa copia. Prometer só o `tel:` seria apostar num comportamento de
 * app que não controlamos.
 */
export const montarAvisoDeLigacao = ({
  nome,
  numero,
  urlDoTicket
}: {
  nome?: string | null;
  numero: string;
  /** Para o botão "Abrir no CRM". Sem ela, o botão não é oferecido. */
  urlDoTicket?: string | null;
}): AvisoDeLigacao => {
  const discar = paraTel(numero);
  const legivel = paraLeitura(numero);

  const acoes = [`view, Ligar, ${discar}`];
  if (urlDoTicket) acoes.push(`view, Abrir no CRM, ${urlDoTicket}`);

  return {
    message: legivel,
    /*
     * Sem nome, o título repete o número em vez de ficar vazio ou dizer
     * "Contato": a notificação chega na tela de bloqueio, e um título vazio
     * some no meio das outras.
     */
    title: (nome || "").trim() || legivel,
    tags: ["telephone_receiver"],
    click: discar,
    /*
     * As ações vão numa string separada por `;` — é o formato do cabeçalho
     * `Actions` do ntfy, conferido contra o servidor real: ele devolve o
     * array já quebrado em `{action, label, url}`.
     */
    actions: acoes.join("; ")
  };
};

export default montarAvisoDeLigacao;
