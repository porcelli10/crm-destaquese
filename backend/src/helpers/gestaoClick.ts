import { comDdiDoBrasil } from "./numeroBrasileiro";
import { ehDoTelefone, soDigitos } from "./osDoMapos";

/**
 * Regras puras da integração com o GestãoClick — o que não fala com rede.
 */

/**
 * O que mandar no filtro `telefone` da API, do mais provável ao menos.
 *
 * Medido na conta real da Rei do Celular (2026-10-15): o filtro compara os
 * DÍGITOS, então "(11)99521-9399", "(11) 99521-9399" e "11995219399" acham o
 * mesmo cliente — mas COM o 55 na frente não acha nada. Por isso vai DDD +
 * número, com e sem o 9º dígito (o cadastro pode estar de qualquer jeito).
 * Quem confirma que o achado é o lead é `ehDoCliente`.
 */
export const grafiasDoTelefone = (telefone: unknown): string[] => {
  const digitos = comDdiDoBrasil(soDigitos(telefone));
  if (!digitos.startsWith("55") || digitos.length < 12 || digitos.length > 13) {
    return [];
  }

  const ddd = digitos.slice(2, 4);
  // Nenhum DDD tem zero (11–99). O telefone falso do simulador do agente
  // ("5500…") passava e virou cliente + O.S. de verdade na Rei do Celular (23/10).
  if (!/^[1-9][1-9]$/.test(ddd)) return [];
  const local = digitos.slice(4);

  const com9 =
    local.length === 9 ? local : /^[6-9]/.test(local) ? `9${local}` : null;
  const sem9 = local.length === 9 ? local.slice(1) : local;

  return [...new Set([com9 ? `${ddd}${com9}` : null, `${ddd}${sem9}`])].filter(
    Boolean
  ) as string[];
};

/**
 * O celular para gravar no cadastro novo, no formato que a própria loja usa
 * nos cadastros dela ("(11)99521-9399").
 */
export const celularParaCadastro = (telefone: unknown): string | null => {
  const g = grafiasDoTelefone(telefone)[0];
  if (!g) return null;
  const ddd = g.slice(0, 2);
  const local = g.slice(2);
  return `(${ddd})${local.slice(0, local.length - 4)}-${local.slice(-4)}`;
};

/** Este cliente do GestãoClick é o dono deste telefone? Só dígitos contam. */
export const ehDoCliente = (cliente: any, telefone: unknown): boolean => {
  if (!cliente) return false;
  const numeros: unknown[] = [cliente.celular, cliente.telefone];
  (cliente.contatos || []).forEach((c: any) => {
    numeros.push(c?.contato?.contato);
  });
  return numeros.some(
    n => soDigitos(n).length >= 10 && ehDoTelefone(n, telefone)
  );
};

export interface OsDoGestaoClickParaOAgente {
  numero: number;
  status: string;
  equipamento: string | null;
  problema: string | null;
  aberturaEm: string | null;
  prazoEm: string | null;
  conclusaoEm: string | null;
  valorTotal: number | null;
  /** o PDF público da O.S. — para mandar ao cliente */
  link: string | null;
}

const texto = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  return s || null;
};

/**
 * A O.S. do GestãoClick no contrato da `/api/os`, montada por INCLUSÃO.
 *
 * Ficam de fora, de propósito: `observacoes_interna` (recado da equipe),
 * `valor_custo` e os custos dos itens (a margem da loja), `laudo` e `solucao`
 * (a mesma decisão do InforOS: o cliente não precisa), pagamentos, nomes de
 * vendedor e técnico, e o nome do cliente — quem pergunta já é o dono.
 */
export const osParaOAgente = (os: any): OsDoGestaoClickParaOAgente => {
  const eq = (os?.equipamentos || [])[0]?.equipamento || {};
  const equipamento =
    [eq.equipamento, eq.marca, eq.modelo]
      .map(texto)
      .filter(Boolean)
      .join(" ") || null;
  const valor = Number(os?.valor_total);

  return {
    numero: Number(os?.codigo) || Number(os?.id) || 0,
    status: texto(os?.nome_situacao) || "—",
    equipamento,
    problema: texto(eq.defeitos),
    // A conta real devolve `data_entrada`/`data_saida`; a documentação, `data`.
    aberturaEm: texto(os?.data_entrada) || texto(os?.data),
    prazoEm: texto(os?.previsao_entrega),
    // `data_saida` NÃO é conclusão: a conta real devolve sempre a data de entrada
    // (Rei do Celular 05/11: O.S. em "Motoboy Buscar Aparelho" saía "concluída" e a
    // Bia disse à cliente que o conserto tinha terminado). Quem diz se acabou é a situação.
    conclusaoEm: null,
    valorTotal: Number.isFinite(valor) ? valor : null,
    link: linkDaOs(os?.hash)
  };
};

// ---------------------------------------------------------------------------
// A O.S. completa aberta pelo agente (2026-10-23, Rei do Celular).
// ---------------------------------------------------------------------------

/** Em que situação a O.S. nasce: o cliente vem à loja, o motoboy busca, ou é garantia. */
export type TipoDaOs = "loja" | "motoboy" | "garantia";

/** De onde o cliente veio — decide o centro de custo. */
export type OrigemDaConversa = "whatsapp" | "site" | "instagram";

/**
 * As regras da O.S. da loja (`GestaoClickIntegrations.osRegras`), todas
 * opcionais: o que faltar fica como antes.
 */
export interface RegrasDaOs {
  situacoes?: Partial<Record<TipoDaOs, string>>;
  canalVendaId?: string;
  centrosCusto?: Partial<Record<OrigemDaConversa, string>>;
  produtoDeliveryId?: string;
  anexarImagens?: boolean;
  precos?: boolean;
  /** texto do Termo de Garantia impresso na O.S. (campo `termos_garantia` do GestãoClick) */
  termoGarantia?: string;
  /** avisar o cliente quando a O.S. entra numa situação (ver `avisoDeSituacaoGestaoClick`) */
  avisos?: import("./avisoDeSituacaoGestaoClick").AvisoDeSituacao[];
}

export const ehTipoDaOs = (v: unknown): v is TipoDaOs =>
  v === "loja" || v === "motoboy" || v === "garantia";

/**
 * A origem pela PRIMEIRA mensagem do cliente e pelo canal da conexão.
 *
 * O botão do site e o do Instagram abrem o WhatsApp com a frase pronta ("Vim
 * pelo site", "Vim pelo Instagram"): é ela que separa o lead do anúncio do
 * que digitou o número. A conexão do Instagram é Instagram sem precisar de frase.
 */
export const origemDaConversa = (
  primeiraMensagem: unknown,
  canal: unknown
): OrigemDaConversa => {
  const c = String(canal ?? "").toLowerCase();
  if (c === "instagram") return "instagram";
  const t = String(primeiraMensagem ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  if (/\binstagram\b|\binsta\b/.test(t)) return "instagram";
  if (/\bsite\b|\bgoogle\b|\banuncio\b/.test(t)) return "site";
  return "whatsapp";
};

/** "03/08/1980", "3-8-80"... → "1980-08-03". Data impossível vira null. */
export const dataDeNascimento = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  let d: number;
  let m: number;
  let a: number;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const br = s.match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/);
  if (iso) {
    [a, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (br) {
    [d, m, a] = [Number(br[1]), Number(br[2]), Number(br[3])];
    if (a < 100) a += a > new Date().getFullYear() % 100 ? 1900 : 2000;
  } else {
    return null;
  }
  const data = new Date(Date.UTC(a, m - 1, d));
  if (data.getUTCMonth() !== m - 1 || a < 1900 || data.getTime() > Date.now()) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/** "08673200" → "08673-200". Sem 8 dígitos, null. */
export const cepFormatado = (v: unknown): string | null => {
  const d = soDigitos(v);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : null;
};

/** Compara nome de cidade sem acento nem caixa. */
export const mesmaCidade = (a: unknown, b: unknown): boolean => {
  const n = (x: unknown) =>
    String(x ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  return !!n(a) && n(a) === n(b);
};

/**
 * Os campos que o agente pode COMPLETAR num cadastro que já existe: só os que
 * a loja deixou em branco (decisão do Fabio, 23/10). Nada que ela preencheu é
 * sobrescrito. Volta `{}` quando não há o que completar.
 */
export const camposParaCompletar = (
  existente: any,
  novos: { cpf?: string | null; data_nascimento?: string | null; endereco?: any }
): Record<string, any> => {
  const vazio = (v: unknown) => !String(v ?? "").trim();
  const r: Record<string, any> = {};
  if (novos.cpf && vazio(existente?.cpf) && vazio(existente?.cnpj)) r.cpf = novos.cpf;
  if (novos.data_nascimento && vazio(existente?.data_nascimento)) {
    r.data_nascimento = novos.data_nascimento;
  }
  if (novos.endereco && !(existente?.enderecos || []).length) {
    r.enderecos = [{ endereco: novos.endereco }];
  }
  return r;
};

/** O PDF público da O.S. (o mesmo link que o GestãoClick manda ao cliente). */
export const linkDaOs = (hash: unknown): string | null => {
  const h = String(hash ?? "").trim();
  return /^[A-Za-z0-9]{4,20}$/.test(h) ? `https://gestaoclick.com/os/${h}` : null;
};

/** Peças que levam "frontal" no nome e não são a tela (medido no catálogo real, 23/10). */
const NAO_E_A_PECA = /(^|[^a-zà-ú])(c[aâ]mera|flex|pel[ií]cula|capa|capinha|lente|tampa|carca[cç]a|aro)([^a-zà-ú]|$)/i;

const PALAVRAS_DA_PECA: Record<string, RegExp> = {
  tela: /\b(frontal|tela|display|lcd|oled|incell)\b/i,
  bateria: /\bbateria\b/i
};

/** Tira acento, caixa e o "iphone"/"samsung"/"galaxy" que o cliente às vezes cola. */
const tokensDoModelo = (modelo: unknown): string[] =>
  String(modelo ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(samsung|galaxy|motorola|xiaomi|apple|celular|aparelho)\b/g, " ")
    .split(/[^a-z0-9+]+/)
    .filter(Boolean);

/**
 * O termo que vai no filtro `nome` da API (que compara por "contém"): o token
 * mais distintivo do modelo — o que tem número ("m12", "13", "g84"). "iPhone
 * 13" busca "13" e o filtro local exige o "iphone" depois.
 */
export const termoDaBusca = (modelo: unknown): string | null => {
  const t = tokensDoModelo(modelo);
  return t.find(x => /\d/.test(x)) || t[0] || null;
};

/**
 * Dos produtos que a API devolveu, os da PEÇA pedida para ESTE modelo.
 *
 * O catálogo da Rei do Celular tem 666 "Frontal ..." e 317 "Bateria ...", com
 * grafias soltas ("Frontal  Samsung M54 incell", "bateria  a35"). Todo token
 * do modelo tem que aparecer como palavra no nome — "13" não pode casar
 * "13 Pro Max", então "pro"/"max"/"plus"/"mini"/"lite" no nome sem estarem no
 * pedido derrubam o item.
 */
export const precosDoModelo = (
  produtos: any[],
  modelo: unknown,
  peca: "tela" | "bateria"
): { id: string; nome: string; valor: number }[] => {
  const pedidos = tokensDoModelo(modelo);
  if (!pedidos.length) return [];
  const variantes = ["pro", "max", "plus", "mini", "lite", "ultra", "fe"];
  return (produtos || [])
    .filter(p => String(p?.ativo ?? "1") === "1")
    .filter(p => PALAVRAS_DA_PECA[peca].test(String(p?.nome || "")))
    .filter(p => !NAO_E_A_PECA.test(String(p?.nome || "")))
    .filter(p => {
      const nome = tokensDoModelo(p?.nome);
      if (!pedidos.every(t => nome.includes(t))) return false;
      return !variantes.some(v => nome.includes(v) && !pedidos.includes(v));
    })
    .map(p => ({ id: String(p.id), nome: String(p.nome).replace(/\s+/g, " ").trim(), valor: Number(p.valor_venda) }))
    .filter(p => Number.isFinite(p.valor) && p.valor > 0);
};
