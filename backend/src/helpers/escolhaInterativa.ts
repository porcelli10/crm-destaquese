/**
 * Monta a mensagem INTERATIVA da Cloud API para uma pergunta de escolha
 * ("Qual unidade fica melhor pra você?") — o cliente toca na opção em vez de
 * digitar.
 *
 * Quem pede é o agente de IA, pela rota `/api/messages/send` (`botoes`). A
 * resposta volta no webhook como `interactive.button_reply`/`list_reply`, e o
 * `title` vira o corpo da mensagem recebida (conteudoDaMensagemOficial): para o
 * agente é como se o cliente tivesse DIGITADO o nome da opção.
 *
 * Os limites são os da Meta, e quem não cabe neles volta `null` — o chamador
 * manda o texto normal, que é o que acontecia antes:
 *
 * | | botões (`button`) | lista (`list`) |
 * |---|---|---|
 * | opções | 1 a 3 | até 10 |
 * | título da opção | até 20 caracteres | até 24 |
 * | texto da mensagem | até 1.024 | até 4.096 (usamos 1.024 nos dois) |
 *
 * Opção que não cabe NÃO é cortada: um "Shopping Jardim Sul…" truncado voltaria
 * no webhook com outro nome, e o agente não reconheceria a unidade.
 *
 * Os ids são letras (`escolha_a`, `escolha_b`…), sem número: a pesquisa de
 * satisfação lê nota também pelo id da resposta interativa (lerNota), e um
 * `opcao_1` poderia virar nota 1 se a pesquisa estivesse aberta.
 */

export const MAX_BOTOES = 3;
export const MAX_TITULO_BOTAO = 20;
export const MAX_OPCOES_LISTA = 10;
export const MAX_TITULO_LISTA = 24;
export const MAX_TEXTO = 1024;
/** O rótulo do botão que abre a lista (máx. 20). */
export const ROTULO_DA_LISTA = "Escolher";

/**
 * Lê `botoes` do corpo da requisição: array (JSON) ou string JSON (multipart).
 * Qualquer outra coisa = sem botões. Tira vazios e repetidos (sem diferenciar
 * maiúscula), mantendo a ordem.
 */
export const lerOpcoes = (valor: unknown): string[] => {
  let lista: unknown = valor;

  if (typeof valor === "string") {
    try {
      lista = JSON.parse(valor);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(lista)) return [];

  const vistas = new Set<string>();
  const saida: string[] = [];

  for (const item of lista) {
    const titulo = String(item ?? "").trim();
    const chave = titulo.toLowerCase();
    if (!titulo || vistas.has(chave)) continue;
    vistas.add(chave);
    saida.push(titulo);
  }

  return saida;
};

const idDaOpcao = (i: number): string => `escolha_${String.fromCharCode(97 + i)}`;

/**
 * O objeto `interactive` da Cloud API, ou `null` quando não dá (menos de 2
 * opções, mais de 10, título longo demais ou texto longo demais).
 */
export const montarEscolhaInterativa = (
  body: string,
  opcoes: string[]
): Record<string, any> | null => {
  const texto = (body || "").trim();

  if (!texto || texto.length > MAX_TEXTO) return null;
  if (opcoes.length < 2 || opcoes.length > MAX_OPCOES_LISTA) return null;

  const cabeEmBotao =
    opcoes.length <= MAX_BOTOES && opcoes.every(o => o.length <= MAX_TITULO_BOTAO);

  if (cabeEmBotao) {
    return {
      type: "button",
      body: { text: texto },
      action: {
        buttons: opcoes.map((title, i) => ({
          type: "reply",
          reply: { id: idDaOpcao(i), title }
        }))
      }
    };
  }

  if (opcoes.some(o => o.length > MAX_TITULO_LISTA)) return null;

  return {
    type: "list",
    body: { text: texto },
    action: {
      button: ROTULO_DA_LISTA,
      sections: [
        {
          title: "Opções",
          rows: opcoes.map((title, i) => ({ id: idDaOpcao(i), title }))
        }
      ]
    }
  };
};

/**
 * Erros da Meta em que vale cair para o TEXTO: a mensagem interativa foi
 * recusada pelo formato (parâmetro inválido ou faltando), e o mesmo conteúdo
 * em texto passa.
 *
 * Fora daqui (janela de 24h, número inválido, 131000 "Something went wrong")
 * o texto falharia igual — ou, no 131000, a Meta pode ter ENTREGUE a
 * interativa mesmo devolvendo erro, e o texto viraria uma cópia no cliente.
 */
const CODIGOS_DE_FORMATO = new Set([100, 131008, 131009]);

export const deveCairParaTexto = (err: any): boolean =>
  CODIGOS_DE_FORMATO.has(Number(err?.response?.data?.error?.code));
