/**
 * Regras puras da pesquisa de satisfação que sai ao finalizar um atendimento.
 *
 * Sem banco e sem rede, para o envio e a leitura da resposta serem testáveis
 * sem mockar meio sistema. Quem envia é `EnviarPesquisaDeSatisfacaoService`;
 * quem lê a resposta é `ResponderPesquisaDeSatisfacaoService`.
 */

/** As chaves em `Settings`, por empresa. */
export const CHAVE_LIGADA = "pesquisaSatisfacao";
export const CHAVE_PERGUNTA = "pesquisaSatisfacaoPergunta";
export const CHAVE_AGRADECIMENTO = "pesquisaSatisfacaoAgradecimento";

/**
 * Quanto tempo a resposta vale depois do envio.
 *
 * É a janela de 24h da Meta: depois dela não dá para mandar nem o
 * agradecimento, e um "5" chegando dois dias depois quase sempre é outra
 * conversa — quantidade, dia do mês, número de parcela.
 */
export const VALIDADE_MS = 24 * 60 * 60 * 1000;

/** Limite de PRODUTO, como o da saudação; a Meta só recusa acima de 4.096. */
export const LIMITE_DO_TEXTO = 500;

/*
 * Os textos padrão NÃO têm a nota dentro. A escala é montada aqui, uma vez, e
 * vai igual na lista do WhatsApp e no texto numerado: escrita pela loja, ela
 * divergiria do que o leitor da resposta entende como nota.
 */
export const PERGUNTA_PADRAO =
  "Olá, {{firstName}}! Seu atendimento foi finalizado. Como você avalia o atendimento que recebeu?";

export const AGRADECIMENTO_PADRAO =
  "Obrigado pela sua avaliação, {{firstName}}! Ela nos ajuda a atender cada vez melhor.";

/** Do melhor para o pior: é a ordem em que a lista aparece no celular. */
export const ESCALA: { nota: number; rotulo: string }[] = [
  { nota: 5, rotulo: "Excelente" },
  { nota: 4, rotulo: "Bom" },
  { nota: 3, rotulo: "Regular" },
  { nota: 2, rotulo: "Ruim" },
  { nota: 1, rotulo: "Péssimo" }
];

/** O id de cada linha da lista do WhatsApp. É ele que volta no webhook. */
export const idDaOpcao = (nota: number): string => `pesquisa_nota_${nota}`;

/** Ausente = desligada: isto manda mensagem para o cliente da loja. */
export const pesquisaLigada = (valor?: string | null): boolean =>
  valor === "enabled";

/**
 * O texto que a loja escreveu, ou o padrão. Texto acima do limite cai no
 * padrão em vez de ser cortado no meio de uma frase — a tela já recusa antes,
 * isto é a rede para o PUT de Settings, que é genérico e não valida nada.
 */
export const textoOuPadrao = (
  valor: string | null | undefined,
  padrao: string
): string => {
  const texto = String(valor || "").trim();
  if (!texto || texto.length > LIMITE_DO_TEXTO) return padrao;
  return texto;
};

/**
 * A pergunta em texto, para quando a lista não serve.
 *
 * A escala é escrita junto porque o cliente precisa saber o que digitar: um
 * "Como você avalia?" sozinho volta como "ótimo", que não é nota.
 */
export const textoDaPergunta = (pergunta: string): string => {
  const opcoes = ESCALA.map(o => `*${o.nota}* - ${o.rotulo}`).join("\n");
  return `${pergunta}\n\n${opcoes}\n\nResponda só com o número.`;
};

/**
 * A nota que o cliente deu, ou `null` quando a mensagem não é uma resposta.
 *
 * Aceita, nesta ordem:
 *   1. o id da opção da lista (`pesquisa_nota_5`) — o caminho de quem tocou;
 *   2. um texto que é SÓ o número, com pontuação ou um rótulo depois
 *      ("5", "5!", "4 - Bom" — o título da opção é isso).
 *
 * O texto é apertado de propósito. "5 minutos", "3 parcelas" e "2 dias" NÃO
 * são nota: o cliente que responde a pesquisa responde o número, e quem manda
 * uma frase com um número dentro está falando de outra coisa. Errar para o
 * lado de "não é nota" custa só uma avaliação perdida; o outro lado engoliria
 * a mensagem dele sem ninguém ver.
 */
export const lerNota = (
  corpo?: string | null,
  idDaLista?: string | null
): number | null => {
  const id = String(idDaLista || "");
  const peloId = /^pesquisa_nota_([1-5])$/.exec(id);
  if (peloId) return Number(peloId[1]);

  const texto = String(corpo || "").trim();
  const pelaFrase = /^([1-5])(?:\s*[-–.)!]\s*[\p{L}\s]*|\s*\p{Extended_Pictographic}*)?$/u.exec(
    texto
  );
  if (pelaFrase) return Number(pelaFrase[1]);

  return null;
};

/** O texto que fica gravado na conversa para a nota que chegou. */
export const rotuloDaNota = (nota: number): string => {
  const opcao = ESCALA.find(o => o.nota === nota);
  return opcao ? `${nota} - ${opcao.rotulo}` : String(nota);
};
