/**
 * O contato que alguém compartilhou pelo WhatsApp.
 *
 * ## O que estava acontecendo
 *
 * Os quatro caminhos de entrada do backend (`conteudoDaMensagemOficial`, o Hub,
 * o iaSolution e o histórico da Coexistência) gravam o payload de contatos da
 * Cloud API com um `JSON.stringify` no corpo da mensagem. Sem ninguém para
 * traduzir isso, a conversa mostrava o JSON cru — chaves, base64 do vCard e
 * tudo:
 *
 *     [{"name":{"first_name":"Fortmaxx",…},"phones":[{"phone":"+55 98 …
 *
 * Medido na produção em 2026-08-28: **633 mensagens em 17 empresas**, 202 nos
 * últimos 30 dias, e **339 delas são NOSSAS** (o atendente compartilhou um
 * contato pelo celular e o eco da Coexistência trouxe de volta). Mais 17 cards
 * da lista de atendimentos exibiam o mesmo JSON como prévia da conversa.
 *
 * ## Por que a tradução é AQUI, e não no backend
 *
 * O corpo já está gravado nas 633 mensagens. Traduzir na gravação consertaria
 * só as próximas e exigiria uma migration para as antigas — que teria de
 * reparsear o mesmo JSON de qualquer jeito. Lendo na hora de desenhar, o
 * histórico inteiro se conserta sozinho no deploy, e o payload continua no
 * banco para quem precisar do dado estruturado depois.
 *
 * ## O reconhecimento é por PISTA, não por `mediaType`
 *
 * Todas as 633 estão gravadas como `mediaType: "conversation"` — para o banco
 * elas são texto comum. O que as identifica é a forma do corpo, e por isso o
 * teste é apertado de propósito: precisa começar com `[{`, conter `"vcard"` ou
 * `"formatted_name"`, e sobreviver ao `JSON.parse`. Uma frase que o cliente
 * digite começando com `[{` não passa, e mesmo que passasse o `catch` a
 * devolve como texto.
 */

/** As duas chaves que só aparecem num payload de contato da Cloud API. */
const PISTA_DE_CONTATO = /"(?:vcard|formatted_name)"\s*:/;

/**
 * Os telefones escondidos no vCard, quando o payload não traz `phones`.
 *
 * São **2 das 633** medidas, e sem isto o card mostraria um nome e mais nada —
 * pior do que o JSON, porque parece completo. O `atob` devolve bytes latin1, o
 * que estragaria acentos: por isso daqui sai SÓ o número, nunca o nome.
 */
const telefonesDoVcard = (vcard) => {
  if (typeof vcard !== "string" || !vcard) return [];

  let texto;
  try {
    texto = atob(vcard);
  } catch (e) {
    // base64 quebrado no payload não pode derrubar a conversa inteira.
    return [];
  }

  return texto
    .split(/\r?\n/)
    .filter((linha) => /^(item\d+\.)?TEL/i.test(linha))
    .map((linha) => linha.slice(linha.indexOf(":") + 1).trim())
    .filter(Boolean)
    .map((numero) => ({ numero, waId: null, tipo: null }));
};

/**
 * O nome que o card escreve.
 *
 * `formatted_name` vem em 633 de 633, mas montar a partir das partes é o
 * fallback honesto — e a organização vale mais que um número cru quando não há
 * nome nenhum.
 */
const nomeDoContato = (bruto) => {
  const nome = bruto?.name || {};

  const formatado = String(nome.formatted_name || "").trim();
  if (formatado) return formatado;

  const partes = [nome.first_name, nome.middle_name, nome.last_name]
    .map((p) => String(p || "").trim())
    .filter(Boolean);

  if (partes.length) return partes.join(" ");

  return String(bruto?.org?.company || "").trim();
};

const normalizarContato = (bruto) => {
  if (!bruto || typeof bruto !== "object") return null;

  const nome = nomeDoContato(bruto);

  const doPayload = (Array.isArray(bruto.phones) ? bruto.phones : [])
    .map((p) => ({
      // `phone` é o número formatado que a pessoa vê; o `wa_id` é só dígitos e
      // serve para copiar e para comparar.
      numero: String(p?.phone || p?.wa_id || "").trim(),
      waId: p?.wa_id ? String(p.wa_id) : null,
      tipo: p?.type ? String(p.type) : null,
    }))
    .filter((p) => p.numero);

  const telefones = doPayload.length ? doPayload : telefonesDoVcard(bruto.vcard);

  // Um mesmo número repetido (celular e WhatsApp, por exemplo) vira uma linha
  // só: duas linhas idênticas no card leem como defeito.
  const vistos = new Set();
  const unicos = telefones.filter((t) => {
    const chave = t.waId || t.numero.replace(/\D/g, "");
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });

  // Sem nome E sem telefone não há card a desenhar — devolver um vazio faria
  // um balão em branco, que é o defeito que isto veio corrigir.
  if (!nome && !unicos.length) return null;

  const organizacao = String(bruto?.org?.company || "").trim();

  return {
    nome: nome || unicos[0].numero,
    // A organização só entra quando acrescenta alguma coisa: em 94 das 633 ela
    // é exatamente igual ao nome, e repeti-la logo abaixo não informa nada.
    organizacao: organizacao && organizacao !== nome ? organizacao : null,
    telefones: unicos,
  };
};

/**
 * Os contatos compartilhados numa mensagem, ou `null` se ela não for uma.
 *
 * `null` e não lista vazia: quem chama precisa distinguir "isto não é um
 * compartilhamento de contato" (desenhe o texto normalmente) de "é, mas não
 * consegui ler" — e nos dois casos o certo é cair no texto, nunca num balão
 * vazio.
 */
export const lerContatosCompartilhados = (corpo) => {
  if (typeof corpo !== "string") return null;

  const texto = corpo.trim();
  if (!texto.startsWith("[{")) return null;
  if (!PISTA_DE_CONTATO.test(texto)) return null;

  let bruto;
  try {
    bruto = JSON.parse(texto);
  } catch (e) {
    return null;
  }

  if (!Array.isArray(bruto) || !bruto.length) return null;

  const contatos = bruto.map(normalizarContato).filter(Boolean);

  return contatos.length ? contatos : null;
};

/**
 * A prévia de uma linha, para o card da lista de atendimentos.
 *
 * Ali cabe uma linha e nada mais, então o número fica de fora: o que responde
 * "o que aconteceu nesta conversa" é o nome de quem foi compartilhado.
 */
export const resumoDeContatos = (contatos) => {
  if (!contatos || !contatos.length) return "";

  if (contatos.length === 1) return `Contato: ${contatos[0].nome}`;

  if (contatos.length === 2) {
    return `Contatos: ${contatos[0].nome} e ${contatos[1].nome}`;
  }

  // Três medidas em produção trazem 257 contatos numa mensagem só. Listar dois
  // e contar o resto é o que cabe na linha.
  return `${contatos.length} contatos: ${contatos[0].nome}, ${
    contatos[1].nome
  } e mais ${contatos.length - 2}`;
};

export default lerContatosCompartilhados;
