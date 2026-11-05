/*
 * O template da NFS-e: o texto, as duas variáveis e o nome sugerido. Puro.
 *
 * As variáveis são FIXAS — {{1}} o nome do cliente, {{2}} o número da nota —
 * e não um mapeamento configurável como o da O.S.: a mensagem da nota diz
 * sempre a mesma coisa, e uma ordem trocada mandaria o número no lugar do
 * nome sem erro nenhum.
 */

export const NOME_SUGERIDO_DA_NOTA = "nota_fiscal_servico";

export const CORPO_DA_NOTA =
  "Olá, {{1}}! Segue em anexo a nota fiscal de serviço nº {{2}}. Qualquer dúvida, é só responder esta mensagem.";

export const EXEMPLOS_DA_NOTA = ["Maria Souza", "123"];

/** O nome que a Meta aceita: minúsculas, números e sublinhado. */
export const normalizarNomeDeTemplate = (valor: any): string =>
  String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 512);

/** Os valores de {{1}} e {{2}}, e quais ficaram vazios. */
export const variaveisDaNota = (
  cliente: string | null | undefined,
  numeroNfse: string | null | undefined
): { variaveis: Record<string, string>; vazias: string[] } => {
  const nome = String(cliente ?? "").trim();
  const numero = String(numeroNfse ?? "").trim();
  const vazias: string[] = [];
  if (!nome) vazias.push("nome do cliente");
  if (!numero) vazias.push("número da nota");
  return { variaveis: { "1": nome, "2": numero }, vazias };
};
