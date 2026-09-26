/**
 * Botões de resposta rápida do template ("Aceitar", "Encerrar"…).
 *
 * O backend sempre soube criá-los: `POST /official-templates/create` repassa o
 * `components` cru para a Graph API / Hub. Quem não sabia era a TELA — o modal
 * montava só HEADER, BODY e FOOTER —, então quem criava template pelo CRM saía
 * com um balão sem botão nenhum e tinha que ir terminar no Gerenciador da Meta.
 *
 * As regras da Meta moram aqui, fora do componente, porque são o que dá errado:
 * um botão com 26 caracteres ou dois com o mesmo texto voltam da Graph API como
 * erro genérico de `components`, longe da causa, e só depois de o template já
 * ter sido mandado para aprovação.
 *
 * ESCOPO: só `QUICK_REPLY`. Botão de CTA (URL/telefone) é outro formato e a
 * Meta **não deixa misturar** os dois tipos no mesmo template — oferecer as
 * duas coisas na mesma lista convidaria ao template que nasce reprovado.
 */

/** Máximo de botões de resposta rápida num template (regra da Meta). */
export const MAX_BOTOES = 3;

/** Tamanho máximo do texto de um botão (regra da Meta). */
export const MAX_CARACTERES_BOTAO = 25;

/** Texto de botão limpo: sem quebra de linha e dentro do limite da Meta. */
export const normalizarTextoDoBotao = (texto) =>
  String(texto || "")
    .replace(/\s+/g, " ")
    .trimStart()
    .slice(0, MAX_CARACTERES_BOTAO);

/**
 * O que impede de criar o template, ou "" quando está tudo certo. Uma frase só,
 * porque é o que cabe num toast — e é a mensagem que a pessoa lê ANTES de
 * mandar para a Meta, em vez do erro que voltaria depois.
 */
export const erroDosBotoes = (botoes) => {
  const textos = (botoes || []).map((b) => String(b || "").trim()).filter(Boolean);
  if (textos.length === 0) return "";
  if (textos.length > MAX_BOTOES) {
    return `A Meta aceita no máximo ${MAX_BOTOES} botões de resposta rápida.`;
  }
  if (textos.some((t) => t.length > MAX_CARACTERES_BOTAO)) {
    return `Cada botão pode ter no máximo ${MAX_CARACTERES_BOTAO} caracteres.`;
  }
  // Repetido a Meta recusa, e no balão o cliente veria dois botões idênticos
  // sem saber qual clicar. Comparação sem caixa: "Aceitar" e "aceitar" são o
  // mesmo botão para quem lê.
  const vistos = new Set();
  for (const t of textos) {
    const chave = t.toLowerCase();
    if (vistos.has(chave)) return `Há dois botões com o mesmo texto ("${t}").`;
    vistos.add(chave);
  }
  return "";
};

/**
 * O componente `BUTTONS` no formato da Meta, ou `null` quando não há botão
 * nenhum — nesse caso o template não pode levar um `BUTTONS` vazio, que a
 * Graph API recusa.
 */
export const montarComponenteDeBotoes = (botoes) => {
  const buttons = (botoes || [])
    .map((b) => String(b || "").trim())
    .filter(Boolean)
    .slice(0, MAX_BOTOES)
    .map((text) => ({ type: "QUICK_REPLY", text }));
  return buttons.length ? { type: "BUTTONS", buttons } : null;
};
