/**
 * A prévia de uma linha para a mensagem que compartilha um CONTATO.
 *
 * ## Por que existe uma versão no backend, se o frontend já lê esse payload
 *
 * Porque o Painel "Ao vivo" corta o corpo em **120 caracteres no servidor**
 * (`PainelAoVivoService.previaDaMensagem`) — e é a única tela em que a prévia
 * chega ao navegador já truncada. Um payload de contatos cortado no meio não é
 * JSON válido: o parser do frontend recusa, cai no texto, e o card mostraria
 * meio JSON com reticências.
 *
 * Nas outras telas (conversa, lista de atendimentos, Kanban) o corpo chega
 * inteiro e quem traduz é `frontend/src/helpers/contatoCompartilhado.js`, que
 * devolve os contatos ESTRUTURADOS para desenhar o card. **As duas não são a
 * mesma função em dois lugares**: esta produz só a frase de uma linha, porque
 * é tudo que cabe num card do painel.
 *
 * Medido em 2026-08-28: 15 atendimentos em `open`/`pending` estavam com o
 * payload cru como `lastMessage`, ou seja, aparecendo assim no painel.
 */

/** As duas chaves que só aparecem num payload de contato da Cloud API. */
const PISTA_DE_CONTATO = /"(?:vcard|formatted_name)"\s*:/;

const nomeDoContato = (bruto: any): string => {
  const nome = bruto?.name || {};

  const formatado = String(nome.formatted_name || "").trim();
  if (formatado) return formatado;

  const partes = [nome.first_name, nome.middle_name, nome.last_name]
    .map((p: any) => String(p || "").trim())
    .filter(Boolean);

  if (partes.length) return partes.join(" ");

  const empresa = String(bruto?.org?.company || "").trim();
  if (empresa) return empresa;

  const telefone = Array.isArray(bruto?.phones) ? bruto.phones[0] : null;
  return String(telefone?.phone || telefone?.wa_id || "").trim();
};

/**
 * A frase, ou `null` quando o corpo não é um compartilhamento de contato.
 *
 * `null` e não string vazia: quem chama precisa distinguir "não é contato"
 * (siga com o corpo normal) de "é um contato sem nome" — no segundo caso uma
 * string vazia apagaria a prévia e o card ficaria em branco.
 */
export const resumoDeContatoNoCorpo = (
  corpo: string | null | undefined
): string | null => {
  if (typeof corpo !== "string") return null;

  const texto = corpo.trim();
  if (!texto.startsWith("[{")) return null;
  if (!PISTA_DE_CONTATO.test(texto)) return null;

  let bruto: any;
  try {
    bruto = JSON.parse(texto);
  } catch (e) {
    // Payload truncado ou quebrado volta como "não é contato", e o chamador
    // segue com o corpo cru — pior prévia, nunca uma exceção no meio do painel.
    return null;
  }

  if (!Array.isArray(bruto) || !bruto.length) return null;

  const nomes = bruto.map(nomeDoContato).filter(Boolean);
  if (!nomes.length) return null;

  if (nomes.length === 1) return `Contato: ${nomes[0]}`;
  if (nomes.length === 2) return `Contatos: ${nomes[0]} e ${nomes[1]}`;

  // Três mensagens em produção trazem 257 contatos numa mensagem só; no card
  // cabe uma linha.
  return `${nomes.length} contatos: ${nomes[0]}, ${nomes[1]} e mais ${
    nomes.length - 2
  }`;
};

export default resumoDeContatoNoCorpo;
