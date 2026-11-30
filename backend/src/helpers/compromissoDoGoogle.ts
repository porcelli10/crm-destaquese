import AppError from "../errors/AppError";

/**
 * As regras de montar um compromisso para a agenda do Google, sem nada que fale
 * com banco ou rede — é o que permite testá-las de verdade.
 */

/**
 * Ler E escrever evento. Não é o `calendar` cheio de propósito: este escopo não
 * dá acesso a ACL, configurações nem à criação de agendas, que o CRM nunca
 * precisou.
 */
export const ESCOPO_DE_ESCRITA =
  "https://www.googleapis.com/auth/calendar.events";

/**
 * Papéis do `calendarList` que permitem CRIAR evento.
 *
 * A listagem de agendas pede `minAccessRole=reader`, então uma agenda apenas
 * legível entra na lista normalmente — e é legítimo escolhê-la para LER. O que
 * não dá é marcar compromisso nela: o Google responderia 403 no clique, longe
 * de quem escolheu a agenda.
 *
 * Medido na conta desta operação em 2026-08-20: das 87 agendas, 82 são `owner`,
 * 3 `writer` e 2 `reader`.
 */
const PAPEIS_DE_ESCRITA = ["owner", "writer"];

export const papelPermiteEscrever = (papel?: string | null): boolean =>
  PAPEIS_DE_ESCRITA.includes(String(papel || "").trim().toLowerCase());

/**
 * O token já emitido NÃO ganha escopo novo — a mesma regra que o Instagram já
 * ensinou. As autorizações feitas antes desta funcionalidade são de leitura, e
 * a única saída é reconectar.
 *
 * Guardar os escopos concedidos (como `MetaCredentials.scopes` já faz) é o que
 * permite dizer isso NA TELA, em vez de deixar o atendente descobrir por um 403
 * no meio do clique.
 *
 * Escopo desconhecido (nulo) conta como leitura: as 6 empresas conectadas até
 * 2026-08-20 estão exatamente nesse caso, e prometer escrita sem saber é pior
 * do que pedir para reconectar à toa.
 */
export const temEscopoDeEscrita = (scopes?: string | null): boolean =>
  String(scopes || "")
    .split(/\s+/)
    .filter(Boolean)
    .includes(ESCOPO_DE_ESCRITA);

/**
 * Instante LOCAL da agenda, sem fuso: `2026-08-21T14:30`.
 *
 * O horário do compromisso é o horário DA LOJA, e quem sabe qual é esse fuso é a
 * agenda — não o navegador de quem digitou. Nesta conta as agendas não estão
 * todas no mesmo fuso (medido: 83 em America/Sao_Paulo, 2 em America/Cuiaba, 1
 * em Campo_Grande e 1 em Boa_Vista, que são UTC-4): converter para um offset
 * fixo marcaria o compromisso uma hora fora nos clientes de Mato Grosso e
 * Roraima, sem erro em lugar nenhum.
 *
 * Por isso o valor viaja SEM fuso e o `timeZone` vai ao lado, no campo próprio
 * que o Google tem para isso. Um valor com `Z` ou com offset é recusado: ele
 * significaria um instante absoluto, e aceitá-lo calado devolveria justamente o
 * erro de hora que este formato existe para impedir.
 */
const FORMATO_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

export const normalizarInstanteLocal = (
  valor: string | undefined | null,
  campo: string
): string => {
  const bruto = String(valor || "").trim();
  const casou = FORMATO_LOCAL.exec(bruto);

  if (!casou) {
    throw new AppError(
      `Informe ${campo} no formato de data e hora local (ex.: 2026-08-21T14:30), sem fuso.`,
      400
    );
  }

  const [, ano, mes, dia, hora, minuto, segundo] = casou;

  // O regex garante o formato, não a existência da data: 31/02 casa e não
  // existe. Sem esta checagem o Google receberia a data impossível e a rejeição
  // voltaria em inglês, sem dizer qual campo está errado.
  const data = new Date(
    Number(ano),
    Number(mes) - 1,
    Number(dia),
    Number(hora),
    Number(minuto)
  );
  const existe =
    data.getFullYear() === Number(ano) &&
    data.getMonth() === Number(mes) - 1 &&
    data.getDate() === Number(dia) &&
    data.getHours() === Number(hora) &&
    data.getMinutes() === Number(minuto);

  if (!existe) {
    throw new AppError(`${campo} não é uma data válida.`, 400);
  }

  return `${ano}-${mes}-${dia}T${hora}:${minuto}:${segundo || "00"}`;
};

/**
 * A assinatura de quem marcou, na última linha da descrição.
 *
 * O agente de IA já escreve a dele ("Agendado pelo agente. Cliente: ...") nessas
 * mesmas agendas desde julho; sem uma marca equivalente, o compromisso feito
 * pelo painel apareceria na agenda do cliente sem autoria nenhuma — e quem
 * olhasse a agenda no celular não teria como saber de onde veio.
 */
const MARCA = "— Marcado por";

export const assinaturaDoCrm = (autor?: string | null): string => {
  const nome = String(autor || "").trim();
  return nome
    ? `${MARCA} ${nome}, pelo CRM`
    : `${MARCA} alguém da equipe, pelo CRM`;
};

/**
 * Tira a assinatura antes de devolver o texto para edição.
 *
 * Sem isto, editar duas vezes empilharia duas assinaturas — e na terceira, três.
 * A remoção é da ÚLTIMA linha que começa com a marca, não de qualquer ocorrência
 * no meio do texto: o cliente pode ter escrito a mesma frase no corpo.
 */
export const descricaoSemAssinatura = (
  descricao: string | null | undefined
): string => {
  const linhas = String(descricao || "").split("\n");

  while (linhas.length) {
    const ultima = linhas[linhas.length - 1].trim();
    if (ultima === "") {
      linhas.pop();
      continue;
    }
    if (ultima.startsWith(MARCA)) {
      linhas.pop();
      continue;
    }
    break;
  }

  return linhas.join("\n").trim();
};

export const descricaoComAssinatura = (
  descricao: string | null | undefined,
  autor?: string | null
): string => {
  const texto = descricaoSemAssinatura(descricao);
  const assinatura = assinaturaDoCrm(autor);
  return texto ? `${texto}\n\n${assinatura}` : assinatura;
};

export interface DadosDoCompromisso {
  titulo: string;
  inicio: string;
  fim: string;
  local?: string | null;
  descricao?: string | null;
  autor?: string | null;
  fusoHorario: string;
}

export interface EventoDoGoogle {
  summary: string;
  description: string;
  location?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
}

/**
 * Compromisso de DIA INTEIRO (previsão de entrega da O.S.): `date` sem hora,
 * e o `end` é EXCLUSIVO — o dia seguinte.
 */
export interface EventoDeDiaInteiro {
  summary: string;
  description: string;
  start: { date: string };
  end: { date: string };
}

const LIMITE_TITULO = 200;
const LIMITE_DESCRICAO = 4000;
const LIMITE_LOCAL = 300;

/**
 * Texto comprido é cortado, não recusado — o mesmo critério da observação do
 * motivo de finalização. Compromisso que não é marcado por causa do tamanho de
 * um comentário é pior do que um comentário truncado.
 */
const cortar = (texto: string, limite: number): string =>
  texto.length > limite ? `${texto.slice(0, limite - 1).trimEnd()}…` : texto;

export const montarEventoDoGoogle = ({
  titulo,
  inicio,
  fim,
  local,
  descricao,
  autor,
  fusoHorario
}: DadosDoCompromisso): EventoDoGoogle => {
  const resumo = cortar(String(titulo || "").trim(), LIMITE_TITULO);

  if (!resumo) {
    throw new AppError("O compromisso precisa de um título.", 400);
  }

  if (!String(fusoHorario || "").trim()) {
    throw new AppError(
      "Não foi possível descobrir o fuso horário da agenda. Escolha a agenda novamente em Agendamentos.",
      400
    );
  }

  const comeco = normalizarInstanteLocal(inicio, "o início");
  const termino = normalizarInstanteLocal(fim, "o término");

  // Comparação de STRING, e ela basta: os dois instantes estão no mesmo fuso e
  // no mesmo formato de largura fixa, então a ordem lexicográfica é a ordem
  // cronológica. Converter para `Date` aqui reintroduziria o fuso do servidor,
  // que é justamente o que este formato evita.
  if (termino <= comeco) {
    throw new AppError("O término precisa ser depois do início.", 400);
  }

  const evento: EventoDoGoogle = {
    summary: resumo,
    description: cortar(
      descricaoComAssinatura(descricao, autor),
      LIMITE_DESCRICAO
    ),
    start: { dateTime: comeco, timeZone: fusoHorario },
    end: { dateTime: termino, timeZone: fusoHorario }
  };

  const onde = cortar(String(local || "").trim(), LIMITE_LOCAL);
  if (onde) evento.location = onde;

  return evento;
};
