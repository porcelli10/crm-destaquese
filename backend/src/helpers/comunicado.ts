/*
 * Regras puras dos comunicados do sistema (novidades do CRM mostradas aos
 * clientes numa janela ao abrir o painel). Quem fala com o banco é
 * services/AnnouncementService/ComunicadoService.ts.
 */

// A empresa dona do CRM: é nela que os comunicados nascem e são aprovados.
export const EMPRESA_ADMINISTRADORA = 1;

export const SITUACOES = ["pendente", "aprovado", "recusado", "arquivado"] as const;
export type SituacaoDoComunicado = typeof SITUACOES[number];

export const LIMITES = { titulo: 120, texto: 4000, ctaLabel: 40, ctaUrl: 500 };

// Janela que um comunicado aprovado continua aparecendo para quem ainda não
// viu. Sem isso, um usuário novo abriria o painel com um ano de novidades.
export const DIAS_EM_EXIBICAO = 30;
export const MAXIMO_NA_JANELA = 5;

export interface UsuarioDoComunicado {
  companyId: number;
  profile: string;
  super?: boolean;
}

export interface DadosDoComunicado {
  title: string;
  text: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
  companyIds: number[] | null;
  onlyAdmins: boolean;
}

// Quem aprova, cria e edita: super-admin ou admin da Empresa 1.
export const podeGerenciarComunicados = (u: UsuarioDoComunicado): boolean =>
  Boolean(u.super) ||
  (Number(u.companyId) === EMPRESA_ADMINISTRADORA && u.profile === "admin");

const texto = (v: unknown): string =>
  typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "";

/*
 * Link do botão: rota do painel ("/kanban") ou endereço http(s). Qualquer
 * outra coisa (javascript:, data:) é recusada — o comunicado vai para a tela
 * de todos os clientes.
 */
export const ctaUrlValida = (url: string): boolean => {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

export const lerCompanyIds = (valor: unknown): number[] | null => {
  if (valor === null || valor === undefined || valor === "") return null;
  let lista: unknown = valor;
  if (typeof valor === "string") {
    try {
      lista = JSON.parse(valor);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(lista)) return null;
  const ids = Array.from(
    new Set(lista.map(Number).filter(n => Number.isInteger(n) && n > 0))
  );
  return ids.length ? ids : null;
};

/*
 * Confere e normaliza o corpo de criar/editar. Devolve TODOS os erros de uma
 * vez, senão a pessoa salva quatro vezes para achar os quatro.
 */
export const normalizarComunicado = (
  corpo: any
): { dados?: DadosDoComunicado; erros: string[] } => {
  const erros: string[] = [];
  const title = texto(corpo?.title);
  const text = texto(corpo?.text);
  const ctaLabel = texto(corpo?.ctaLabel) || null;
  const ctaUrl = texto(corpo?.ctaUrl) || null;

  if (!title) erros.push("Informe o título.");
  if (title.length > LIMITES.titulo)
    erros.push(`O título passa de ${LIMITES.titulo} caracteres.`);
  if (!text) erros.push("Escreva o texto do comunicado.");
  if (text.length > LIMITES.texto)
    erros.push(`O texto passa de ${LIMITES.texto} caracteres.`);
  if (ctaLabel && ctaLabel.length > LIMITES.ctaLabel)
    erros.push(`O texto do botão passa de ${LIMITES.ctaLabel} caracteres.`);
  if (ctaLabel && !ctaUrl) erros.push("O botão precisa de um link.");
  if (ctaUrl && !ctaLabel) erros.push("O link precisa do texto do botão.");
  if (ctaUrl && (ctaUrl.length > LIMITES.ctaUrl || !ctaUrlValida(ctaUrl)))
    erros.push('Link do botão inválido: use uma tela do painel ("/kanban") ou um endereço https://.');

  if (erros.length) return { erros };
  return {
    erros,
    dados: {
      title,
      text,
      ctaLabel,
      ctaUrl,
      companyIds: lerCompanyIds(corpo?.companyIds),
      onlyAdmins: corpo?.onlyAdmins === true || corpo?.onlyAdmins === "true"
    }
  };
};

// O comunicado é para este usuário? (público e perfil; o "já viu" é do banco)
export const alcancaUsuario = (
  c: { companyIds: string | null; onlyAdmins: boolean },
  u: UsuarioDoComunicado
): boolean => {
  if (c.onlyAdmins && u.profile !== "admin") return false;
  const ids = lerCompanyIds(c.companyIds);
  if (ids && !ids.includes(Number(u.companyId))) return false;
  return true;
};
