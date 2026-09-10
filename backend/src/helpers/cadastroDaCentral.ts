import { comDdiDoBrasil, ehEmailValido } from "./numeroBrasileiro";

/**
 * As regras para levar a **Central de Cadastros** do cliente para a ficha do
 * CRM, sem banco e sem rede.
 *
 * A origem é a "Listagem de Pessoas" que o sistema de cadastros da loja emite —
 * um relatório de colunas, exportado em PDF. Quem transforma o PDF em JSON é um
 * script de extração avulso (a mesma divisão do catálogo importado de PDF da
 * Tupã: o que é específico daquele arquivo fica fora do repositório, e o que o
 * CRM decide fica aqui, com teste).
 *
 * ## O relatório CORTA valores na largura da coluna
 *
 * Medido no arquivo da FortMaxx (199 registros): **59 dos 172 CEPs** vêm
 * incompletos (`CEP: 65.066-8` no lugar de `65.066-810`) e **9 telefones**
 * também. Não é falha da extração — o `pdftotext -layout` devolve o mesmo, e é
 * o próprio PDF que trunca.
 *
 * Nada aqui COMPLETA um valor cortado. Telefone truncado é descartado, e é a
 * decisão mais importante deste arquivo: um número com um dígito faltando não
 * "falha" — ele acha **outro contato**, e a ficha de um cliente iria para
 * outro. Mesma razão pela qual o envio da O.S. recusa número abaixo de 12
 * dígitos em vez de adivinhar o DDD.
 */

/** Um registro do relatório, já com as colunas separadas. */
export interface RegistroDaCentral {
  /** O código do cliente no sistema de cadastros. */
  cod: string;
  /** As linhas da coluna de nome: razão social e nome fantasia, quebradas. */
  nomes: string[];
  /** CNPJ ou CPF, com a formatação da origem. */
  documento: string;
  /** A coluna de contatos inteira, com os telefones já emendados. */
  contatosBrutos: string;
  /** A coluna de endereço inteira. */
  enderecoBruto: string;
  /** A coluna de e-mail inteira — pode vir com espaço no meio. */
  emailBruto: string;
  /** dd/mm/aaaa. */
  dataCadastro: string;
}

export interface TelefoneDoCadastro {
  /** Como está escrito no relatório. */
  texto: string;
  /** Só dígitos, com o DDI 55. Vazio quando não dá nem para procurar. */
  numero: string;
  /** Dá para CRIAR contato com ele: o formato fecha e nada foi cortado. */
  usavel: boolean;
  /**
   * Dez dígitos escritos no espaçamento de celular (`(98) 8 2996-104`). Serve
   * para PROCURAR contato, nunca para criar — ver `telefonesParaProcurar`.
   */
  ambiguo: boolean;
}

/**
 * Os nomes dos campos gravados na ficha.
 *
 * "Endereço" e "CNPJ" **já são campos cadastrados** na empresa que motivou isto
 * — não são criados aqui. Os outros dois entram na lista dela, senão apareceriam
 * no fim da ficha sem lugar próprio (o `ShowFichaService` mostra valor gravado
 * fora da lista, mas a ordem da gaveta é a da lista).
 *
 * O documento vai para "CNPJ" mesmo quando é CPF: é o campo que a empresa já
 * tem, e criar um segundo campo faria a mesma informação morar em dois lugares
 * — 40 dos 199 registros são CPF.
 */
export const CAMPO_ENDERECO = "Endereço";
export const CAMPO_DOCUMENTO = "CNPJ";
export const CAMPO_CODIGO = "Código no cadastro";
export const CAMPO_DATA_CADASTRO = "Data de cadastro";

/**
 * O relatório imprime telefone em dois formatos, e é o formato que diz quantos
 * dígitos ele deveria ter:
 *
 * | escrito              | dígitos |
 * |----------------------|---------|
 * | `(98) 9 8719-3786`   | 11      |
 * | `(98) 3303-4760`     | 10      |
 *
 * Sem essa conta, `(98) 8 6041-696` passaria por completo: são 10 dígitos, o
 * tamanho de um fixo válido — mas o espaço depois do primeiro dígito diz que
 * era um celular de 11, e faltou um. Contar dígitos sozinho aceita o truncado.
 */
const PADRAO_DE_TELEFONE = /\(\d{2}\)\s*\d?\s*\d{4,5}-?\d{0,4}/g;
const ehFormatoDeCelular = (texto: string): boolean =>
  /\(\d{2}\)\s*\d\s+\d{4}-/.test(texto);

/**
 * O DDD tem de existir de verdade. O relatório traz `(00) 4004-0104` (o 0800 de
 * um banco) e `(0000)0000-0000` — com o DDI 55 na frente, os dois viram números
 * que não são de ninguém.
 */
const ehDddDeVerdade = (digitos: string): boolean => {
  const ddd = Number(digitos.slice(0, 2));
  return ddd >= 11 && ddd <= 99;
};

/**
 * Os telefones de um registro, na ordem em que o relatório os imprime.
 *
 * Repetido é devolvido uma vez só: o mesmo número aparece duas vezes em alguns
 * cadastros, e gravar a ficha duas vezes no mesmo contato não muda nada mas
 * suja a contagem do relatório da importação.
 */
export const telefonesDoCadastro = (
  bruto?: string | null
): TelefoneDoCadastro[] => {
  const texto0 = String(bruto ?? "");
  const achados = texto0.match(PADRAO_DE_TELEFONE) || [];
  const vistos = new Set<string>();
  const saida: TelefoneDoCadastro[] = [];

  const acrescentar = (
    texto: string,
    digitos: string,
    usavel: boolean,
    ambiguo = false
  ) => {
    const numero = usavel || ambiguo ? comDdiDoBrasil(digitos) : "";
    if (numero) {
      if (vistos.has(numero)) return;
      vistos.add(numero);
    }
    saida.push({ texto: texto.trim(), numero, usavel, ambiguo });
  };

  for (const texto of achados) {
    const digitos = texto.replace(/\D/g, "");
    const celular = ehFormatoDeCelular(texto);
    const dddOk = ehDddDeVerdade(digitos);
    /*
     * Dez dígitos no espaçamento de celular é AMBÍGUO, não lixo.
     *
     * O relatório escreve `(98) 8 2996-104` para um número que existe e está
     * completo — conferido: é o contato 57369 "Carmem Lúcia", `559882996104`, e
     * o nome do cadastro ("Carmem Lucia Lopes") confirma. Ou seja, o
     * espaçamento não distingue com segurança um fixo de 10 de um celular de 11
     * que perdeu um dígito.
     *
     * Então nem descartar nem confiar: ele serve para PROCURAR contato — se
     * casar, o próprio CRM é a testemunha de que o número existe — e nunca para
     * criar um. Mesma régua do sufixo ambíguo na fusão de contatos: mais de uma
     * leitura possível, ninguém decide sozinho.
     */
    if (celular && digitos.length === 10 && dddOk) {
      acrescentar(texto, digitos, false, true);
      continue;
    }
    const esperado = celular ? 11 : 10;
    acrescentar(texto, digitos, digitos.length === esperado && dddOk);
  }

  /*
   * Parte dos cadastros guarda um SEGUNDO telefone sem formatação nenhuma, e ele
   * vem colado no primeiro: `"(98) 8528-325398982611000"` são dois números.
   * Medido no arquivo da FortMaxx: 9 registros assim, 8 com número válido — e um
   * deles (cod 1619) tinha SÓ esse, então exigir os parênteses o deixava de fora
   * inteiro e outros dois cadastros não alcançavam um contato que já existia.
   *
   * A sobra só vale como telefone com **exatamente** 10 ou 11 dígitos e DDD de
   * verdade. É o que separa um número de uma cauda: o segundo pedaço de um
   * telefone quebrado tem 3 ou 4 dígitos, e um trecho de 8 (33321001, sem DDD)
   * não dá para discar.
   */
  const sobra = texto0.replace(PADRAO_DE_TELEFONE, "|");
  for (const corrida of sobra.match(/\d+/g) || []) {
    if (corrida.length !== 10 && corrida.length !== 11) continue;
    if (!ehDddDeVerdade(corrida)) continue;
    acrescentar(corrida, corrida, true);
  }

  return saida;
};

/**
 * Os números com que dá para **criar** contato: o formato fecha e nada foi
 * cortado. Criar com número incompleto seria inventar uma pessoa.
 */
export const telefonesUsaveis = (r: RegistroDaCentral): string[] =>
  telefonesDoCadastro(r.contatosBrutos)
    .filter(t => t.usavel)
    .map(t => t.numero);

/**
 * Os números com que dá para **procurar** contato — os usáveis mais os
 * ambíguos. Achar um contato com aquele número é a prova de que ele existe;
 * não achar não prova nada, e é por isso que os ambíguos não criam.
 */
export const telefonesParaProcurar = (r: RegistroDaCentral): string[] =>
  telefonesDoCadastro(r.contatosBrutos)
    .filter(t => t.numero)
    .map(t => t.numero);

/**
 * O nome do cliente: razão social e nome fantasia, na ordem do relatório.
 *
 * As duas coisas vêm quebradas em até cinco linhas e **não há como separá-las**
 * — a razão social pode ocupar três linhas e a fantasia começar na quarta, sem
 * marca nenhuma dizendo onde uma acaba. Juntar as duas devolve um nome que a
 * equipe reconhece ("A A MATOS LTDA LOJAS TORRES CONSTRUÇÕES"), e é o melhor
 * que este arquivo permite.
 *
 * Serve para NOMEAR contato que ainda não existe. Contato que já existe nunca é
 * renomeado por aqui — o nome tem uma casa só, o campo Nome do contato, e nome
 * posto por atendente não é sobrescrito.
 */
export const nomeDoCadastro = (r: RegistroDaCentral): string =>
  (r.nomes || [])
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * O endereço, ou vazio.
 *
 * Cadastro sem endereço não vem em branco: o relatório imprime o **gabarito**
 * (`, -/ CEP:`), porque ele monta a linha com as vírgulas e as barras fixas. Sem
 * reconhecer isso, dois registros ganhariam um endereço que é só pontuação.
 *
 * O CEP cortado FICA como está. Ele é a parte menos usada do endereço, a rua e o
 * bairro continuam corretos, e completar um CEP por proximidade inventaria uma
 * localização.
 */
export const enderecoDoCadastro = (r: RegistroDaCentral): string => {
  const texto = String(r.enderecoBruto ?? "")
    .replace(/\s+/g, " ")
    .trim();
  // sem uma letra, é gabarito: ", -/ CEP:" e variações
  if (!/\p{L}{3}/u.test(texto.replace(/CEP:?/gi, ""))) return "";
  return texto;
};

/**
 * O e-mail, ou vazio.
 *
 * **O espaço no meio é da COLUNA, não do endereço.** Quando o e-mail não cabe na
 * largura, o relatório o quebra em duas linhas, e emendá-las deixa um espaço no
 * meio: `albertodejesus...@  gmail.com`. Descartar por causa disso perderia
 * e-mail válido, então todo espaço em branco sai antes de validar.
 *
 * O que não passa na validação é descartado, e há motivo: o campo é livre na
 * origem e traz "NAO POSSUI", "não tem" e `mabrepresentacoes@gmail` (sem TLD).
 */
export const emailDoCadastro = (r: RegistroDaCentral): string => {
  const limpo = String(r.emailBruto ?? "").replace(/\s+/g, "");
  return ehEmailValido(limpo) ? limpo : "";
};

export interface CampoDaFicha {
  name: string;
  value: string;
}

/**
 * Os campos que a ficha recebe. Campo sem valor não entra — mandá-lo vazio
 * APAGARIA o que já estivesse gravado ali (é assim que o painel devolve um
 * campo ao agente), e o cadastro incompleto de um cliente não pode apagar o que
 * a equipe descobriu na conversa.
 */
export const camposDaFicha = (r: RegistroDaCentral): CampoDaFicha[] => {
  const campos: CampoDaFicha[] = [
    { name: CAMPO_ENDERECO, value: enderecoDoCadastro(r) },
    { name: CAMPO_DOCUMENTO, value: String(r.documento ?? "").trim() },
    { name: CAMPO_CODIGO, value: String(r.cod ?? "").trim() },
    { name: CAMPO_DATA_CADASTRO, value: String(r.dataCadastro ?? "").trim() }
  ];
  return campos.filter(c => c.value);
};

export interface ParDeCadastro {
  cod: string;
  contactId: number;
}

export interface Reparticao {
  aplicar: ParDeCadastro[];
  /** Contato disputado por cadastros que NÃO são o mesmo cliente. */
  conflitos: { contactId: number; cods: string[] }[];
  /** Disputa resolvida: era o mesmo cliente cadastrado duas vezes. */
  resolvidos: { contactId: number; cods: string[]; escolhido: string }[];
}

export interface OpcoesDeConflito {
  /** O registro de cada cod, para saber se os disputantes são o mesmo cliente. */
  registros?: Map<string, RegistroDaCentral>;
  /** `cod:contactId` que JÁ tem ficha gravada — vence o desempate. */
  jaGravados?: Set<string>;
}

/** `dd/mm/aaaa` numa chave comparável (`aaaammdd`). Ilegível vira 0. */
const chaveDaData = (data?: string): number => {
  const m = String(data ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? Number(`${m[3]}${m[2]}${m[1]}`) : 0;
};

const soDigitos = (t?: string): string => String(t ?? "").replace(/\D/g, "");

/**
 * Dois cadastros são o mesmo cliente?
 *
 * **Documento igual OU nome igual.** Não é frouxo: os dois lados dividem o mesmo
 * telefone, então a pergunta não é "quem são estas duas empresas no mundo" — é
 * "estas duas linhas do cadastro descrevem quem atende neste número".
 *
 * Os cinco casos reais da FortMaxx caem todos aqui, e mostram por que UM
 * critério não bastaria: 738/776 e 1588/1589 têm o mesmo documento com nome
 * fantasia diferente ("MINI MIX" e "CARLOS CONSTRUÇÕES"), enquanto 867/927 e
 * 1277/1366 têm o mesmo nome com documentos diferentes (dois CPFs, e um CNPJ
 * com um CPF da mesma pessoa).
 */
export const mesmoCliente = (
  a?: RegistroDaCentral,
  b?: RegistroDaCentral
): boolean => {
  if (!a || !b) return false;
  const da = soDigitos(a.documento);
  const db = soDigitos(b.documento);
  if (da && da === db) return true;
  const na = nomeDoCadastro(a);
  const nb = nomeDoCadastro(b);
  return !!na && na === nb;
};

/**
 * Separa o que pode ser gravado do que é ambíguo.
 *
 * **Um cadastro que casa com VÁRIOS contatos grava em todos.** É a mesma loja
 * com dois números (o fixo e o celular), e o endereço e o CNPJ são os mesmos
 * para os dois.
 *
 * **Um contato disputado por VÁRIOS cadastros não recebe nada**, e os dois vão
 * para o relatório. São dois CNPJs diferentes apontando para o mesmo WhatsApp —
 * o número do contador, o celular do dono que atende por duas empresas. Gravar
 * faria o último vencer em silêncio, e ninguém descobriria que a ficha daquele
 * contato descreve outra empresa. Mesma régua do sufixo ambíguo na fusão de
 * contatos: mais de um candidato, ninguém decide sozinho.
 */
export const separarConflitos = (
  pares: ParDeCadastro[],
  opcoes: OpcoesDeConflito = {}
): Reparticao => {
  const { registros, jaGravados } = opcoes;

  const porContato = new Map<number, Set<string>>();
  for (const p of pares) {
    if (!porContato.has(p.contactId)) porContato.set(p.contactId, new Set());
    porContato.get(p.contactId)!.add(p.cod);
  }

  const conflitos: Reparticao["conflitos"] = [];
  const resolvidos: Reparticao["resolvidos"] = [];
  /** contactId -> o único cod que pode escrever nele. */
  const escolhido = new Map<number, string>();

  for (const [contactId, conjunto] of porContato) {
    if (conjunto.size <= 1) continue;
    const cods = [...conjunto].sort();

    const todosOMesmo =
      !!registros &&
      cods.every(c => mesmoCliente(registros.get(cods[0]), registros.get(c)));

    if (!todosOMesmo) {
      conflitos.push({ contactId, cods });
      continue;
    }

    /*
     * Mesmo cliente cadastrado duas vezes: escolher UM é a resposta certa, e a
     * ordem do desempate não é indiferente.
     *
     * 1. O que JÁ está gravado vence — trocar a ficha de lugar mexeria numa
     *    linha correta só para deixar outro código nela.
     * 2. Senão, a data de cadastro mais RECENTE: é a versão atual do cadastro, e
     *    nos casos reais ela é a que traz o dado corrigido ("TRAVESSAA" virou
     *    "TRAVESSA", o número "1" virou "01").
     * 3. Empate de data (acontece: 1588 e 1589 são do mesmo dia) cai no maior
     *    código, só para o resultado não depender da ordem do arquivo.
     */
    const vencedor = [...cods].sort((a, b) => {
      const ga = jaGravados?.has(`${a}:${contactId}`) ? 1 : 0;
      const gb = jaGravados?.has(`${b}:${contactId}`) ? 1 : 0;
      if (ga !== gb) return gb - ga;
      const da = chaveDaData(registros!.get(a)?.dataCadastro);
      const db = chaveDaData(registros!.get(b)?.dataCadastro);
      if (da !== db) return db - da;
      return Number(b) - Number(a);
    })[0];

    escolhido.set(contactId, vencedor);
    resolvidos.push({ contactId, cods, escolhido: vencedor });
  }

  const disputados = new Set(conflitos.map(c => c.contactId));
  const vistos = new Set<string>();
  const aplicar = pares.filter(p => {
    if (disputados.has(p.contactId)) return false;
    const eleito = escolhido.get(p.contactId);
    if (eleito && eleito !== p.cod) return false;
    const chave = `${p.cod}:${p.contactId}`;
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });

  return { aplicar, conflitos, resolvidos };
};
