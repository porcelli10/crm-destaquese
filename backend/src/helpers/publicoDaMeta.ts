import crypto from "crypto";

/**
 * Preparar um lead para entrar num público personalizado da Meta.
 *
 * ## O dado NUNCA sai daqui em claro
 *
 * A Meta exige — e os Termos de Públicos Personalizados obrigam — que telefone,
 * e-mail e nome sejam enviados como **SHA-256 em hexadecimal minúsculo**. Não é
 * detalhe de implementação: mandar em claro é violação do contrato, e é o tipo
 * de erro que funciona (a API aceita) e só aparece numa auditoria.
 *
 * ## A normalização vem ANTES do hash, e é onde o reflexo natural erra
 *
 * Hash de texto não normalizado não casa com nada: `"(11) 91565-6962"` e
 * `"5511915656962"` são a mesma pessoa e dois hashes diferentes. A Meta
 * normaliza a base dela do lado de lá com estas mesmas regras — se as duas
 * pontas não fizerem igual, o público simplesmente sai vazio, sem erro nenhum
 * para explicar por quê.
 */

/** Só dígitos, com DDI, sem `+` e sem zero à esquerda. */
export const telefoneParaMeta = (valor: string | null | undefined): string => {
  const digitos = String(valor ?? "").replace(/\D/g, "").replace(/^0+/, "");
  // Abaixo disso não é telefone alcançável: hash de lixo só suja o público.
  return digitos.length >= 10 ? digitos : "";
};

export const emailParaMeta = (valor: string | null | undefined): string => {
  const limpo = String(valor ?? "").trim().toLowerCase();
  // Sem validação pesada de propósito: o que precisa é ser o mesmo texto dos
  // dois lados. O que não parece e-mail nenhum vira vazio.
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpo) ? limpo : "";
};

/**
 * Nome, minúsculo e sem pontuação.
 *
 * **O acento FICA.** A doc da Meta pede minúsculas sem pontuação, com os
 * caracteres especiais em UTF-8 — ela não manda tirar acento, e tirar de um
 * lado só é justamente o que faz o hash não casar. "José" continua "josé".
 */
export const nomeParaMeta = (valor: string | null | undefined): string =>
  String(valor ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "")
    .trim();

/** SHA-256 hex minúsculo. Vazio continua vazio — ver abaixo. */
export const hashDaMeta = (valor: string): string =>
  valor ? crypto.createHash("sha256").update(valor, "utf8").digest("hex") : "";

export interface LeadParaPublico {
  phone?: string | null;
  email?: string | null;
  name?: string | null;
  /** ISO de 2 letras. Só entra quando se sabe — ver `PAIS_PADRAO`. */
  country?: string | null;
}

/** A ordem do `schema` e a das colunas de `data` têm de ser a MESMA. */
export const SCHEMA = ["PHONE", "EMAIL", "FN", "LN", "COUNTRY"] as const;

/**
 * Quebra o nome em primeiro e último.
 *
 * Nome de uma palavra só devolve sobrenome VAZIO em vez de repetir o primeiro:
 * repetir inventaria um dado que a pessoa não deu, e um `ln` errado derruba o
 * casamento em vez de ajudar.
 */
export const partesDoNome = (
  nome: string | null | undefined
): { fn: string; ln: string } => {
  const partes = String(nome ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!partes.length) return { fn: "", ln: "" };
  if (partes.length === 1) return { fn: nomeParaMeta(partes[0]), ln: "" };

  return {
    fn: nomeParaMeta(partes[0]),
    ln: nomeParaMeta(partes[partes.length - 1])
  };
};

/**
 * Uma linha de `data`, na ordem do `SCHEMA`.
 *
 * **Campo que não se tem vai como string VAZIA, nunca hasheado.** O hash de ""
 * é uma constante (`e3b0c442...`), igual para todo mundo — mandá-lo faria
 * milhares de leads compartilharem o mesmo "e-mail", e a Meta trataria isso
 * como dado de verdade.
 */
export const linhaDoLead = (lead: LeadParaPublico): string[] => {
  const { fn, ln } = partesDoNome(lead.name);

  return [
    hashDaMeta(telefoneParaMeta(lead.phone)),
    hashDaMeta(emailParaMeta(lead.email)),
    hashDaMeta(fn),
    hashDaMeta(ln),
    hashDaMeta(String(lead.country ?? "").trim().toLowerCase())
  ];
};

/**
 * O lead só vale se tiver ao menos um identificador FORTE — telefone ou
 * e-mail. Nome sozinho não identifica ninguém, e uma lista de nomes soltos
 * casaria com pessoas erradas em vez de com o lead.
 */
export const leadEhEnviavel = (lead: LeadParaPublico): boolean =>
  Boolean(telefoneParaMeta(lead.phone) || emailParaMeta(lead.email));

/**
 * O payload do `POST /{audience_id}/users`.
 *
 * Leads sem identificador forte são descartados aqui, e não por quem chama:
 * a regra de "o que serve para casar" mora junto da que normaliza.
 */
export const montarPayloadDeUsuarios = (
  leads: LeadParaPublico[]
): { schema: string[]; data: string[][] } => ({
  schema: [...SCHEMA],
  data: leads.filter(leadEhEnviavel).map(linhaDoLead)
});
