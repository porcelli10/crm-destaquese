/**
 * As regras da ficha do cliente, sem banco e sem rede (testáveis).
 *
 * A ficha é a segunda memória: campos que o agente de IA e a equipe dividem,
 * cada linha com um dono (ver o model `ContactAgentField`).
 */

/**
 * A lista sugerida, criada de uma vez pelo botão "Usar campos sugeridos".
 *
 * Existe pelo mesmo motivo dos modelos de pipeline do Kanban e dos motivos de
 * finalização: sem ela, cada cliente novo digitaria as mesmas seis frases à
 * mão. Não é fixa no código porque o vocabulário muda com o ramo — uma
 * assistência guarda "Aparelho/modelo", uma distribuidora guarda "CNPJ".
 */
// "Nome" saiu da lista em 2026-08-26 (decisão do Fábio): o nome do cliente
// vive no CAMPO NOME DO CONTATO — o agente de IA o espelha por
// POST /api/contacts/nome — e mantê-lo também na ficha criava duas fontes que
// divergiam ("Dados do contato: 5551..." vs "Ficha: Nome = Carlos").
export const CAMPOS_SUGERIDOS = [
  "Endereço",
  "Aparelho/modelo",
  "Interesse",
  "Forma de pagamento",
  "Observação da equipe",
  // Os quatro que a O.S. automática lê (2026-09-18). Sem eles na ficha o
  // agente não tem onde gravar marca e defeito, e a O.S. nasce só com o
  // "Aparelho/modelo" — ver `ServiceOrderServices/camposDaOsPelaFicha`.
  "Tipo de equipamento",
  "Marca",
  "Modelo",
  "Problema relatado"
];

/** Teto do valor de um campo. Ver `normalizarValorDeCampo`. */
export const TAMANHO_MAXIMO_DO_VALOR = 2000;

/**
 * A chave usada para dizer que dois campos são o MESMO.
 *
 * Maiúscula e espaço não contam; **acento conta** — a mesma régua do modelo de
 * Kanban, e pelo mesmo motivo: "Endereco" e "Endereço" são duas coisas
 * diferentes na tela, e tratá-las como iguais faria o agente escrever num campo
 * que o usuário não está vendo.
 */
export const chaveDeCampo = (nome: string): string =>
  String(nome ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

/** O nome como ele é GRAVADO: sem espaço sobrando, sem espaço duplicado. */
export const normalizarNomeDeCampo = (nome: string): string =>
  String(nome ?? "")
    .trim()
    .replace(/\s+/g, " ");

/**
 * O valor como ele é gravado.
 *
 * A quebra de linha é PRESERVADA — um endereço com complemento tem duas linhas,
 * e achatá-lo aqui perderia informação que a pessoa digitou de propósito. (É o
 * oposto de `normalizarValorDeVariavel` do template: lá a Meta recusa o
 * parâmetro com quebra de linha; aqui ninguém recusa nada.)
 *
 * Valor comprido é CORTADO, nunca recusado: campo perdido por causa de um teto
 * é pior do que um endereço truncado, e quem digita não tem como adivinhar o
 * limite. Mesma régua da observação de finalização.
 */
export const normalizarValorDeCampo = (valor: unknown): string => {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  return texto.trim().slice(0, TAMANHO_MAXIMO_DO_VALOR);
};

/**
 * Lê a lista de campos da empresa a partir do que está gravado em
 * `Settings.agentFieldList`. Ausente ou ilegível = os sugeridos.
 *
 * Ilegível cai no padrão em vez de lançar: um JSON estragado no Settings
 * deixaria a gaveta do atendimento sem ficha nenhuma, e o sintoma ("sumiu a
 * ficha de todo mundo") não apontaria para a configuração.
 */
export const lerListaDeCampos = (bruto?: string | null): string[] => {
  if (!bruto || !bruto.trim()) return [...CAMPOS_SUGERIDOS];
  try {
    const lista = JSON.parse(bruto);
    if (!Array.isArray(lista)) return [...CAMPOS_SUGERIDOS];
    return normalizarListaDeCampos(lista);
  } catch {
    return [...CAMPOS_SUGERIDOS];
  }
};

/**
 * Limpa uma lista de campos vinda da tela: tira vazios, normaliza e remove
 * repetidos (pela `chaveDeCampo`, então "endereço" e "Endereço" não convivem).
 * A ORDEM é preservada — é a ordem em que a ficha aparece na gaveta.
 */
export const normalizarListaDeCampos = (lista: unknown[]): string[] => {
  const vistos = new Set<string>();
  const saida: string[] = [];
  for (const item of lista) {
    const nome = normalizarNomeDeCampo(typeof item === "string" ? item : "");
    if (!nome) continue;
    const chave = chaveDeCampo(nome);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(nome);
  }
  return saida;
};

export interface CampoDaFicha {
  name: string;
  value: string;
}

export interface TriagemDeCampos {
  /** Campos que existem na lista da empresa — o nome volta com a grafia DELA. */
  aceitos: CampoDaFicha[];
  /** Nomes que o agente mandou e a empresa não tem cadastrados. */
  ignorados: string[];
}

/**
 * Aceita do agente APENAS os campos que a empresa cadastrou.
 *
 * Sem esta triagem o modelo inventa meia dúzia de nomes para a mesma coisa
 * ("endereço", "endereco de entrega", "onde mora") e a ficha vira lixo que
 * ninguém consegue ler nem filtrar. O que não couber na lista o agente continua
 * guardando na memória livre dele, que não foi tocada.
 *
 * O nome gravado é o da LISTA, não o que o agente mandou: assim a gaveta mostra
 * "Endereço" mesmo quando ele escreveu "endereco", e o `pinned` de um campo
 * continua casando com ele depois.
 */
export const triarCamposDoAgente = (
  entrada: Record<string, unknown> | CampoDaFicha[],
  lista: string[]
): TriagemDeCampos => {
  const porChave = new Map<string, string>();
  for (const nome of lista) porChave.set(chaveDeCampo(nome), nome);

  const pares: Array<[string, unknown]> = Array.isArray(entrada)
    ? entrada.map(c => [c?.name, c?.value] as [string, unknown])
    : Object.entries(entrada || {});

  const aceitos: CampoDaFicha[] = [];
  const ignorados: string[] = [];
  const jaAceitos = new Set<string>();

  for (const [nomeBruto, valorBruto] of pares) {
    const nome = normalizarNomeDeCampo(nomeBruto as string);
    if (!nome) continue;
    const chave = chaveDeCampo(nome);
    const oficial = porChave.get(chave);
    if (!oficial) {
      ignorados.push(nome);
      continue;
    }
    // O mesmo campo repetido no corpo: vale o primeiro. Aceitar os dois faria
    // o resultado depender da ordem das chaves de um objeto JSON.
    if (jaAceitos.has(chave)) continue;
    jaAceitos.add(chave);
    aceitos.push({ name: oficial, value: normalizarValorDeCampo(valorBruto) });
  }

  return { aceitos, ignorados };
};

export interface LinhaDaFicha {
  name: string;
  value: string;
  pinned: boolean;
}

/**
 * A ficha na ORDEM da lista da empresa, com os campos vazios inclusos — é essa
 * a forma que a gaveta desenha e que vai ao agente.
 *
 * Campo que a empresa tirou da lista mas ainda tem valor gravado vai para o
 * FIM, nunca some: apagá-lo da vista destruiria o que uma pessoa digitou por
 * causa de uma edição na configuração, e sem aviso nenhum.
 */
export const montarFicha = (
  lista: string[],
  gravados: LinhaDaFicha[]
): LinhaDaFicha[] => {
  const porChave = new Map<string, LinhaDaFicha>();
  for (const linha of gravados) porChave.set(chaveDeCampo(linha.name), linha);

  const saida: LinhaDaFicha[] = [];
  const usados = new Set<string>();

  for (const nome of lista) {
    const chave = chaveDeCampo(nome);
    usados.add(chave);
    const gravado = porChave.get(chave);
    saida.push({
      name: nome,
      value: gravado?.value || "",
      pinned: Boolean(gravado?.pinned)
    });
  }

  for (const linha of gravados) {
    if (usados.has(chaveDeCampo(linha.name))) continue;
    saida.push({ ...linha, value: linha.value || "" });
  }

  return saida;
};

/**
 * O bloco que o agente lê. Só os campos COM valor — mandar "Endereço: " vazio
 * ensinaria o modelo que a informação existe e está em branco, quando o certo é
 * ele perguntar.
 */
export const fichaParaOAgente = (
  ficha: LinhaDaFicha[]
): Array<{ campo: string; valor: string; travado: boolean }> =>
  ficha
    .filter(l => (l.value || "").trim())
    .map(l => ({ campo: l.name, valor: l.value.trim(), travado: l.pinned }));
