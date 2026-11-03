/**
 * O cliente DECIDIU sobre o orçamento — aceitou ou recusou?
 *
 * Existe para a Guarda 2 do funil (`DispararPassoDoFunilService`). Desde 28/10
 * a resposta do cliente só PAUSA a sequência quando a loja fala por último, e o
 * silêncio recomeça a contar da fala da loja. Isso é certo para quem respondeu
 * "tá caro" e sumiu, e errado para quem respondeu "pode fazer": a loja responde
 * "pode sim, em até 3x", o cliente não tem mais nada a dizer, e o funil cutuca
 * três vezes um orçamento que já foi aprovado. Caso que abriu o chamado
 * (Christian - Cellphone Shop, ticket 214652): "Pode realizar o serviço." às
 * 20:03 de 28/10, aparelho retirado, e em 31/10 o cliente leu "o orçamento
 * segue aguardando a sua confirmação". Medido de 28/10 a 02/11: ~11 casos
 * claros em 7 empresas (iBtech, RC Tech, HQZ, Empório, LordFix, Jacell…).
 *
 * Espelho de `falaDeAceite` em `lib/orcamento.ts` do agente de IA (repositório
 * `agente-atendimento-whatsapp`), que já usava a mesma régua para não mover o
 * card de volta a "Orçamento enviado". Mudou um lado, mude o outro.
 *
 * Regex e não modelo: roda em cada passo de cada funil, e o erro barato é o
 * seguro — deixar passar uma frase de aceite rara só devolve o comportamento
 * de hoje (a cadência segue).
 */

const semAcento = (s: string): string =>
  (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const RX_ACEITE =
  /\b(?:pode(?:m)? (?:fazer|seguir|prosseguir|autorizar|trocar|consertar|arrumar|realizar|iniciar|executar|comecar|dar andamento|mandar fazer)(?! (?:um |uma |o |a )?(?:desconto|orcamento|avaliacao|preco|valor|melhor|menos|por menos|mais barato)\b)|autorizo|(?:vamos|vou|quero|bora) fazer(?! (?:um |o )?orcamento)|vai fazer (?:o|a) (?:servico|conserto|reparo|troca)|fazer sim|fechado(?! (?:hoje|agora|amanha|domingo|sabado|feriado|no|na|aos))|fechamos|combinado|aceito (?:o orcamento|a proposta|sim)|^aceito\W*$|vou levar|vou querer(?! (?:fazer )?(?:um |o )?orcamento)|vou (?:deixar|levar|trazer|passar) (?:ai|la|hoje|amanha|o aparelho|ele|ela)|irei (?:ai|la|buscar|pegar|retirar)|(?:manda|mande|me passa|passa) (?:o |a )?(?:pix|chave)|(?:qual|como) (?:e )?(?:a |o )?(?:chave|pix)|segue (?:o )?comprovante|(?:pix|pagamento) (?:feito|enviado|realizado)|ja (?:paguei|fiz o pix|transferi)|^paguei\b|paguei (?:o |a )?(?:pix|sinal|valor|entrada)|ja (?:retirei|busquei|peguei) (?:o aparelho|ele|ela|o celular)|ja (?:foi )?(?:consertado e )?retirado)\b/;

const RX_RECUSA =
  /\b(?:nao (?:vou|quero|vamos|irei) (?:mais )?(?:fazer|consertar|arrumar|trocar)|vou deixar (?:do jeito|como) (?:que )?(?:esta|ta)|desisti|pode cancelar|pode encerrar|nao tenho (?:mais )?interesse)\b/;

/**
 * O que vem logo antes desfaz o aceite: negação ("não vou fazer"), dúvida
 * ("estou avaliando SE vou fazer", "ver com o cliente SE pode fazer") e a loja
 * fechada ("como faço pra pegar porque ESTÁ fechado"). "Tá fechado" segue
 * valendo — é "negócio fechado".
 */
const negadoAntes = (t: string, indice: number): boolean => {
  const antes = t.slice(0, indice);
  return (
    /\b(?:nao|nem|se)\b[^.!?\n]{0,12}$/.test(antes) ||
    /\b(?:esta|estava|estao|vai estar)\s*$/.test(antes)
  );
};

export const falaDeAceite = (texto: string | null | undefined): boolean => {
  const t = semAcento(texto || "");
  const m = RX_ACEITE.exec(t);
  return !!m && !negadoAntes(t, m.index);
};

export const falaDeRecusa = (texto: string | null | undefined): boolean =>
  RX_RECUSA.test(semAcento(texto || ""));

/** Aceitou ou recusou: em qualquer dos dois, cutucar "ficou bom o orçamento?" é errado. */
export const clienteDecidiu = (texto: string | null | undefined): boolean =>
  falaDeAceite(texto) || falaDeRecusa(texto);
