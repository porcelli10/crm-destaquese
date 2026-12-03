import { logger } from "../utils/logger";

/**
 * O que uma mensagem recebida pelo canal oficial mostra na conversa.
 *
 * ## Nenhum tipo pode sair daqui com corpo vazio e em silêncio
 *
 * O `default` devolvia `{ body: "" }` sem logar nada, e a mensagem era gravada
 * assim mesmo: **balão em branco no meio da conversa**, sem rastro em lugar
 * nenhum. Medido na produção em 2026-08-19: **200 mensagens recebidas em 24h**
 * (~4,7% de tudo que entra), em TODAS as 12 empresas do canal oficial, e o
 * mesmo percentual todos os dias da semana anterior.
 *
 * O padrão delas denuncia o que são: **60% chegam logo depois de uma mensagem
 * NOSSA, com mediana de 11,7 segundos**. É o cliente vendo a mensagem e tocando
 * no 👍 — a Cloud API manda isso como `type: "reaction"`, que não estava aqui.
 *
 * Havia uma assimetria que ajudou a esconder: o caminho do ECO da Coexistência
 * avisa no log quando o tipo não tem conteúdo aproveitável; o caminho de
 * ENTRADA gravava calado.
 *
 * Por isso o `default` agora **loga o tipo e o payload**. Mesmo que a lista
 * abaixo esteja incompleta, o próximo tipo desconhecido aparece no log em
 * minutos, em vez de virar mais um balão em branco por meses.
 *
 * ## Por que mora em `helpers/` e não no webhook
 *
 * É regra pura, sem banco e sem rede. Dentro do `HandleOfficialWebhook` ela
 * arrastava o módulo inteiro (socket, config de auth, models) para dentro do
 * teste — tanto que o spec do `GravarMensagemDoHistorico` já mocka aquele
 * arquivo inteiro para não carregá-lo.
 *
 * **`GravarMensagemDoHistorico` continua com o parser DELE**, de propósito: o
 * histórico da Coexistência traz `media_placeholder` e outras formas que só
 * existem lá. Juntar os dois faria uma mudança para o histórico mudar a
 * conversa ao vivo.
 */

/**
 * O que vai ao agente de IA no lugar do aviso do CRM (`avisoDoCrm`).
 *
 * Até 2026-12-03 o aviso simplesmente não ia, e o lead cuja PRIMEIRA mensagem a
 * Meta não entrega ficava sem resposta: Protec/Maxtec 03/12, "Olá! Vi o site da
 * Protec…" mandado de uma conta comercial chegou só como aviso, o robô calou e a
 * equipe respondeu 18 min depois. Medido no mesmo dia: 752 avisos em 7 dias, 126
 * deles como 1ª mensagem do atendimento.
 *
 * É o texto que o próprio WhatsApp Business manda nesses casos, e o agente já o
 * reconhece (`marcadorDeControle` → "nao_suportada"): no 1º contato cumprimenta,
 * no meio da conversa ignora. Não é o aviso "peça para reenviar", que fazia o
 * modelo pedir reenvio a quem tinha mandado texto comum (o motivo de 07/11).
 */
export const TEXTO_NAO_SUPORTADA_PARA_AGENTE =
  "Mensagem não suportada pelo WhatsApp Business: Message type is currently not supported.";

export interface MediaInfo {
  mediaType: string;
  mediaId: string;
  caption?: string;
}

export interface ConteudoRecebido {
  body: string;
  media?: MediaInfo;
  /**
   * O que não cabe no corpo, para `Messages.dataJson`. Hoje só a localização
   * usa: nome do local e endereço, que a Meta manda e o CRM descartava.
   */
  dados?: string;
  /**
   * O corpo NÃO é fala do cliente: é um aviso que o próprio CRM escreveu para
   * o atendente ("⚠️ O cliente enviou uma mensagem que o WhatsApp oficial não
   * entrega…", "Mensagem de tipo X ainda não exibida pelo CRM").
   *
   * Existe para o webhook NÃO repassar esse texto ao agente de IA. Medido em
   * 2026-11-07: 775 avisos em 14 dias entregues ao agente em 52 empresas; o
   * modelo lia "Peça para ele reenviar" como se fosse o lead e respondia
   * "essa mensagem não chegou pra mim, pode reenviar?" a quem tinha acabado de
   * mandar um texto comum (lead de anúncio da empresa 1, 131060 seguido do
   * texto real 1 s depois). O painel continua mostrando o aviso ao humano.
   */
  avisoDoCrm?: boolean;
}

/**
 * O balão da mensagem que a Meta NÃO entrega ("unsupported"), em português e
 * dizendo o que fazer.
 *
 * Era o motivo cru da Meta em inglês ("Message type is currently not
 * supported."), que não diz o que foi nem o que fazer. Medido em 2026-11-03:
 * ~1.100 destas em 7 dias, em mais de 30 empresas (TecNew abriu chamado achando
 * que era erro do CRM). Pelo log: álbum de fotos (131051, `raw_type: album`)
 * é o mais comum; o resto é visualização única, enquete, interativo e o 131060,
 * em que a própria Meta não sabe o tipo.
 *
 * No ECO (mensagem que a loja mandou pelo celular, na coexistência) o cliente
 * recebeu normalmente: só o CRM não vê. O texto diz isso, para ninguém
 * reenviar à toa. O motivo da Meta continua no log (ver o `case`).
 */
export const avisoDeNaoSuportada = (tipo: string, eco = false): string => {
  if (eco) {
    return "📱 Mensagem enviada pelo celular num formato que o WhatsApp oficial não repassa ao CRM (ex.: álbum de fotos, visualização única). O cliente recebeu normalmente, só não aparece aqui.";
  }
  if (String(tipo).toLowerCase() === "album") {
    return "📷 O cliente enviou um álbum de fotos, que o WhatsApp oficial não entrega ao CRM. Peça para ele reenviar as fotos uma a uma.";
  }
  return "⚠️ O cliente enviou uma mensagem que o WhatsApp oficial não entrega ao CRM (ex.: visualização única, enquete). Peça para ele reenviar como texto, foto ou áudio comum.";
};

const parseIncomingMessage = (
  msg: any,
  { eco = false }: { eco?: boolean } = {}
): ConteudoRecebido => {
  switch (msg.type) {
    case "text":
      return { body: msg.text?.body || "" };
    case "button":
      return { body: msg.button?.text || "" };
    case "interactive":
      return {
        body:
          msg.interactive?.button_reply?.title ||
          msg.interactive?.list_reply?.title ||
          ""
      };
    case "image":
    case "video":
    case "audio":
    case "document":
    case "sticker": {
      const payload = msg[msg.type];
      return {
        body: payload?.caption || "",
        media: {
          mediaType: msg.type === "sticker" ? "image" : msg.type,
          mediaId: payload?.id,
          caption: payload?.caption
        }
      };
    }
    /*
     * O CORPO continua sendo a URL do Google Maps, e isso não é inércia.
     *
     * São 1.281 mensagens de localização em 13 empresas gravadas assim desde
     * 21/02, e o corpo é lido pela prévia da lista de atendimentos, pelo card
     * do Kanban, pelo Painel "Ao vivo" e pelo PDF da conversa. Trocá-lo por
     * JSON consertaria o desenho e quebraria o passado de uma vez.
     *
     * O que era JOGADO FORA — o `name` e o `address` que a Meta manda — passa a
     * ir em `dataJson`, ao lado. Mensagem antiga vira card com as coordenadas;
     * mensagem nova, card com nome e endereço. Quem lê é
     * `helpers/localizacaoDaMensagem` no frontend.
     */
    case "location": {
      const loc = msg.location || {};
      const nome = (loc.name || "").trim();
      const endereco = (loc.address || "").trim();

      return {
        body: `https://maps.google.com/maps?q=${loc.latitude},${loc.longitude}`,
        // Só grava quando há o que guardar: `{}` em toda localização seria
        // ruído numa coluna que quase ninguém usa.
        ...(nome || endereco
          ? { dados: JSON.stringify({ nome, endereco }) }
          : {})
      };
    }
    case "contacts":
      return { body: JSON.stringify(msg.contacts) };

    /*
     * Reação — e este ramo NÃO é mais alcançado pelo webhook oficial.
     *
     * Desde 2026-08-27 a reação é colada na mensagem original por
     * `AplicarReacao`, que roda antes do parser e devolve `true` para todo
     * `type === "reaction"`. O balão solto "Reagiu com 👍" foi justamente o
     * defeito que aquele serviço veio remover.
     *
     * Fica aqui como rede: qualquer caminho futuro que chame este parser sem
     * passar por lá continua produzindo uma frase legível em vez de um balão
     * em branco. Emoji vazio quer dizer que a pessoa TIROU a reação — a Meta
     * manda o mesmo tipo para pôr e para tirar.
     */
    case "reaction":
      return {
        body: msg.reaction?.emoji
          ? `Reagiu com ${msg.reaction.emoji}`
          : "Removeu a reação"
      };

    /*
     * Pedido pelo catálogo do WhatsApp. Só o resumo: o payload traz a lista de
     * produtos, e despejá-la crua encheria o balão.
     */
    case "order": {
      const itens = msg.order?.product_items?.length || 0;
      return {
        body: `Pedido pelo catálogo com ${itens} ${
          itens === 1 ? "item" : "itens"
        }`
      };
    }

    // Aviso da própria plataforma (o cliente trocou de número, por exemplo).
    case "system":
      return { body: msg.system?.body || "Aviso do WhatsApp" };

    /*
     * A própria Meta dizendo que não sabe entregar aquele tipo. O motivo vem
     * em `errors[]` e é o que explica ao atendente por que a conversa tem um
     * buraco — sem ele, a pessoa vê "não suportada" e não sabe se perdeu algo
     * importante.
     */
    case "unsupported": {
      const motivo =
        msg.errors?.[0]?.error_data?.details || msg.errors?.[0]?.title;

      /*
       * O payload vai para o log, como no `default`.
       *
       * Sem isto não há como saber O QUE o cliente mandou. Medido em
       * 2026-08-24: **166 destas em 15 empresas** desde 20/08, e a frase que a
       * Meta devolve ("Message type is currently not supported") não diz o
       * tipo. Foi justamente o log do `default` que permitiu diagnosticar o
       * `edit` e o `revoke` no mesmo dia — este ramo era o único ponto cego.
       *
       * **`unsupported.type` e o `code` vão NA FRENTE, e não é estilo.** Eles
       * ficam no FIM do payload, exatamente onde o corte de 600 caracteres
       * bate: a primeira ocorrência real em produção saiu truncada em
       * `"unsupported":{"type":"unk` — o log existia e escondia justamente a
       * resposta que ele foi criado para dar.
       *
       * O que a primeira leitura ensinou: no código **131060** ("This message
       * is unavailable") a Meta manda `type: "unknown"` — ela própria não sabe
       * dizer o tipo. Nesse caso não há o que tratar do nosso lado.
       *
       * WARN e não INFO: é volume baixo e é a única pista que existe. Se um dia
       * virar enxurrada, o certo é tratar o tipo, não baixar o nível do log.
       */
      const tipoReal =
        msg.unsupported?.raw_type || msg.unsupported?.type || "não informado";
      const codigo = msg.errors?.[0]?.code ?? "sem código";

      logger.warn(
        `[oficial] mensagem "unsupported" recebida (id ${msg.id}) — tipo: ${tipoReal}, código: ${codigo}, motivo: ${
          motivo || "não informado"
        }. Payload: ${JSON.stringify(msg).slice(0, 600)}`
      );

      return { body: avisoDeNaoSuportada(tipoReal, eco), avisoDoCrm: true };
    }

    default:
      // NUNCA em silêncio. Foi o silêncio daqui que deixou 200 balões em
      // branco por dia passarem despercebidos por meses.
      logger.warn(
        `[oficial] tipo de mensagem recebida não tratado: "${
          msg.type
        }" (id ${msg.id}). Payload: ${JSON.stringify(msg).slice(0, 600)}`
      );
      return {
        body: `Mensagem de tipo "${msg.type}" ainda não exibida pelo CRM`,
        avisoDoCrm: true
      };
  }
};

export default parseIncomingMessage;
