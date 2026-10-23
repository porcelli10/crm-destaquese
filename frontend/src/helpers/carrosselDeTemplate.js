/**
 * Template de CARROSSEL (media card carousel) da Meta.
 *
 * As regras moram aqui, fora do modal, pelo mesmo motivo dos botões: erro de
 * estrutura volta da Graph API como erro genérico de `components`, depois de o
 * template já ter ido para aprovação. Conferidas na documentação da Meta em
 * 2026-10-23:
 *
 * - categoria **Marketing** apenas;
 * - de **2 a 10** cards, número fixo: o envio tem de mandar os mesmos N;
 * - cada card tem cabeçalho de **imagem ou vídeo** (obrigatório, o MESMO
 *   formato em todos), texto opcional de até **160** caracteres (se um card
 *   tem, todos têm) e de **1 a 2 botões** (resposta rápida ou link). O botão é
 *   OBRIGATÓRIO, ao contrário do que o resumo da doc dizia: a Meta recusa com
 *   "Carousel Card Has No Button" (subcódigo 2388312), visto na HQZ em 23/10;
 * - os botões têm de ser os mesmos em todos os cards, na mesma ordem. Por isso
 *   aqui eles são definidos UMA vez para o carrossel inteiro, e só o LINK muda
 *   de card para card — cada produto com a própria página;
 * - texto principal (acima dos cards) até **1024** caracteres, com variáveis.
 *
 * O link do botão é fixo, sem variável: a Meta aceitaria um `{{1}}` no fim da
 * URL, mas aí o envio teria de preencher cada link de cada card, e o caso que
 * motivou isto (vitrine de produtos) tem um link por produto, já conhecido.
 */

export const MIN_CARDS = 2;
export const MAX_CARDS = 10;
export const MAX_BOTOES_DO_CARD = 2;
export const MAX_CARACTERES_DO_CARD = 160;
export const MAX_CARACTERES_DO_CORPO = 1024;
export const MAX_CARACTERES_DO_BOTAO = 25;

export const TIPOS_DE_BOTAO = {
  QUICK_REPLY: "Resposta rápida",
  URL: "Link",
};

/** Os formatos aceitos no cabeçalho de um card. PDF não entra. */
export const FORMATOS_DO_CARD = ["IMAGE", "VIDEO"];

export const cardVazio = () => ({ arquivo: null, texto: "", exemplos: {}, links: [] });

/** `{{1}}`, `{{2}}`… presentes num texto, em ordem numérica e sem repetir. */
export const variaveisDe = (texto) => {
  const achadas = [...String(texto || "").matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1]);
  return [...new Set(achadas)].sort((a, b) => Number(a) - Number(b));
};

const linkValido = (url) => /^https:\/\/[^\s]+\.[^\s]+/i.test(String(url || "").trim());

/**
 * O que impede de criar o carrossel, ou "" quando está tudo certo.
 * `formatoDe(arquivo)` vem de `helpers/midiaDeTemplate` (injetado para o teste
 * não depender de `File`).
 */
export const erroDoCarrossel = ({ corpo, exemplosDoCorpo, cards, botoes }, formatoDe) => {
  const texto = String(corpo || "").trim();
  if (!texto) return "Escreva o texto principal do carrossel.";
  if (texto.length > MAX_CARACTERES_DO_CORPO) {
    return `O texto principal pode ter no máximo ${MAX_CARACTERES_DO_CORPO} caracteres.`;
  }
  if (variaveisDe(texto).some((v) => !String(exemplosDoCorpo?.[v] || "").trim())) {
    return "Preencha um exemplo para cada variável do texto principal.";
  }

  const lista = cards || [];
  if (lista.length < MIN_CARDS) return `O carrossel precisa de pelo menos ${MIN_CARDS} cards.`;
  if (lista.length > MAX_CARDS) return `O carrossel aceita no máximo ${MAX_CARDS} cards.`;

  const formatos = lista.map((c) => (c.arquivo ? formatoDe(c.arquivo) : null));
  const semArquivo = formatos.findIndex((f, i) => !lista[i].arquivo);
  if (semArquivo >= 0) return `Escolha a imagem ou o vídeo do card ${semArquivo + 1}.`;
  const invalido = formatos.findIndex((f) => !FORMATOS_DO_CARD.includes(f));
  if (invalido >= 0) return `O card ${invalido + 1} precisa de uma imagem (JPG/PNG) ou vídeo (MP4).`;
  if (new Set(formatos).size > 1) {
    return "Todos os cards precisam do mesmo tipo de mídia: todos imagem ou todos vídeo.";
  }

  const comTexto = lista.map((c) => Boolean(String(c.texto || "").trim()));
  if (comTexto.some(Boolean) && !comTexto.every(Boolean)) {
    return "Se um card tem texto, todos precisam ter (regra da Meta).";
  }
  for (let i = 0; i < lista.length; i++) {
    const t = String(lista[i].texto || "").trim();
    if (t.length > MAX_CARACTERES_DO_CARD) {
      return `O texto do card ${i + 1} passa de ${MAX_CARACTERES_DO_CARD} caracteres.`;
    }
    if (variaveisDe(t).some((v) => !String(lista[i].exemplos?.[v] || "").trim())) {
      return `Preencha um exemplo para cada variável do card ${i + 1}.`;
    }
  }

  const bs = botoes || [];
  if (!bs.length) return "Cada card precisa de pelo menos um botão (regra da Meta).";
  if (bs.length > MAX_BOTOES_DO_CARD) {
    return `Cada card aceita no máximo ${MAX_BOTOES_DO_CARD} botões.`;
  }
  const vistos = new Set();
  for (let b = 0; b < bs.length; b++) {
    const rotulo = String(bs[b].texto || "").trim();
    if (!rotulo) return `Escreva o texto do botão ${b + 1}.`;
    if (rotulo.length > MAX_CARACTERES_DO_BOTAO) {
      return `O botão ${b + 1} pode ter no máximo ${MAX_CARACTERES_DO_BOTAO} caracteres.`;
    }
    if (vistos.has(rotulo.toLowerCase())) return `Há dois botões com o texto "${rotulo}".`;
    vistos.add(rotulo.toLowerCase());
    if (bs[b].tipo === "URL") {
      const faltando = lista.findIndex((c) => !linkValido(c.links?.[b]));
      if (faltando >= 0) {
        return `Informe o link (começando com https://) do botão "${rotulo}" no card ${faltando + 1}.`;
      }
    }
  }
  return "";
};

const corpoComExemplo = (tipo, texto, exemplos) => {
  const comp = { type: tipo, text: String(texto || "").trim() };
  const vars = variaveisDe(comp.text);
  if (vars.length) {
    comp.example = { body_text: [vars.map((v) => String(exemplos?.[v] || "").trim())] };
  }
  return comp;
};

/**
 * Os `components` da CRIAÇÃO. `amostras[i]` = { handle, format } que o upload
 * de cada card devolveu, na mesma ordem dos cards.
 */
export const montarComponentesDoCarrossel = (
  { corpo, exemplosDoCorpo, cards, botoes },
  amostras
) => {
  const bs = (botoes || []).filter((b) => String(b.texto || "").trim());
  return [
    corpoComExemplo("BODY", corpo, exemplosDoCorpo),
    {
      type: "CAROUSEL",
      cards: (cards || []).map((card, i) => {
        const components = [
          {
            type: "HEADER",
            format: amostras[i].format,
            example: { header_handle: [amostras[i].handle] },
          },
        ];
        if (String(card.texto || "").trim()) {
          components.push(corpoComExemplo("BODY", card.texto, card.exemplos));
        }
        if (bs.length) {
          components.push({
            type: "BUTTONS",
            buttons: bs.map((b, idx) =>
              b.tipo === "URL"
                ? { type: "URL", text: b.texto.trim(), url: String(card.links?.[idx] || "").trim() }
                : { type: "QUICK_REPLY", text: b.texto.trim() }
            ),
          });
        }
        return { components };
      }),
    },
  ];
};

/** O componente CAROUSEL de um template listado da Meta, ou null. */
const componenteDoCarrossel = (template) =>
  (template?.components || []).find((c) => String(c?.type || "").toUpperCase() === "CAROUSEL") ||
  null;

export const ehCarrossel = (template) => Boolean(componenteDoCarrossel(template));

/**
 * Os cards de um template listado, já lidos: formato do cabeçalho, texto e
 * botões de cada um. É o que a prévia e o envio usam.
 */
export const cardsDoTemplate = (template) => {
  const carrossel = componenteDoCarrossel(template);
  if (!carrossel) return [];
  return (carrossel.cards || []).map((card) => {
    const comps = card.components || [];
    const achar = (tipo) => comps.find((c) => String(c?.type || "").toUpperCase() === tipo);
    return {
      formato: String(achar("HEADER")?.format || "").toUpperCase(),
      texto: achar("BODY")?.text || "",
      botoes: (achar("BUTTONS")?.buttons || []).map((b) => ({
        tipo: String(b.type || "").toUpperCase(),
        texto: b.text || "",
        url: b.url || "",
      })),
    };
  });
};

/*
 * O ENVIO. O valor de cada card na tela é `{ mediaAssetId, variaveis }`:
 * `mediaAssetId` vazio = a mídia usada na criação; `variaveis` chaveado pelo
 * número do marcador ({ "1": "A11" }), como o texto principal.
 */

/** Os cards do envio já no tamanho do template (nem a mais, nem a menos). */
export const cardsDoEnvioVazios = (template) =>
  cardsDoTemplate(template).map(() => ({ mediaAssetId: null, variaveis: {} }));

/** "card 2: {{1}}" para cada variável de card ainda em branco. */
export const variaveisDosCardsEmBranco = (template, valores = []) => {
  const faltando = [];
  cardsDoTemplate(template).forEach((card, i) => {
    variaveisDe(card.texto).forEach((v) => {
      if (!String(valores[i]?.variaveis?.[v] || "").trim()) faltando.push(`card ${i + 1}: {{${v}}}`);
    });
  });
  return faltando;
};

/** O que vai para o backend: `{ mediaAssetId, variaveis: { "{{1}}": "…" } }`. */
export const cardsParaEnvio = (template, valores = []) =>
  cardsDoTemplate(template).map((card, i) => {
    const vars = variaveisDe(card.texto);
    return {
      mediaAssetId: valores[i]?.mediaAssetId || null,
      variaveis: vars.length
        ? vars.reduce((acc, v) => {
            acc[`{{${v}}}`] = String(valores[i]?.variaveis?.[v] || "");
            return acc;
          }, {})
        : undefined,
    };
  });
