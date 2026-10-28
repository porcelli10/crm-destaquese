import { Op, Sequelize } from "sequelize";

import { colunaSemAcento, semAcento } from "./buscaSemAcento";
import { escaparLike } from "./buscaNaConversa";

/**
 * A busca da aba Atendimentos — as regras, sem banco.
 *
 * ## O que estava errado, medido na produção em 2026-09-10 (IBTECH, empresa 9)
 *
 * Buscar "maria" devolvia **251 atendimentos**, e na primeira página de 15
 * cards **8 casavam só no CORPO de uma mensagem** — "Bombeiros Civis" e
 * "🧿🧿🧿🧿🧿" apareciam antes de metade das Marias. O primeiro resultado era
 * "Marinheira Das Águas".
 *
 * | | |
 * |---|---|
 * | casaram no nome do contato | 64 atendimentos |
 * | casaram no corpo de mensagem | **222** |
 *
 * E três coisas simplesmente não achavam:
 *
 * - **Acento.** Era `LOWER` e mais nada. Digitar "joao" achava **19** nomes; o
 *   total real é **69**. Ou seja, **50 contatos (72%) invisíveis** para quem
 *   escreve sem acento — e "joão" acha 50, deixando de fora os 19 escritos sem.
 *   Nenhuma das duas grafias acha todo mundo. São 931 dos 17.714 contatos com
 *   acento no nome.
 * - **Número com formatação.** "92 99401-3297" achava **zero**; a coluna guarda
 *   só dígitos.
 * - **Duas palavras em qualquer ordem.** Era um `LIKE '%termo inteiro%'`, então
 *   "silva maria" não acha "Maria Silva".
 */

/** Acima disto a pessoa não está mais buscando, está escrevendo uma frase. */
const MAX_PALAVRAS = 6;

/**
 * Menos de 4 dígitos não é busca por telefone — é o "13" de "casa 13" ou o ano
 * num nome. Tratar como número faria `number LIKE '%13%'` casar com metade da
 * base.
 */
const MIN_DIGITOS = 4;

/**
 * As palavras do termo, normalizadas.
 *
 * **Todas** têm de casar, em qualquer ordem: é o que faz "silva maria" achar
 * "Maria Silva". Mesma régua da busca de produto do agente, e pelo mesmo
 * motivo — quem digita não escreve como o cadastro.
 */
export const palavrasDaBusca = (termo: unknown): string[] =>
  semAcento(String(termo ?? ""))
    .split(/\s+/)
    .map(p => p.trim())
    .filter(Boolean)
    .slice(0, MAX_PALAVRAS);

/**
 * Só os dígitos do termo, quando há o bastante para ser telefone.
 *
 * Devolve string vazia quando não vale a pena — e quem chama trata isso como
 * "não é busca por número", em vez de montar uma condição que casa com tudo.
 */
export const digitosDaBusca = (termo: unknown): string => {
  const digitos = String(termo ?? "").replace(/\D/g, "");

  return digitos.length >= MIN_DIGITOS ? digitos : "";
};

/**
 * O `where` que acha o CONTATO: todas as palavras no nome, **ou** os dígitos no
 * número.
 *
 * `Op.or` entre nome e número, e `Op.and` entre as palavras. A ordem importa:
 * cada palavra tem de estar no nome, mas o número é uma alternativa inteira —
 * ninguém digita "maria 9401" esperando casar metade em cada campo.
 *
 * Devolve `null` quando não há o que buscar. Assim quem chama não monta uma
 * consulta que devolveria a base inteira.
 */
export const condicaoDeContato = (termo: unknown): any | null => {
  const palavras = palavrasDaBusca(termo);
  const digitos = digitosDaBusca(termo);

  const alternativas: any[] = [];

  if (palavras.length) {
    alternativas.push({
      /*
       * `colunaSemAcento` normaliza a COLUNA; `palavrasDaBusca` normalizou o
       * TERMO — pelo mesmo mapa, que é exportado de um lugar só. Duas
       * normalizações diferentes falhariam exatamente nos caracteres em que
       * discordassem, e ninguém desconfiaria disso olhando o resultado.
       */
      [Op.and]: palavras.map(palavra =>
        Sequelize.where(colunaSemAcento("name"), {
          [Op.like]: `%${palavra}%`
        })
      )
    });
  }

  if (digitos) {
    alternativas.push({ number: { [Op.like]: `%${digitos}%` } });
  }

  if (!alternativas.length) return null;

  return alternativas.length === 1
    ? alternativas[0]
    : { [Op.or]: alternativas };
};

/**
 * As palavras procuradas no CORPO das mensagens: minúsculas, **com** acento
 * (o corpo não é normalizado — ver `IdsDaBuscaDeAtendimentos`), de 2 letras
 * para cima. Se nada sobrar, o termo inteiro. Quem monta o `LIKE` escapa os
 * curingas (`escaparLike`).
 */
export const palavrasDoCorpo = (termo: unknown): string[] => {
  const limpo = String(termo ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  const palavras = limpo
    .split(" ")
    .filter(p => p.length >= 2)
    .slice(0, MAX_PALAVRAS);
  return palavras.length ? palavras : limpo ? [limpo] : [];
};

/**
 * O `where` da MENSAGEM que casa a busca, como o WhatsApp: todas as palavras
 * na mesma mensagem, em qualquer ordem — "boleto pago" acha "já pago o
 * boleto". Procura no corpo e na transcrição do áudio. `null` = nada a buscar.
 */
export const condicaoDeMensagem = (termo: unknown): any | null => {
  const palavras = palavrasDoCorpo(termo);
  if (!palavras.length) return null;

  return {
    [Op.and]: palavras.map(palavra => ({
      [Op.or]: [
        Sequelize.where(Sequelize.fn("lower", Sequelize.col("body")), {
          [Op.like]: `%${escaparLike(palavra)}%`
        }),
        Sequelize.where(Sequelize.fn("lower", Sequelize.col("transcription")), {
          [Op.like]: `%${escaparLike(palavra)}%`
        })
      ]
    }))
  };
};

/**
 * O trecho da mensagem achada, em volta da primeira palavra, para o card.
 * Usa o corpo quando a palavra está nele, senão a transcrição.
 */
export const trechoDaMensagemAchada = (
  corpo: unknown,
  transcricao: unknown,
  termo: unknown,
  largura = 90
): string => {
  const palavra = palavrasDoCorpo(termo)[0] || "";
  const texto = String(corpo ?? "").toLowerCase().includes(palavra)
    ? String(corpo ?? "")
    : String(transcricao ?? corpo ?? "");
  const original = texto.replace(/\s+/g, " ").trim();
  if (original.length <= largura) return original;

  const posicao = original.toLowerCase().indexOf(palavra);
  if (posicao === -1) return `${original.slice(0, largura).trimEnd()}…`;

  const inicio = Math.max(0, posicao - Math.floor(largura / 3));
  const fim = Math.min(original.length, inicio + largura);
  return `${inicio > 0 ? "…" : ""}${original.slice(inicio, fim).trim()}${
    fim < original.length ? "…" : ""
  }`;
};
