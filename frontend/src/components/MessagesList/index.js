import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useReducer,
  useRef,
  useContext,
  useMemo,
} from "react";

import { parseISO, format } from "date-fns";
import { rotuloDoDia, abreDiaNovo, dataEHoraCompletas } from "../../helpers/diaDaConversa";
import clsx from "clsx";

import { green } from "@material-ui/core/colors";
import {
  Button,
  CircularProgress,
  Divider,
  IconButton,
  makeStyles,
  Tooltip,
} from "@material-ui/core";

import {
  AccessTime,
  Block,
  Done,
  DoneAll,
  ErrorOutline,
  ExpandMore,
  GetApp,
} from "@material-ui/icons";

import MarkdownWrapper from "../MarkdownWrapper";
import MessageAuthorBadge from "../MessageAuthorBadge";
import MessageReactions from "../MessageReactions";
import ModalImageCors from "../ModalImageCors";
import MessageOptionsMenu from "../MessageOptionsMenu";
import whatsBackground from "../../assets/wa-background.png";
import LocationPreview from "../LocationPreview";
import SharedContactCard from "../SharedContactCard";
import LocationCard from "../LocationCard";
import CarouselMessage, { cardsDaMensagem } from "../CarouselMessage";
import {
  lerContatosCompartilhados,
  resumoDeContatos,
} from "../../helpers/contatoCompartilhado";
import lerLocalizacao, {
  previaDaLocalizacao,
} from "../../helpers/localizacaoDaMensagem";

import whatsBackgroundDark from "../../assets/wa-background-dark.png"; //DARK MODE PLW DESIGN//

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { toast } from "react-toastify";
import { gruposDeMidia } from "../../helpers/gruposDeMidia";
import { SocketContext } from "../../context/Socket/SocketContext";
import { i18n } from "../../translate/i18n";
import TicketEventMarker from "../TicketEventMarker";
import InternalNoteBubble from "../InternalNoteBubble";
import { notaInternaLigada } from "../../hooks/useEscolhaDeAtendente";
import AudioTranscription from "../AudioTranscription";

// Mídia do canal oficial ainda sem arquivo (ver `checkMessageMedia`).
const TIPOS_COM_ARQUIVO = ["image", "audio", "video", "document", "sticker"];
const aguardandoMidia = (message) =>
  !message.mediaUrl && TIPOS_COM_ARQUIVO.includes(message.mediaType);

const useStyles = makeStyles((theme) => ({
  // "Baixar as N fotos": fica logo abaixo da última foto da leva, do mesmo
  // lado do balão, como no WhatsApp Web.
  levaDeMidia: {
    display: "flex",
    margin: "-2px 20px 6px",
  },
  levaDeMidiaDireita: {
    justifyContent: "flex-end",
  },
  botaoLeva: {
    textTransform: "none",
    fontSize: 12,
    borderRadius: 16,
    backgroundColor: theme.palette.superficie || theme.palette.background.paper,
  },
  // A mensagem que a busca da conversa acabou de mostrar.
  destaqueBusca: {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: 2,
  },
  messagesListWrapper: {
    overflow: "hidden",
    position: "relative",
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    width: "100%",
    minWidth: 300,
    minHeight: 200,
  },

  messagesList: {
    backgroundColor: theme.mode === 'light' ? "#F2F0EA" : theme.palette.canvas,
    display: "flex",
    flexDirection: "column",
    flexGrow: 1,
    padding: "20px 20px 20px 20px",
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },

  circleLoading: {
    color: green[500],
    position: "absolute",
    opacity: "70%",
    top: 0,
    left: "50%",
    marginTop: 12,
  },

  /*
   * Espaço embaixo para o selo de reação, que fica pendurado na quina do
   * balão. Sem isto ele cobriria a mensagem seguinte — e só nas conversas com
   * reação, que é o tipo de defeito que aparece em uma tela e não na outra.
   *
   * A margem entra SÓ quando há reação: aplicá-la sempre afastaria todas as
   * mensagens da conversa para acomodar algo que quase nenhuma tem.
   */
  temReacao: {
    marginBottom: 14,
  },

  messageLeft: {
    marginRight: 20,
    marginTop: 2,
    minWidth: 100,
    maxWidth: 600,
    height: "auto",
    display: "block",
    position: "relative",
    "&:hover #messageActionsButton": {
      display: "flex",
      position: "absolute",
      top: 0,
      right: 0,
    },

    whiteSpace: "pre-wrap",
    backgroundColor: theme.mode === "light" ? "#FFFFFF" : theme.palette.superficie,
    color: theme.mode === "light" ? "#2A2A33" : theme.palette.tinta,
    alignSelf: "flex-start",
    borderTopLeftRadius: 4,
    borderTopRightRadius: 16,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    border: theme.mode === "light" ? "1px solid #ECE9E2" : `1px solid ${theme.palette.borda}`,
    paddingLeft: 5,
    paddingRight: 5,
    paddingTop: 5,
    paddingBottom: 0,
    boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
  },

  /*
   * O bloco da mensagem citada, no formato do WhatsApp: fio colorido na
   * lateral, autor em destaque e o texto embaixo.
   *
   * A margem era `-3px -80px 6px -6px` — 80px NEGATIVOS à direita, que faziam
   * o bloco estourar para fora do balão e ficar por baixo do horário. No
   * WhatsApp a citação vive DENTRO do balão e nunca é mais larga que ele.
   */
  quotedContainerLeft: {
    margin: "0 0 4px 0",
    overflow: "hidden",
    backgroundColor: theme.mode === "light" ? "#F2F0EA" : theme.palette.canvas,
    borderRadius: 6,
    display: "flex",
    position: "relative",
    cursor: "pointer",
    maxWidth: "100%",
  },

  quotedMsg: {
    padding: "6px 10px",
    minWidth: 0,
    flex: 1,
    height: "auto",
    display: "block",
    whiteSpace: "pre-wrap",
    overflow: "hidden",
  },

  /*
   * De quem é a mensagem citada. O WhatsApp escreve "Você" quando a citada é
   * nossa — antes daqui o CRM simplesmente não mostrava nome nenhum nesse
   * caso, e as duas pontas da conversa ficavam iguais.
   */
  quotedAuthor: {
    display: "block",
    fontWeight: 600,
    fontSize: 13,
    marginBottom: 2,
    color: theme.palette.primary.main,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },

  /*
   * O TEXTO da mensagem citada — que era o que faltava.
   *
   * `renderQuotedMessage` tratava áudio, vídeo, documento, imagem e contato,
   * e não renderizava o `body` em lugar nenhum: citar uma mensagem de texto
   * (o caso mais comum de todos) mostrava um bloco com o nome e mais nada.
   *
   * Duas linhas no máximo, como o WhatsApp: a citação é referência, não
   * releitura — um parágrafo inteiro citado empurraria a resposta para fora
   * da tela.
   */
  quotedBody: {
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    fontSize: 13,
    lineHeight: 1.35,
    color: theme.mode === "light" ? "#5A5A63" : theme.palette.tintaSuave,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },

  quotedSideColorLeft: {
    flex: "none",
    width: "4px",
    backgroundColor: theme.palette.primary.main,
  },

  messageRight: {
    marginLeft: 20,
    marginTop: 2,
    minWidth: 100,
    maxWidth: 600,
    height: "auto",
    display: "block",
    position: "relative",
    "&:hover #messageActionsButton": {
      display: "flex",
      position: "absolute",
      top: 0,
      right: 0,
    },

    whiteSpace: "pre-wrap",
    backgroundColor: theme.mode === "light" ? "#ECE7FB" : "#38305C",
    color: theme.mode === "light" ? "#2A2A33" : theme.palette.tinta,
    alignSelf: "flex-end",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 4,
    border: theme.mode === "light" ? "1px solid #DED5F7" : "1px solid #4A3D7A",
    paddingLeft: 5,
    paddingRight: 5,
    paddingTop: 5,
    paddingBottom: 0,
    boxShadow: "0 1px 2px rgba(104,46,227,0.08)",
  },

  quotedContainerRight: {
    margin: "0 0 4px 0",
    overflowY: "hidden",
    backgroundColor: theme.mode === "light" ? "#DED5F7" : "#2E2550",
    borderRadius: 6,
    display: "flex",
    position: "relative",
    cursor: "pointer",
    maxWidth: "100%",
  },

  quotedMsgRight: {
    padding: 10,
    maxWidth: 300,
    height: "auto",
    whiteSpace: "pre-wrap",
  },

  quotedSideColorRight: {
    flex: "none",
    width: "4px",
    backgroundColor: theme.palette.primary.main,
  },

  messageActionsButton: {
    display: "none",
    position: "relative",
    color: theme.mode === "light" ? "#8A8A93" : theme.palette.tintaSuave,
    zIndex: 1,
    backgroundColor: "inherit",
    opacity: "90%",
    "&:hover, &.Mui-focusVisible": { backgroundColor: "inherit" },
  },

  messageContactName: {
    display: "flex",
    color: theme.palette.primary.main,
    fontWeight: 600,
  },

  textContentItem: {
    overflowWrap: "break-word",
    padding: "3px 80px 6px 6px",
  },
  
  textContentItemEdited: {
    overflowWrap: "break-word",
    padding: "3px 120px 6px 6px",
  },

  textContentItemDeleted: {
    fontStyle: "italic",
    // Era preto a 36%: sobre a bolha escura o aviso de mensagem apagada
    // simplesmente não aparecia.
    color: theme.palette.tintaFraca,
    overflowWrap: "break-word",
    padding: "3px 80px 6px 6px",
  },

  messageMedia: {
    objectFit: "cover",
    width: 250,
    height: 200,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },

  timestamp: {
    fontSize: 11,
    position: "absolute",
    bottom: 0,
    right: 5,
    color: theme.mode === "light" ? "#8A8A93" : theme.palette.tintaSuave,
  },

  // Gruda no topo enquanto se rola, como o WhatsApp: o separador do dia
  // seguinte empurra o anterior. Fundo opaco, senão o texto das mensagens
  // passaria por baixo dele.
  dailyTimestamp: {
    position: "sticky",
    top: 6,
    zIndex: 2,
    textAlign: "center",
    alignSelf: "center",
    backgroundColor: theme.mode === "light" ? "#FFFFFF" : theme.palette.superficie,
    border: theme.mode === "light" ? "1px solid #ECE9E2" : `1px solid ${theme.palette.borda}`,
    margin: "10px auto",
    borderRadius: "16px",
    boxShadow: "0 1px 2px rgba(0,0,0,0.06)",
    width: "fit-content",
  },

  dailyTimestampText: {
    color: theme.mode === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
    padding: "4px 12px",
    fontSize: 12,
    fontWeight: 500,
    whiteSpace: "nowrap",
  },

  ackIcons: {
    fontSize: 18,
    verticalAlign: "middle",
    marginLeft: 4,
  },

  deletedIcon: {
    fontSize: 18,
    verticalAlign: "middle",
    marginRight: 4,
  },

  ackDoneAllIcon: {
    color: green[500],
    fontSize: 18,
    verticalAlign: "middle",
    marginLeft: 4,
  },

  ackFailedIcon: {
    color: "#D14343",
    fontSize: 18,
    verticalAlign: "middle",
    marginLeft: 4,
  },

  /*
   * O motivo da recusa, escrito dentro do balão que falhou.
   *
   * Não é tooltip: o `ack 0` já tinha um, e ninguém passa o mouse numa
   * mensagem que acredita ter enviado. Quem precisa da informação não sabe
   * que ela existe — por isso ela fica visível, colada na mensagem que não
   * saiu.
   */
  falhaDeEnvio: {
    display: "flex",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 6,
    paddingTop: 6,
    borderTop: `1px solid ${
      theme.mode === "light" ? "rgba(209,67,67,0.25)" : "rgba(244,67,54,0.35)"
    }`,
    color: theme.mode === "light" ? "#A32B2B" : "#F2A6A6",
    fontSize: 12,
    lineHeight: 1.35,
    fontWeight: 500,
  },

  falhaDeEnvioIcone: {
    fontSize: 15,
    marginTop: 1,
    flexShrink: 0,
  },

  downloadMedia: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "inherit",
    padding: 10,
  },

  // Mídia que veio na importação do histórico do celular sem o arquivo: a Meta
  // só entrega o arquivo das mensagens dos últimos 14 dias. Dizer isso é melhor
  // do que um balão vazio, que lê como defeito.
  midiaNaoSincronizada: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 8px",
    color: theme.palette.tintaFraca,
    fontSize: 13,
    fontStyle: "italic",
  },
}));

const reducer = (state, action) => {
  if (action.type === "LOAD_MESSAGES") {
    const messages = action.payload;
    const newMessages = [];

    messages.forEach((message) => {
      const messageIndex = state.findIndex((m) => m.id === message.id);
      if (messageIndex !== -1) {
        state[messageIndex] = message;
      } else {
        newMessages.push(message);
      }
    });

    return [...newMessages, ...state];
  }

  if (action.type === "ADD_MESSAGE") {
    const newMessage = action.payload;
    const messageIndex = state.findIndex((m) => m.id === newMessage.id);

    if (messageIndex !== -1) {
      state[messageIndex] = newMessage;
    } else {
      state.push(newMessage);
    }

    return [...state];
  }

  if (action.type === "UPDATE_MESSAGE") {
    const messageToUpdate = action.payload;
    const messageIndex = state.findIndex((m) => m.id === messageToUpdate.id);

    if (messageIndex !== -1) {
      /*
       * MESCLA, nunca substitui.
       *
       * Oito lugares emitem `appMessage` além da criação — o ack do canal
       * oficial, o do iaSolution, a transcrição de áudio, a edição e a remoção
       * do cliente, o uazapi, o hub — e a maioria manda a mensagem CRUA, sem
       * os `include` que o `CreateMessageService` usa. Substituindo, o
       * primeiro desses eventos apaga da tela tudo que não veio no payload.
       *
       * Foi assim que a citação sumia: o balão nascia com `quotedMsg` e, um
       * ou dois segundos depois, o `sent` da Meta chegava sem ela e a
       * apagava. A pessoa via a mensagem citada aparecer e desaparecer, e só o
       * F5 — que relê do banco, com include — a trazia de volta.
       *
       * A alternativa seria pôr o include nos oito emissores. Além de oito
       * lugares para divergir, sairia caro onde mais dói: cada mensagem
       * enviada gera três webhooks de status (sent, delivered, read), e são
       * milhares por dia.
       *
       * É o mesmo defeito que a foto do atendente já documentou, do outro
       * lado: lá a decisão foi mandar o objeto inteiro porque o emissor era
       * UM. Aqui são oito, e quem tem de ceder é o reducer.
       */
      state[messageIndex] = { ...state[messageIndex], ...messageToUpdate };
    }

    return [...state];
  }

  if (action.type === "RESET") {
    return [];
  }

  /*
   * A página 1 fresca SUBSTITUI o que está na tela. Ela pode ter sido pintada
   * antes com a cópia guardada (`ultimaPaginaDeMensagens`), e o
   * `LOAD_MESSAGES` põe o que não conhece NO TOPO — certo para páginas
   * antigas, errado para as mensagens que chegaram depois da cópia.
   */
  if (action.type === "REPLACE_MESSAGES") {
    return [...action.payload];
  }
};

/*
 * A última página 1 de cada conversa aberta, fora do componente: reabrir uma
 * conversa mostra na hora o que se viu da última vez, e a resposta do servidor
 * troca pela versão nova (REPLACE_MESSAGES) assim que chega. Por empresa, teto
 * de 40 conversas; é memória do processo, some no F5.
 */
const ultimaPaginaDeMensagens = new Map();
const TETO_DE_CONVERSAS_GUARDADAS = 40;

const guardarPaginaDeMensagens = (chave, valor) => {
  if (ultimaPaginaDeMensagens.has(chave)) ultimaPaginaDeMensagens.delete(chave);
  ultimaPaginaDeMensagens.set(chave, valor);
  if (ultimaPaginaDeMensagens.size > TETO_DE_CONVERSAS_GUARDADAS) {
    ultimaPaginaDeMensagens.delete(ultimaPaginaDeMensagens.keys().next().value);
  }
};

const MessagesList = ({
  ticket,
  ticketId,
  isGroup,
  espiando = false,
  alvoDaBusca = null,
}) => {
  const classes = useStyles();

  const [messagesList, dispatch] = useReducer(reducer, []);
  const [pageNumber, setPageNumber] = useState(1);
  // Busca na conversa: a mensagem a mostrar, a que está em destaque e quanto
  // a lista já avançou além de `20 * página` depois de um salto.
  const [irPara, setIrPara] = useState(null);
  const [destaqueId, setDestaqueId] = useState(null);
  const deslocamentoRef = useRef(0);
  const pageNumberRef = useRef(1);
  const listaAtualRef = useRef([]);
  pageNumberRef.current = pageNumber;
  listaAtualRef.current = messagesList;
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  /*
   * A tela foi pintada com a cópia guardada e a página 1 fresca ainda não
   * chegou. Enquanto isso, NADA de pedir a página 2: pedir troca o
   * `pageNumber`, a limpeza do efeito cancela o pedido da página 1 antes de
   * ele sair, e a conversa fica parada na cópia — sem as mensagens que
   * chegaram depois dela, até alguém dar F5 (RC Tech, 2026-10-22). A cópia
   * com imagem ainda carregando não enche a tela, e é aí que o preenchimento
   * automático pedia a página 2 no mesmo instante.
   */
  const aguardandoPaginaFresca = useRef(false);
  const lastMessageRef = useRef();
  const listaRef = useRef(null);
  const [eventos, setEventos] = useState([]);
  // Notas internas do atendimento (2026-12-04), costuradas na conversa como
  // os marcadores. Só com "Nota interna na conversa" ligado.
  const [notas, setNotas] = useState([]);
  const [transcricaoDisponivel, setTranscricaoDisponivel] = useState(false);
  // Altura do conteúdo antes de receber as mensagens antigas, para devolver a
  // rolagem ao ponto em que a pessoa estava lendo.
  const alturaAntesDoPrepend = useRef(null);

  const [selectedMessage, setSelectedMessage] = useState({});
  const [anchorEl, setAnchorEl] = useState(null);
  const messageOptionsMenuOpen = Boolean(anchorEl);
  const currentTicketId = useRef(ticketId);

  const socketManager = useContext(SocketContext);

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
    // Sem zerar aqui, um ticket curto herda o hasMore do anterior e a tela
    // pede uma página que não existe.
    setHasMore(false);
    deslocamentoRef.current = 0;
    setIrPara(null);
    setDestaqueId(null);

    currentTicketId.current = ticketId;
  }, [ticketId]);

  useEffect(() => {
    const chaveGuardada =
      ticketId !== undefined && pageNumber === 1 && deslocamentoRef.current === 0
        ? `${localStorage.getItem("companyId")}:${ticketId}`
        : null;
    const guardada = chaveGuardada
      ? ultimaPaginaDeMensagens.get(chaveGuardada)
      : null;
    aguardandoPaginaFresca.current = !!guardada;
    if (guardada) {
      // Pinta na hora; a resposta abaixo troca pela versão nova.
      dispatch({ type: "REPLACE_MESSAGES", payload: guardada.messages });
      setHasMore(guardada.hasMore);
      setLoading(false);
      scrollToBottom();
    } else {
      setLoading(true);
    }
    const delayDebounceFn = setTimeout(() => {
      const fetchMessages = async () => {
        // O componente é montado antes de o ticket chegar (ticket = {}), e
        // sair daqui sem desligar o loading o deixava preso em true — com ele
        // ligado, nem a rolagem nem o preenchimento automático carregam nada.
        if (ticketId === undefined) {
          aguardandoPaginaFresca.current = false;
          setLoading(false);
          return;
        }
        try {
          const { data } = await api.get("/messages/" + ticketId, {
            // `espiar` impede o backend de marcar a conversa como lida — ver
            // o MessageController. So o dialogo de espiar manda isto.
            params: {
              pageNumber,
              ...(espiando ? { espiar: true } : {}),
              // Depois de saltar até uma mensagem antiga a lista já tem mais
              // que `20 * página`: a próxima página começa onde a lista parou.
              ...(deslocamentoRef.current > 0
                ? { offset: deslocamentoRef.current + 20 * (pageNumber - 1) }
                : {}),
            },
          });

          if (currentTicketId.current === ticketId) {
            if (chaveGuardada) aguardandoPaginaFresca.current = false;
            if (chaveGuardada) {
              guardarPaginaDeMensagens(chaveGuardada, {
                messages: data.messages,
                hasMore: data.hasMore,
              });
              // Página 1: substitui (pode haver a cópia guardada na tela).
              dispatch({ type: "REPLACE_MESSAGES", payload: data.messages });
            } else {
              dispatch({ type: "LOAD_MESSAGES", payload: data.messages });
            }
            setHasMore(data.hasMore);
            setLoading(false);
          }

          if (pageNumber === 1 && data.messages.length > 1) {
            scrollToBottom();
          }
        } catch (err) {
          // Falhou: a cópia fica na tela, e rolar volta a poder pedir mais.
          if (currentTicketId.current === ticketId) {
            aguardandoPaginaFresca.current = false;
          }
          setLoading(false);
          toastError(err);
        }
      };
      fetchMessages();
      // A primeira página sai na hora (ver o comentário no componente Ticket).
      // A espera fica só para a rolagem, que dispara páginas em sequência.
    }, pageNumber === 1 ? 0 : 500);
    return () => {
      clearTimeout(delayDebounceFn);
    };
  }, [pageNumber, ticketId]);

  /*
   * A linha do tempo do atendimento (aceitar, transferir, mudar de etapa,
   * finalizar). Rota própria e SEM paginação: os acontecimentos de um
   * atendimento se contam nos dedos, enquanto as mensagens chegam aos
   * milhares — casar duas paginações na mesma tela para intercalar por data
   * seria muito trabalho para um problema que não existe.
   */
  /*
   * O serviço de transcrição está configurado nesta instalação? Sem ele o
   * botão não é desenhado — seria um clique que sempre falha. Uma vez por
   * montagem: a resposta não muda enquanto o backend não reinicia.
   */
  useEffect(() => {
    let vivo = true;
    api
      .get("/messages-transcription/config")
      .then(({ data }) => {
        if (vivo) setTranscricaoDisponivel(!!data?.disponivel);
      })
      .catch(() => {
        // Backend antigo não conhece a rota: o botão simplesmente não aparece.
        if (vivo) setTranscricaoDisponivel(false);
      });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    if (!ticketId) return;
    let vivo = true;

    (async () => {
      try {
        const { data } = await api.get(`/tickets/${ticketId}/events`);
        if (vivo) setEventos(Array.isArray(data) ? data : []);
      } catch (err) {
        // A conversa é o conteúdo; a movimentação é contexto. Falhar aqui não
        // pode encher a tela de erro nem impedir a leitura das mensagens.
        setEventos([]);
      }
    })();

    return () => {
      vivo = false;
    };
  }, [ticketId]);

  useEffect(() => {
    setNotas([]);
    if (!ticketId) return undefined;
    let vivo = true;
    (async () => {
      try {
        if (!(await notaInternaLigada())) return;
        const { data } = await api.get("/ticket-notes/list", {
          params: { ticketId },
        });
        if (vivo) setNotas(Array.isArray(data) ? data : []);
      } catch (err) {
        // A nota é contexto; falhar aqui não impede ler a conversa.
      }
    })();
    return () => {
      vivo = false;
    };
  }, [ticketId]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    // `ticketId`, e não `ticket.id`: a lista pode começar a carregar antes de o
    // atendimento chegar (ver `Ticket`), e o `ticket` ainda seria o anterior.
    socket.on("ready", () => socket.emit("joinChatBox", `${ticketId}`));

    socket.on(`company-${companyId}-ticketEvent`, (data) => {
      if (
        data.action !== "create" ||
        data.event?.ticketId !== currentTicketId.current
      ) {
        return;
      }
      // Substitui quando o id já está na lista: o socket pode repetir, e um
      // marcador duplicado no meio da conversa se lê como duas transferências.
      setEventos((atuais) =>
        atuais.some((e) => e.id === data.event.id)
          ? atuais
          : [...atuais, data.event]
      );
    });

    /*
     * O socket caiu e voltou: as mensagens que chegaram nesse intervalo não
     * são reenviadas. Busca a página mais recente e encaixa o que faltar —
     * `ADD_MESSAGE` acrescenta no fim as novas e só atualiza as que já estão.
     */
    socket.onReconnect(async () => {
      const conversa = currentTicketId.current;
      if (!conversa) return;
      try {
        const { data } = await api.get("/messages/" + conversa, {
          params: { pageNumber: 1, ...(espiando ? { espiar: true } : {}) },
        });
        if (currentTicketId.current !== conversa) return;
        (data.messages || []).forEach((mensagem) =>
          dispatch({ type: "ADD_MESSAGE", payload: mensagem })
        );
        scrollToBottom();
      } catch (err) {
        // Sem aviso: a próxima mensagem que chegar pelo socket segue valendo.
      }
    });

    socket.on(`company-${companyId}-ticketNote`, async (data) => {
      if (Number(data?.ticketId) !== Number(currentTicketId.current)) return;
      if (data.action === "delete") {
        setNotas((atuais) => atuais.filter((n) => n.id !== data.id));
        return;
      }
      if (data.action === "create" && data.note) {
        if (!(await notaInternaLigada())) return;
        setNotas((atuais) =>
          atuais.some((n) => n.id === data.note.id) ? atuais : [...atuais, data.note]
        );
        scrollToBottom();
      }
    });

    socket.on(`company-${companyId}-appMessage`, (data) => {
      if (data.action === "create" && data.message.ticketId === currentTicketId.current) {
        dispatch({ type: "ADD_MESSAGE", payload: data.message });
        scrollToBottom();
      }

      if (data.action === "update" && data.message.ticketId === currentTicketId.current) {
        dispatch({ type: "UPDATE_MESSAGE", payload: data.message });
      }
    });

    return () => {
      socket.disconnect();
    };
    // Sem `ticket`: o objeto é trocado a cada atualização do atendimento (várias
    // por mensagem), e cada troca fazia leaveChatBox + joinChatBox. O servidor
    // tira da sala na hora e só devolve depois de uma consulta ao banco — a
    // mensagem emitida nesse vão não chegava à conversa aberta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, socketManager]);

  const loadMore = useCallback(() => {
    if (aguardandoPaginaFresca.current) return;
    const lista = listaRef.current;
    // Guarda a altura de agora: quando as antigas entrarem no topo, a rolagem
    // volta para o ponto em que a pessoa estava, em vez de saltar.
    alturaAntesDoPrepend.current = lista ? lista.scrollHeight : null;
    setPageNumber((prevPageNumber) => prevPageNumber + 1);
  }, []);

  const scrollToBottom = () => {
    if (lastMessageRef.current) {
      lastMessageRef.current.scrollIntoView({});
    }
  };

  /*
   * Levar a pessoa até uma mensagem achada pela busca.
   *
   * A lista só cresce a partir da mais nova (20 por página). Se a mensagem já
   * está na tela, basta rolar; senão o servidor devolve a conversa do fim até
   * ela (`ate`) e a lista a recebe de uma vez — buscar página a página até
   * achá-la seriam dezenas de pedidos numa conversa longa.
   */
  const saltarPara = useCallback(
    async (id) => {
      if (listaAtualRef.current.some((m) => m.id === id)) {
        setIrPara({ id });
        return;
      }

      setLoading(true);
      try {
        const { data } = await api.get("/messages/" + ticketId, {
          params: { ate: id, ...(espiando ? { espiar: true } : {}) },
        });
        // Trocou de conversa no meio do pedido: o resultado não é desta tela.
        if (currentTicketId.current !== ticketId) return;

        // A próxima página de antigas começa onde esta terminou (ver o
        // `offset` do efeito de busca acima).
        deslocamentoRef.current = Math.max(
          0,
          data.messages.length - 20 * pageNumberRef.current
        );
        dispatch({ type: "LOAD_MESSAGES", payload: data.messages });
        setHasMore(data.hasMore);
        setIrPara({ id });
      } catch (err) {
        toastError(err);
      } finally {
        setLoading(false);
      }
    },
    [ticketId, espiando]
  );

  useEffect(() => {
    if (alvoDaBusca?.id) saltarPara(alvoDaBusca.id);
    // Só o pedido novo dispara; `saltarPara` muda com a conversa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alvoDaBusca]);

  // Rola até a mensagem assim que ela estiver desenhada (o salto traz
  // mensagens novas, e o elemento só existe depois do render).
  useEffect(() => {
    if (!irPara || !listaRef.current) return;
    const el = listaRef.current.querySelector(`[id="msg-${irPara.id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    setDestaqueId(irPara.id);
    setIrPara(null);
  }, [irPara, messagesList]);

  // O destaque some sozinho: é um "olhe aqui", não um estado permanente.
  useEffect(() => {
    if (!destaqueId) return undefined;
    const t = setTimeout(() => setDestaqueId(null), 2500);
    return () => clearTimeout(t);
  }, [destaqueId]);

  // O evento de rolagem era o ÚNICO gatilho para buscar as mensagens
  // anteriores, e a lista carrega 20 por vez. Numa conversa cuja última página
  // cabe inteira na tela não há barra de rolagem — sem evento, a página 2 nunca
  // era pedida: a conversa começava no meio e não havia nada que a pessoa
  // pudesse fazer para ver o resto. Conferido em producao num ticket de 29
  // mensagens: apareciam as 20 últimas e as 9 primeiras eram inalcançáveis.
  useLayoutEffect(() => {
    const lista = listaRef.current;
    if (!lista) return;

    if (alturaAntesDoPrepend.current !== null) {
      lista.scrollTop = lista.scrollHeight - alturaAntesDoPrepend.current;
      alturaAntesDoPrepend.current = null;
    }

    // clientHeight zerado e container ainda sem layout; medir ali daria
    // "não rola" para qualquer conversa e baixaria o histórico inteiro de uma
    // vez, que é justamente o que a paginação existe para evitar.
    if (loading || !hasMore || lista.clientHeight === 0) return;

    if (lista.scrollHeight <= lista.clientHeight) {
      loadMore();
    }
  }, [messagesList, loading, hasMore, loadMore]);

  const handleScroll = (e) => {
    if (!hasMore) return;
    const { scrollTop } = e.currentTarget;

    if (scrollTop === 0 && listaRef.current) {
      listaRef.current.scrollTop = 1;
    }

    if (loading) {
      return;
    }

    if (scrollTop < 50) {
      loadMore();
    }
  };

  const handleOpenMessageOptionsMenu = (e, message) => {
    setAnchorEl(e.currentTarget);
    setSelectedMessage(message);
  };

  const handleCloseMessageOptionsMenu = (e) => {
    setAnchorEl(null);
  };

  const checkMessageMedia = (message) => {
    if (aguardandoMidia(message)) {
      // Canal oficial: a mensagem nasce antes de o arquivo chegar da Meta e
      // ganha o `mediaUrl` por um `update` logo depois. Passados 2 minutos
      // sem ele, o download não vai mais acontecer (o servidor caiu no meio).
      const recente =
        Date.now() - new Date(message.createdAt).getTime() < 2 * 60 * 1000;
      return (
        <div className={classes.midiaNaoSincronizada}>
          {recente ? (
            <CircularProgress size={14} />
          ) : (
            <Block fontSize="small" />
          )}
          {recente ? "Carregando mídia..." : "Mídia indisponível"}
        </div>
      );
    }

    if (message.mediaType === "locationMessage" && message.body.split('|').length >= 2) {
      let locationParts = message.body.split('|')
      let imageLocation = locationParts[0]
      let linkLocation = locationParts[1]

      let descriptionLocation = null

      if (locationParts.length > 2)
        descriptionLocation = message.body.split('|')[2]

      return <LocationPreview image={imageLocation} link={linkLocation} description={descriptionLocation} />
    }
    /* else if (message.mediaType === "vcard") {
      let array = message.body.split("\n");
      let obj = [];
      let contact = "";
      for (let index = 0; index < array.length; index++) {
        const v = array[index];
        let values = v.split(":");
        for (let ind = 0; ind < values.length; ind++) {
          if (values[ind].indexOf("+") !== -1) {
            obj.push({ number: values[ind] });
          }
          if (values[ind].indexOf("FN") !== -1) {
            contact = values[ind + 1];
          }
        }
      }
      return <VcardPreview contact={contact} numbers={obj[0].number} />
    } */
    /*else if (message.mediaType === "multi_vcard") {
      console.log("multi_vcard")
      console.log(message)
    	
      if(message.body !== null && message.body !== "") {
        let newBody = JSON.parse(message.body)
        return (
          <>
            {
            newBody.map(v => (
              <VcardPreview contact={v.name} numbers={v.number} />
            ))
            }
          </>
        )
      } else return (<></>)
    }*/
    else if (message.mediaType === "media_placeholder") {
      // Importação do histórico: a Meta só manda o arquivo das mensagens dos
      // últimos 14 dias. Sem isto, a mensagem apareceria em branco.
      return (
        <div className={classes.midiaNaoSincronizada}>
          <Block fontSize="small" />
          Mídia não sincronizada do histórico
        </div>
      );
    } else if (message.mediaType === "image") {
      return <ModalImageCors imageUrl={message.mediaUrl} />;
    } else if (message.mediaType === "audio") {
      return (
        <>
          <audio controls>
            <source src={message.mediaUrl} type="audio/ogg"></source>
          </audio>
          <AudioTranscription
            message={message}
            disponivel={transcricaoDisponivel}
          />
        </>
      );
    } else if (message.mediaType === "video") {
      return (
        <video
          className={classes.messageMedia}
          src={message.mediaUrl}
          controls
        />
      );
    } else {
      return (
        <>
          <div className={classes.downloadMedia}>
            <Button
              startIcon={<GetApp />}
              color="primary"
              variant="outlined"
              target="_blank"
              href={message.mediaUrl}
            >
              {i18n.t("messagesList.header.buttons.download")}
            </Button>
          </div>
          <div style={{marginBottom: message.body === "" ? 8 : 0}}>
            <Divider />
          </div>
        </>
      );
    }
  };

  /**
   * O miolo do balão: o texto da mensagem — ou o card, quando o que chegou foi
   * um CONTATO compartilhado.
   *
   * Existe para os dois lados da conversa chamarem a mesma coisa. Eram duas
   * cópias da mesma linha (`<MarkdownWrapper>` no balão da esquerda e no da
   * direita), e das 633 mensagens de contato medidas em produção **339 são
   * nossas** — tratar só um lado deixaria metade delas mostrando o JSON cru.
   *
   * `lerContatosCompartilhados` devolve `null` para qualquer outra coisa, e é
   * ele que decide: aqui não há palpite sobre `mediaType`, porque as 633 estão
   * gravadas como `conversation`, indistinguíveis de texto para o banco.
   */
  const renderCorpoDaMensagem = (message) => {
    if (message.mediaType === "locationMessage") return null;

    const contatos = lerContatosCompartilhados(message.body);
    if (contatos) return <SharedContactCard contatos={contatos} />;

    /*
     * A LOCALIZAÇÃO segue o mesmo caminho do contato, e pelo mesmo motivo: o
     * CRM grava a URL do Google Maps no corpo e o balão mostrava o link cru.
     * São 1.281 mensagens em 13 empresas, **523 delas nossas** — tratar só o
     * lado recebido deixaria 40% mostrando a URL.
     *
     * `mediaType` não serve para decidir: as 1.281 estão gravadas como
     * `conversation`, indistinguíveis de texto para o banco. O
     * `locationMessage` do ramo acima é herança do Baileys e não tem UMA linha
     * no banco — quem decide aqui é o formato do corpo.
     */
    const localizacao = lerLocalizacao(message);
    if (localizacao) return <LocationCard localizacao={localizacao} />;

    // Template de carrossel: os cards moram em `dataJson`, e o corpo é o
    // texto principal.
    const cardsDoCarrossel = cardsDaMensagem(message);
    if (cardsDoCarrossel) {
      return <CarouselMessage cards={cardsDoCarrossel} corpo={message.body} />;
    }

    return <MarkdownWrapper>{message.body}</MarkdownWrapper>;
  };

  /**
   * Por que a mensagem não saiu, escrito no próprio balão.
   *
   * Só aparece com `ack === 0` E motivo conhecido — mensagem recusada antes de
   * 2026-08-17 não tem o motivo guardado, e escrever um palpite ali seria pior
   * do que o bloqueio vermelho sozinho.
   */
  const renderFalhaDeEnvio = (message) => {
    if (message.ack !== 0 || !message.failureReason) return null;

    return (
      <div className={classes.falhaDeEnvio} role="alert">
        <ErrorOutline className={classes.falhaDeEnvioIcone} />
        <span>{message.failureReason}</span>
      </div>
    );
  };

  const renderMessageAck = (message) => {
    // ack 0 = a operadora recusou. Antes isto não desenhava nada e a falha
    // ficava invisível: o atendente via a mensagem no histórico e acreditava
    // que tinha saído. Pior ainda, o canal oficial gravava `failed` como 5,
    // que pintava o tique VERDE DE LIDA numa mensagem que nunca chegou.
    if (message.ack === 0) {
      return (
        <Tooltip
          title={
            message.failureReason ||
            "Não entregue — a operadora recusou esta mensagem"
          }
        >
          <Block fontSize="small" className={classes.ackFailedIcon} />
        </Tooltip>
      );
    }
    if (message.ack === 1) {
      return <AccessTime fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 2) {
      return <Done fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 3) {
      return <DoneAll fontSize="small" className={classes.ackIcons} />;
    }
    if (message.ack === 4 || message.ack === 5) {
      return <DoneAll fontSize="small" className={classes.ackDoneAllIcon} />;
    }
  };

  /*
   * Separador de dias, como no WhatsApp ("Hoje", "Ontem", "Segunda-feira",
   * "12 de novembro"). A regra mora em helpers/diaDaConversa.
   *
   * Até 2026-11-17 a última mensagem da lista nunca ganhava separador: o
   * teste de troca de dia era `index < length - 1`, e a primeira mensagem do
   * dia, quando era a mais recente, aparecia sem data nenhuma acima dela.
   * Separador e âncora de rolagem agora saem juntos.
   */
  const renderDailyTimestamps = (message, index) => {
    const separador = abreDiaNovo(messagesList, index) ? (
      <div
        className={classes.dailyTimestamp}
        key={`timestamp-${message.id}`}
        role="separator"
        aria-label={rotuloDoDia(message.createdAt)}
      >
        <div className={classes.dailyTimestampText}>
          {rotuloDoDia(message.createdAt)}
        </div>
      </div>
    ) : null;

    const ancora =
      index === messagesList.length - 1 ? (
        <div
          key={`ref-${message.createdAt}`}
          ref={lastMessageRef}
          style={{ float: "left", clear: "both" }}
        />
      ) : null;

    if (!separador && !ancora) return null;
    return (
      <>
        {separador}
        {ancora}
      </>
    );
  };

  const renderNumberTicket = (message, index) => {
    if (index < messagesList.length && index > 0) {

      let messageTicket = message.ticketId;
      let connectionName = message.ticket?.whatsapp?.name;
      let previousMessageTicket = messagesList[index - 1].ticketId;

      if (messageTicket !== previousMessageTicket) {
        return (
          <center>
            <div className={classes.ticketNunberClosed}>
              Conversa encerrada: {format(parseISO(messagesList[index - 1].createdAt), "dd/MM/yyyy HH:mm:ss")}
            </div>

            <div className={classes.ticketNunberOpen}>
              Conversa iniciada: {format(parseISO(message.createdAt), "dd/MM/yyyy HH:mm:ss")}
            </div>
          </center>
        );
      }
    }
  };

  const renderMessageDivider = (message, index) => {
    if (index < messagesList.length && index > 0) {
      let messageUser = messagesList[index].fromMe;
      let previousMessageUser = messagesList[index - 1].fromMe;

      if (messageUser !== previousMessageUser) {
        return (
          <span style={{ marginTop: 16 }} key={`divider-${message.id}`}></span>
        );
      }
    }
  };

  /**
   * "Foto", "Áudio", "Vídeo", "Documento" — o que o WhatsApp escreve na
   * citação de uma mídia SEM legenda. Texto vence sempre; isto é só o
   * fallback, para o bloco nunca ficar vazio.
   */
  const rotuloDaMidiaCitada = (quotedMsg) => {
    switch (quotedMsg?.mediaType) {
      case "image":
        return "Foto";
      case "audio":
        return "Áudio";
      case "video":
        return "Vídeo";
      case "application":
        return "Documento";
      case "contactMessage":
        return "Contato";
      default:
        return null;
    }
  };

  const renderQuotedMessage = (message) => {
    return (
      <div
        className={clsx(classes.quotedContainerLeft, {
          [classes.quotedContainerRight]: message.fromMe,
        })}
      >
        <span
          className={clsx(classes.quotedSideColorLeft, {
            [classes.quotedSideColorRight]: message.quotedMsg?.fromMe,
          })}
        ></span>
        <div className={classes.quotedMsg}>
          {/*
            O WhatsApp escreve "Você" quando a citada é nossa. Antes daqui o
            nome só aparecia nas mensagens do contato, e citar a própria
            mensagem produzia um bloco sem autoria nenhuma.
          */}
          <span className={classes.quotedAuthor}>
            {message.quotedMsg?.fromMe
              ? "Você"
              : message.quotedMsg?.contact?.name || "Contato"}
          </span>

          {/*
            O TEXTO da mensagem citada. Faltava — e é o caso mais comum de
            todos: citar uma mensagem de texto mostrava só o nome.

            Sem texto, vale o rótulo do que foi citado ("Foto", "Áudio"), como
            o WhatsApp faz numa foto sem legenda. Balão de citação vazio lê
            como defeito.
          */}
          {message.quotedMsg?.body ? (
            <span className={classes.quotedBody}>
              {/*
                Na citação cabe uma linha, então o contato compartilhado vira
                RESUMO e não card — sem isto o JSON cru voltaria por aqui,
                dentro do bloco de citação.
              */}
              {resumoDeContatos(
                lerContatosCompartilhados(message.quotedMsg.body)
              ) ||
                previaDaLocalizacao(message.quotedMsg) ||
                message.quotedMsg.body}
            </span>
          ) : (
            rotuloDaMidiaCitada(message.quotedMsg) && (
              <span className={classes.quotedBody}>
                {rotuloDaMidiaCitada(message.quotedMsg)}
              </span>
            )
          )}

          {message.quotedMsg.mediaType === "audio"
            && (
              <div className={classes.downloadMedia}>
                <audio controls>
                  <source src={message.quotedMsg.mediaUrl} type="audio/ogg"></source>
                </audio>
              </div>
            )
          }
          {message.quotedMsg.mediaType === "video"
            && (
              <video
                className={classes.messageMedia}
                src={message.quotedMsg.mediaUrl}
                controls
              />
            )
          }
          {message.quotedMsg.mediaType === "application"
            && (
              <div className={classes.downloadMedia}>
                <Button
                  startIcon={<GetApp />}
                  color="primary"
                  variant="outlined"
                  target="_blank"
                  href={message.quotedMsg.mediaUrl}
                >
                  {i18n.t("messagesList.header.buttons.download")}
                </Button>
              </div>
            )
          }

          {message.quotedMsg.mediaType === "image"
            && (<ModalImageCors imageUrl={message.quotedMsg.mediaUrl} />)}

          {/*
            O `contactMessage` tinha um `<span>{body}</span>` próprio aqui.
            Saiu: o corpo agora é escrito uma vez só, acima, para TODOS os
            tipos — mantê-lo produziria o mesmo texto duas vezes no mesmo
            bloco.
          */}
        </div>
      </div>
    );
  };

  /*
   * Costura os marcadores de movimentação entre os balões, pela data.
   *
   * Os eventos vêm de uma rota própria, então é aqui que as duas listas viram
   * uma linha do tempo só. Percorre as mensagens em ordem e, antes de cada
   * uma, solta os acontecimentos que caem até ali; o que sobrar (uma
   * finalização depois da última mensagem, por exemplo) vai no fim.
   */
  const intercalarEventos = (elementos) => {
    if (!eventos.length && !notas.length) return elementos;

    const ordenados = [
      ...eventos,
      ...notas.map((n) => ({ ...n, __nota: true })),
    ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    const marcador = (evento) =>
      evento.__nota ? (
        <InternalNoteBubble key={`nota-${evento.id}`} nota={evento} />
      ) : (
        <TicketEventMarker key={`evento-${evento.id}`} event={evento} />
      );

    const saida = [];
    let i = 0;

    messagesList.forEach((message, index) => {
      const quando = new Date(message.createdAt);

      while (
        i < ordenados.length &&
        new Date(ordenados[i].createdAt) <= quando
      ) {
        /*
         * Antes da PRIMEIRA mensagem carregada, o marcador só entra quando não
         * há mais páginas. Com conversa faltando acima ele apareceria
         * empilhado no topo da tela, longe do trecho a que pertence — e o
         * aceite de um atendimento apareceria antes da mensagem que o
         * motivou. Rolando até o começo, `hasMore` vira falso e eles assumem
         * o lugar certo.
         */
        if (index > 0 || !hasMore) {
          saida.push(marcador(ordenados[i]));
        }
        i += 1;
      }

      saida.push(elementos[index]);
    });

    while (i < ordenados.length) {
      saida.push(marcador(ordenados[i]));
      i += 1;
    }

    return saida;
  };

  /*
   * Fotos e vídeos mandados de uma vez viram uma "leva", e embaixo da última
   * aparece "Baixar as N fotos": o servidor devolve tudo num .zip
   * (GET /messages/:ticketId/media-zip). É o que o WhatsApp Web faz.
   */
  const levas = useMemo(() => gruposDeMidia(messagesList), [messagesList]);
  const [baixandoLeva, setBaixandoLeva] = useState(null);

  const baixarLeva = async (chave, ids) => {
    setBaixandoLeva(chave);
    try {
      const resposta = await api.get(`/messages/${ticketId}/media-zip`, {
        params: { ids: ids.join(",") },
        responseType: "blob",
      });
      const disposicao = resposta.headers["content-disposition"] || "";
      const achado = /filename="?([^"]+)"?/.exec(disposicao);
      const nome = achado ? achado[1] : "fotos.zip";
      const url = window.URL.createObjectURL(resposta.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = nome;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 10000);

      const faltando = Number(resposta.headers["x-arquivos-faltando"] || 0);
      if (faltando > 0) {
        toast.warn(
          `${faltando} arquivo(s) não estão mais no servidor e ficaram de fora.`
        );
      }
    } catch (err) {
      // Com responseType "blob" o erro também chega como Blob: sem ler, o
      // toast diria "erro desconhecido" no lugar do motivo do servidor.
      const dados = err?.response?.data;
      if (dados instanceof Blob) {
        try {
          const corpo = JSON.parse(await dados.text());
          toast.error(corpo.error || corpo.message || "Não deu para baixar as fotos.");
        } catch (_) {
          toast.error("Não deu para baixar as fotos.");
        }
      } else {
        toastError(err);
      }
    } finally {
      setBaixandoLeva(null);
    }
  };

  const renderBaixarLeva = (message, index) => {
    const ids = levas[index];
    if (!ids) return null;
    const temVideo = ids.some((id) => {
      const m = messagesList.find((x) => x.id === id);
      return m?.mediaType === "video";
    });
    const rotulo = temVideo ? `Baixar os ${ids.length} arquivos` : `Baixar as ${ids.length} fotos`;
    const chave = ids[0];
    return (
      <div
        className={clsx(classes.levaDeMidia, {
          [classes.levaDeMidiaDireita]: message.fromMe,
        })}
      >
        <Button
          size="small"
          variant="outlined"
          className={classes.botaoLeva}
          startIcon={
            baixandoLeva === chave ? (
              <CircularProgress size={14} />
            ) : (
              <GetApp fontSize="small" />
            )
          }
          disabled={baixandoLeva === chave}
          onClick={() => baixarLeva(chave, ids)}
        >
          {rotulo} (.zip)
        </Button>
      </div>
    );
  };

  const renderMessages = () => {
    if (messagesList.length > 0) {
      const viewMessagesList = messagesList.map((message, index) => {

        if (message.mediaType === "call_log") {
          return (
            <React.Fragment key={message.id}>
              {renderDailyTimestamps(message, index)}
              {renderNumberTicket(message, index)}
              {renderMessageDivider(message, index)}
              <div className={classes.messageCenter}>
                <IconButton aria-label="Opções da mensagem"
                  variant="contained"
                  size="small"
                  id="messageActionsButton"
                  disabled={message.isDeleted}
                  className={classes.messageActionsButton}
                  onClick={(e) => handleOpenMessageOptionsMenu(e, message)}
                >
                  <ExpandMore />
                </IconButton>
                {isGroup && (
                  <span className={classes.messageContactName}>
                    {message.contact?.name}
                  </span>
                )}
                <div>
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 17" width="20" height="17">
                    <path fill="#df3333" d="M18.2 12.1c-1.5-1.8-5-2.7-8.2-2.7s-6.7 1-8.2 2.7c-.7.8-.3 2.3.2 2.8.2.2.3.3.5.3 1.4 0 3.6-.7 3.6-.7.5-.2.8-.5.8-1v-1.3c.7-1.2 5.4-1.2 6.4-.1l.1.1v1.3c0 .2.1.4.2.6.1.2.3.3.5.4 0 0 2.2.7 3.6.7.2 0 1.4-2 .5-3.1zM5.4 3.2l4.7 4.6 5.8-5.7-.9-.8L10.1 6 6.4 2.3h2.5V1H4.1v4.8h1.3V3.2z"></path>
                  </svg> <span>{i18n.t("messagesList.lostCall")} {format(parseISO(message.createdAt), "HH:mm")}</span>
                </div>
              </div>
            </React.Fragment>
          );
        }

        if (!message.fromMe) {
          return (
            <React.Fragment key={message.id}>
              {renderDailyTimestamps(message, index)}
              {renderNumberTicket(message, index)}
              {renderMessageDivider(message, index)}
              <div
                id={"msg-" + message.id}
                className={clsx(classes.messageLeft, {
                  [classes.temReacao]: message.reactions?.length > 0,
                  [classes.destaqueBusca]: message.id === destaqueId,
                })}
              >
                <IconButton aria-label="Opções da mensagem"
                  variant="contained"
                  size="small"
                  id="messageActionsButton"
                  disabled={message.isDeleted}
                  className={classes.messageActionsButton}
                  onClick={(e) => handleOpenMessageOptionsMenu(e, message)}
                >
                  <ExpandMore />
                </IconButton>
                {isGroup && (
                  <span className={classes.messageContactName}>
                    {message.contact?.name}
                  </span>
                )}

                {/* aviso de mensagem apagado pelo contato */}
                {message.isDeleted && (
                  <div>
                    <span className={"message-deleted"}
                    >{i18n.t("messagesList.deletedMessage")} &nbsp;
                      <Block
                        color="error"
                        fontSize="small"
                        className={classes.deletedIcon}
                      />
                    </span>
                  </div>
                )}

                {(message.mediaUrl || aguardandoMidia(message) || message.mediaType === "locationMessage" || message.mediaType === "vcard"
                  // Mídia antiga da importação do histórico não tem arquivo, e
                  // sem esta condição a mensagem apareceria completamente vazia.
                  || message.mediaType === "media_placeholder"
                  //|| message.mediaType === "multi_vcard"
                ) && checkMessageMedia(message)}
                <div className={classes.textContentItem}>
                  {message.quotedMsg && renderQuotedMessage(message)}
                  {renderCorpoDaMensagem(message)}
                  <span className={classes.timestamp}>
				    {message.isEdited && <span>Editada </span>}
                    <span title={dataEHoraCompletas(message.createdAt)}>
                      {format(parseISO(message.createdAt), "HH:mm")}
                    </span>
                  </span>
                </div>
                {/* O selo pendura na quina de baixo do balão, como no
                    WhatsApp — é o que amarra a reação à frase certa. Antes
                    ela virava uma mensagem solta no meio da conversa. */}
                <MessageReactions reactions={message.reactions} />
              </div>
              {renderBaixarLeva(message, index)}
            </React.Fragment>
          );
        } else {
          return (
            <React.Fragment key={message.id}>
              {renderDailyTimestamps(message, index)}
              {renderNumberTicket(message, index)}
              {renderMessageDivider(message, index)}
              <div
                id={"msg-" + message.id}
                className={clsx(classes.messageRight, {
                  [classes.temReacao]: message.reactions?.length > 0,
                  [classes.destaqueBusca]: message.id === destaqueId,
                })}
              >
                <IconButton aria-label="Opções da mensagem"
                  variant="contained"
                  size="small"
                  id="messageActionsButton"
                  disabled={message.isDeleted}
                  className={classes.messageActionsButton}
                  onClick={(e) => handleOpenMessageOptionsMenu(e, message)}
                >
                  <ExpandMore />
                </IconButton>
                {(message.mediaUrl || aguardandoMidia(message) || message.mediaType === "locationMessage" || message.mediaType === "vcard"
                  // Mídia antiga da importação do histórico não tem arquivo, e
                  // sem esta condição a mensagem apareceria completamente vazia.
                  || message.mediaType === "media_placeholder"
                  //|| message.mediaType === "multi_vcard"
                ) && checkMessageMedia(message)}
                <div
                  className={clsx(classes.textContentItem, {
                    [classes.textContentItemDeleted]: message.isDeleted,
					[classes.textContentItemEdited]: message.isEdited,
                  })}
                >
                  {message.isDeleted && (
                    <Block
                      color="disabled"
                      fontSize="small"
                      className={classes.deletedIcon}
                    />
                  )}
                  {message.quotedMsg && renderQuotedMessage(message)}
                  {renderCorpoDaMensagem(message)}
                  <span className={classes.timestamp}>
				    {message.isEdited && <span>{i18n.t("messagesList.edited")}</span>}
                    {/* Antes da hora: o selo qualifica a mensagem, e depois do
                        ack ele competiria com os tiques de entrega. */}
                    <MessageAuthorBadge message={message} />
                    <span title={dataEHoraCompletas(message.createdAt)}>
                      {format(parseISO(message.createdAt), "HH:mm")}
                    </span>
                    {renderMessageAck(message)}
                  </span>
                  {renderFalhaDeEnvio(message)}
                </div>
                {/* O selo pendura na quina de baixo do balão, como no
                    WhatsApp — é o que amarra a reação à frase certa. Antes
                    ela virava uma mensagem solta no meio da conversa. */}
                <MessageReactions reactions={message.reactions} />
              </div>
              {renderBaixarLeva(message, index)}
            </React.Fragment>
          );
        }
      });
      return intercalarEventos(viewMessagesList);
    } else {
      return <div>{i18n.t("messagesList.saudation")}</div>;
    }
  };

  return (
    <div className={classes.messagesListWrapper}>
      <MessageOptionsMenu
        message={selectedMessage}
        canal={ticket?.whatsapp?.channel}
        anchorEl={anchorEl}
        menuOpen={messageOptionsMenuOpen}
        handleClose={handleCloseMessageOptionsMenu}
      />
      <div
        id="messagesList"
        ref={listaRef}
        className={classes.messagesList}
        onScroll={handleScroll}
      >
        {messagesList.length > 0 ? renderMessages() : []}
      </div>
      {loading && (
        <div>
          <CircularProgress className={classes.circleLoading} />
        </div>
      )}
    </div>
  );
};

export default MessagesList;
