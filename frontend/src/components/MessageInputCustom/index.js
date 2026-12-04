import React, { useState, useEffect, useContext, useRef } from "react";
import withWidth, { isWidthUp } from "@material-ui/core/withWidth";
import "emoji-mart/css/emoji-mart.css";
import { Picker } from "emoji-mart";
import MicRecorder from "mic-recorder-to-mp3";
import clsx from "clsx";
import { isNil } from "lodash";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import InputBase from "@material-ui/core/InputBase";
import CircularProgress from "@material-ui/core/CircularProgress";
import { green, red } from "@material-ui/core/colors";
import AttachFileIcon from "@material-ui/icons/AttachFile";
import RoomOutlinedIcon from "@material-ui/icons/RoomOutlined";
import FlashOnOutlinedIcon from "@material-ui/icons/FlashOnOutlined";
import DescriptionOutlinedIcon from "@material-ui/icons/DescriptionOutlined";
import ScheduleOutlinedIcon from "@material-ui/icons/ScheduleOutlined";
import ErrorOutlineIcon from "@material-ui/icons/ErrorOutline";
import TemplateModal from "../TemplateModal";
import ScheduleModal from "../ScheduleModal";
import IconButton from "@material-ui/core/IconButton";
import Button from "@material-ui/core/Button";
import MoodIcon from "@material-ui/icons/Mood";
import SendIcon from "@material-ui/icons/Send";
import CancelIcon from "@material-ui/icons/Cancel";
import ClearIcon from "@material-ui/icons/Clear";
import MicIcon from "@material-ui/icons/Mic";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import HighlightOffIcon from "@material-ui/icons/HighlightOff";
import { FormControlLabel, Switch, Tooltip } from "@material-ui/core";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { isString, isEmpty, isObject, has } from "lodash";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import {
  escolhaDeAtendenteLigada,
  travaDoDonoLigada,
  notaInternaLigada,
} from "../../hooks/useEscolhaDeAtendente";
import LockOutlinedIcon from "@material-ui/icons/LockOutlined";
import axios from "axios";

import RecordingTimer from "./RecordingTimer";
import { ReplyMessageContext } from "../../context/ReplyingMessage/ReplyingMessageContext";
import { AuthContext } from "../../context/Auth/AuthContext";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import toastError from "../../errors/toastError";
import { toast } from "react-toastify";
import AddIcon from "@material-ui/icons/Add";
import CloseIcon from "@material-ui/icons/Close";
import AddCircleOutlineIcon from "@material-ui/icons/AddCircleOutline";
import InsertDriveFileOutlinedIcon from "@material-ui/icons/InsertDriveFileOutlined";
import mensagemDoErro from "../../errors/mensagemDoErro";

import useQuickMessages from "../../hooks/useQuickMessages";
import QuickMessagePicker from "../QuickMessagePicker";
import LocationModal from "../LocationModal";
import { enterEnvia, ehAparelhoDeToque } from "../../helpers/enterEnvia";

const Mp3Recorder = new MicRecorder({ bitRate: 128 });

const useStyles = makeStyles((theme) => ({
  mainWrapper: {
    backgroundColor: theme.palette.bordabox, //DARK MODE PLW DESIGN//
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    borderTop: `1px solid ${theme.palette.borda}`,
  },

  /*
   * A barra quebra em duas linhas quando não cabe.
   *
   * Ela é uma linha flex com sete ícones, o interruptor "Assinar" e o campo de
   * digitar. Os ícones têm largura própria e não encolhem; o campo era o
   * ÚNICO com `flex: 1` — ou seja, o único que cedia. Numa faixa estreita
   * (a gaveta de conversa do Kanban, 440px, ou um celular) ele era espremido
   * até virar uma tira vertical de poucos pixels, sem espaço para escrever.
   *
   * Com `wrap` + a largura mínima do campo, ele desce para uma segunda linha
   * em vez de sumir. Em tela larga nada muda: não há transbordo, então não há
   * quebra.
   *
   * `withWidth` não resolveria: ele mede a JANELA, e a janela é larga mesmo
   * quando a gaveta é estreita. É por isso que o "Assinar", que já se esconde
   * abaixo de `md`, continuava aparecendo ali.
   */
  newMessageBox: {
    backgroundColor: theme.palette.newmessagebox, //DARK MODE PLW DESIGN//
    width: "100%",
    display: "flex",
    flexWrap: "wrap",
    padding: "7px",
    alignItems: "center",
  },

  /*
   * No celular os seis atalhos (emoji, anexo, localização, respostas rápidas,
   * template, agendar) eram uma linha inteira acima do campo — ~50px a menos
   * de conversa. Lá eles ficam atrás de um "+" ao lado do campo, como no
   * WhatsApp. No computador `display: contents` não cria caixa nenhuma, e a
   * barra continua idêntica.
   *
   * ESCONDIDOS, não desmontados: os modais (localização, template, agendar)
   * moram aqui dentro e são portais — desmontá-los fecharia o modal aberto.
   */
  ferramentas: {
    display: "contents",
    [theme.breakpoints.down("xs")]: {
      display: "none",
    },
  },
  ferramentasAbertas: {
    [theme.breakpoints.down("xs")]: {
      display: "flex",
      flex: "1 1 100%",
      order: 2,
      justifyContent: "space-around",
      paddingTop: 4,
    },
  },
  botaoMais: {
    display: "none",
    [theme.breakpoints.down("xs")]: {
      display: "inline-flex",
      padding: 8,
    },
  },
  /*
   * Nota interna (2026-12-04): o campo fica amarelo, para ninguém confundir
   * com mensagem ao cliente. A mesma cor do balão da nota na conversa.
   */
  campoDeNota: {
    backgroundColor: "#FFF4CC",
    borderColor: "#E0B100 !important",
    "& textarea, & input": { color: "#1A1A1A" },
  },
  botaoNotaLigado: {
    color: "#B07F00",
    backgroundColor: "rgba(224,177,0,0.15)",
  },
  messageInputWrapper: {
    padding: 6,
    marginRight: 7,
    backgroundColor: theme.palette.inputdigita, //DARK MODE PLW DESIGN//
    display: "flex",
    borderRadius: 12,
    border: `1px solid ${theme.palette.borda}`,
    flex: 1,
    // Abaixo disto não dá para escrever; é o gatilho da quebra de linha.
    minWidth: 180,
    transition: "border-color 0.15s ease, box-shadow 0.15s ease",
    "&:focus-within": {
      borderColor: theme.palette.primary.main,
      boxShadow: `0 0 0 3px ${theme.palette.marcaSuaveForte}`,
    },
  },

  messageInput: {
    paddingLeft: 10,
    flex: 1,
    border: "none",
  },

  sendMessageIcons: {
    // Era a cor CSS "grey", fixa — os ícones de anexo, emoji e envio
    // ficavam no mesmo cinza no modo escuro.
    color: theme.palette.type === "light" ? "#6B6B6B" : "#9A9AA8",
  },

  uploadInput: {
    display: "none",
  },

  viewMediaInputWrapper: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    padding: "10px 13px",
    position: "relative",
    backgroundColor: theme.palette.type === "light" ? "#F5F3EF" : "#2A2A3A",
    borderTop: `1px solid ${theme.palette.borda}`,
  },

  miniaturas: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  miniatura: {
    position: "relative",
    width: 72,
    height: 72,
    borderRadius: 8,
    overflow: "hidden",
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "column",
    fontSize: "0.6rem",
    color: theme.palette.text.secondary,
    textAlign: "center",
    padding: 2,
    "& img, & video": { width: "100%", height: "100%", objectFit: "cover" },
  },
  nomeDoArquivo: {
    width: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  removerMiniatura: {
    position: "absolute",
    top: 2,
    right: 2,
    padding: 2,
    backgroundColor: "rgba(0,0,0,0.55)",
    color: "#FFF",
    "&:hover": { backgroundColor: "rgba(0,0,0,0.75)" },
  },
  maisArquivos: {
    width: 72,
    height: 72,
    borderRadius: 8,
    border: `1px dashed ${theme.palette.bordaForte}`,
  },
  linhaDaLegenda: {
    display: "flex",
    alignItems: "center",
    gap: 4,
  },
  campoDaLegenda: {
    flex: 1,
    padding: "6px 12px",
    borderRadius: 20,
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
    fontSize: "0.9rem",
  },

  /*
   * Aviso de falha de envio. Fundo vermelho claro no modo claro e um vermelho
   * escurecido no escuro — o `red[50]` do MUI sobre a superfície escura
   * ficaria um bloco branco no rodapé da conversa.
   */
  erroDeEnvio: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    width: "100%",
    padding: "8px 12px",
    boxSizing: "border-box",
    backgroundColor:
      theme.palette.type === "light" ? red[50] : "rgba(244,67,54,0.15)",
    borderTop: `1px solid ${
      theme.palette.type === "light" ? red[200] : "rgba(244,67,54,0.35)"
    }`,
    color: theme.palette.type === "light" ? red[900] : red[200],
    fontSize: 13,
    lineHeight: 1.4,
  },

  erroDeEnvioTexto: {
    flex: 1,
  },

  erroDeEnvioIcone: {
    fontSize: 18,
    marginTop: 1,
  },

  emojiBox: {
    position: "absolute",
    bottom: 63,
    width: 40,
    borderTop: `1px solid ${theme.palette.borda}`,
  },

  circleLoading: {
    color: green[500],
    opacity: "70%",
    position: "absolute",
    top: "20%",
    left: "50%",
    marginLeft: -12,
  },

  audioLoading: {
    color: green[500],
    opacity: "70%",
  },

  recorderWrapper: {
    display: "flex",
    alignItems: "center",
    alignContent: "middle",
  },

  cancelAudioIcon: {
    // Vermelho e verde aqui são sinal: cancelar x enviar o áudio. Tons do
    // MUI no lugar das palavras cruas do CSS, que são berrantes.
    color: red[600],
  },

  sendAudioIcon: {
    color: green[700],
  },

  replyginMsgWrapper: {
    display: "flex",
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 8,
    paddingLeft: 73,
    paddingRight: 7,
  },

  replyginMsgContainer: {
    flex: 1,
    marginRight: 5,
    overflowY: "hidden",
    backgroundColor: theme.palette.type === "light" ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.07)",
    borderRadius: "7.5px",
    display: "flex",
    position: "relative",
  },

  replyginMsgBody: {
    padding: 10,
    height: "auto",
    display: "block",
    whiteSpace: "pre-wrap",
    overflow: "hidden",
  },

  replyginContactMsgSideColor: {
    // Era #35cd96 (verde do WhatsApp). Mensagem do contato = neutra, como a
    // bolha recebida.
    flex: "none",
    width: "4px",
    backgroundColor: theme.palette.type === "light" ? "#B9B3A8" : "#5A5A6A",
  },

  replyginSelfMsgSideColor: {
    // Era #6bcbef (azul do WhatsApp). Mensagem sua = roxo, como a bolha
    // enviada.
    flex: "none",
    width: "4px",
    backgroundColor: theme.palette.primary.main,
  },

  messageContactName: {
    display: "flex",
    color: theme.palette.primary.main,
    fontWeight: 600,
  },
}));

const EmojiOptions = (props) => {
  const { disabled, showEmoji, setShowEmoji, handleAddEmoji } = props;
  const classes = useStyles();
  return (
    <>
      <IconButton
        aria-label="emojiPicker"
        component="span"
        disabled={disabled}
        onClick={(e) => setShowEmoji((prevState) => !prevState)}
      >
        <MoodIcon className={classes.sendMessageIcons} />
      </IconButton>
      {showEmoji ? (
        <div className={classes.emojiBox}>
          <Picker
            perLine={16}
            showPreview={false}
            showSkinTones={false}
            onSelect={handleAddEmoji}
          />
        </div>
      ) : null}
    </>
  );
};

const SignSwitch = (props) => {
  const { width, setSignMessage, signMessage } = props;
  if (isWidthUp("md", width)) {
    return (
      <FormControlLabel
        style={{ marginRight: 7, color: "gray" }}
        label={i18n.t("messagesInput.signMessage")}
        labelPlacement="start"
        control={
          <Switch
            size="small"
            checked={signMessage}
            onChange={(e) => {
              setSignMessage(e.target.checked);
            }}
            name="showAllTickets"
            color="primary"
          />
        }
      />
    );
  }
  return null;
};

const MAX_ARQUIVOS = 10;

/*
 * Miniatura de um arquivo escolhido: imagem e vídeo aparecem de verdade (URL
 * local, revogada ao desmontar — sem isso cada prévia prenderia a memória do
 * arquivo até a aba fechar); o resto mostra o nome.
 */
const PreviaDoArquivo = ({ arquivo, onRemover }) => {
  const classes = useStyles();
  const tipo = String(arquivo.type || "");
  const visual = tipo.startsWith("image/") || tipo.startsWith("video/");
  const [url, setUrl] = useState(null);

  useEffect(() => {
    if (!visual) return undefined;
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo, visual]);

  return (
    <div className={classes.miniatura} title={arquivo.name}>
      {visual && url ? (
        tipo.startsWith("image/") ? (
          <img src={url} alt={arquivo.name} />
        ) : (
          <video src={url} muted />
        )
      ) : (
        <>
          <InsertDriveFileOutlinedIcon fontSize="small" />
          <span className={classes.nomeDoArquivo}>{arquivo.name}</span>
        </>
      )}
      {onRemover && (
        <IconButton
          size="small"
          aria-label={`Remover ${arquivo.name}`}
          className={classes.removerMiniatura}
          onClick={onRemover}
        >
          <CloseIcon style={{ fontSize: 14 }} />
        </IconButton>
      )}
    </div>
  );
};

const FileInput = (props) => {
  const { handleChangeMedias, disableOption } = props;
  const classes = useStyles();
  return (
    <>
      <input
        multiple
        type="file"
        id="upload-button"
        disabled={disableOption()}
        className={classes.uploadInput}
        onChange={handleChangeMedias}
      />
      <label htmlFor="upload-button">
        <IconButton
          aria-label="upload"
          component="span"
          disabled={disableOption()}
        >
          <AttachFileIcon className={classes.sendMessageIcons} />
        </IconButton>
      </label>
    </>
  );
};

const ActionButtons = (props) => {
  const {
    inputMessage,
    loading,
    recording,
    ticketStatus,
    handleSendMessage,
    handleCancelAudio,
    handleUploadAudio,
    handleStartRecording,
  } = props;
  const classes = useStyles();
  if (inputMessage) {
    return (
      <IconButton
        aria-label="sendMessage"
        component="span"
        onClick={handleSendMessage}
        disabled={loading}
      >
        <SendIcon className={classes.sendMessageIcons} />
      </IconButton>
    );
  } else if (recording) {
    return (
      <div className={classes.recorderWrapper}>
        <IconButton
          aria-label="cancelRecording"
          component="span"
          fontSize="large"
          disabled={loading}
          onClick={handleCancelAudio}
        >
          <HighlightOffIcon className={classes.cancelAudioIcon} />
        </IconButton>
        {loading ? (
          <div>
            <CircularProgress className={classes.audioLoading} />
          </div>
        ) : (
          <RecordingTimer />
        )}

        <IconButton
          aria-label="sendRecordedAudio"
          component="span"
          onClick={handleUploadAudio}
          disabled={loading}
        >
          <CheckCircleOutlineIcon className={classes.sendAudioIcon} />
        </IconButton>
      </div>
    );
  } else {
    return (
      <IconButton
        aria-label="showRecorder"
        component="span"
        disabled={loading || ticketStatus !== "open"}
        onClick={handleStartRecording}
      >
        <MicIcon className={classes.sendMessageIcons} />
      </IconButton>
    );
  }
};

const CustomInput = (props) => {
  const {
    loading,
    inputRef,
    ticketId,
    ticketStatus,
    inputMessage,
    setInputMessage,
    handleSendMessage,
    handleInputPaste,
    disableOption,
    handleQuickAnswersClick,
    respostasAbertas,
    setRespostasAbertas,
    modoNota,
  } = props;
  const classes = useStyles();
  const [quickMessages, setQuickMessages] = useState([]);
  const [options, setOptions] = useState([]);
  const [agrupar, setAgrupar] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);

  const { list: listQuickMessages } = useQuickMessages();

  /*
   * A lista recarrega a cada troca de conversa, e não uma vez só.
   *
   * Este componente NÃO é remontado ao trocar de ticket — ele fica na mesma
   * posição da árvore, recebendo `ticketId` novo por prop. Com `[]` nas
   * dependências, a lista era buscada uma vez por sessão: a resposta que a
   * colega acabou de criar só apareceria depois de um F5, que é exatamente o
   * que este trabalho veio tirar do caminho.
   *
   * O gatilho é a troca de conversa, não um socket. O padrão de socket desta
   * base faz `socket.disconnect()` no cleanup, e a mesma conexão serve a lista
   * de atendimentos: derrubá-la a cada troca de ticket custaria muito mais do
   * que os poucos segundos de atraso que ela evitaria. A lista é minúscula —
   * 23 respostas na maior empresa do sistema, medido.
   */
  useEffect(() => {
    async function fetchData() {
      // Sem parâmetro nenhum: a empresa vem do token, e a lista é a da
      // EQUIPE — não a de quem está logado. Mandar `companyId` daqui era
      // deixar o cliente dizer de qual empresa queria ler.
      const messages = await listQuickMessages();
      const options = messages.map((m) => {
        let truncatedMessage = m.message;
        if (isString(truncatedMessage) && truncatedMessage.length > 35) {
          truncatedMessage = m.message.substring(0, 35) + "...";
        }
        return {
          value: m.message,
          label: `/${m.shortcode} - ${truncatedMessage}`,
          // O atalho separado do rótulo: é por ele que a busca filtra. Antes o
          // filtro comparava contra o rótulo INTEIRO, que inclui o começo da
          // mensagem — digitar "/bom" trazia respostas cujo atalho é outro, só
          // porque "bom" aparecia no meio do texto delas.
          shortcode: String(m.shortcode || ""),
          mediaPath: m.mediaPath,
          categoria: m.category?.name || "Sem categoria",
        };
      });
      // Agrupadas por categoria no "/": a lista vem ordenada pelo nome da
      // categoria (as sem categoria no fim) e depois pelo atalho, que é o que
      // o `groupBy` do Autocomplete exige para não repetir cabeçalho.
      const temCategoria = options.some((o) => o.categoria !== "Sem categoria");
      if (temCategoria) {
        options.sort((a, b) => {
          const sa = a.categoria === "Sem categoria" ? "\uffff" : a.categoria;
          const sb = b.categoria === "Sem categoria" ? "\uffff" : b.categoria;
          return sa.localeCompare(sb) || a.shortcode.localeCompare(b.shortcode);
        });
      }
      setAgrupar(temCategoria);
      setQuickMessages(options);
    }
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId]);

  /**
   * A barra abre a lista de respostas rápidas.
   *
   * **`/` sozinho lista TODAS.** Antes era preciso digitar pelo menos duas
   * letras (`inputMessage.length > 1`), então quem não sabia o atalho de cor
   * digitava a barra, não via nada e concluía que o recurso não existia. Um
   * menu por atalho só serve se ele mostrar o que existe.
   *
   * O filtro casa pelo ATALHO, não pelo rótulo inteiro — ver o comentário no
   * `shortcode` acima.
   */
  useEffect(() => {
    if (isString(inputMessage) && inputMessage.startsWith("/")) {
      setPopupOpen(true);

      const digitado = inputMessage.slice(1).toLowerCase();

      const filteredOptions = digitado
        ? quickMessages.filter((m) =>
            m.shortcode.toLowerCase().startsWith(digitado)
          )
        : quickMessages;

      setOptions(filteredOptions);
    } else {
      setPopupOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputMessage, quickMessages]);

  const onKeyPress = (e) => {
    if (loading) return;
    // No celular o Enter pula linha e só o botão envia (helpers/enterEnvia).
    if (enterEnvia({ key: e.key, shiftKey: e.shiftKey, toque: ehAparelhoDeToque() })) {
      // Sem isto, o Enter ENVIA e ainda insere a quebra de linha no textarea
      // (o campo é multiline): a mensagem saía e o campo ficava com uma linha
      // em branco, crescendo para baixo a cada envio. Shift+Enter continua
      // quebrando linha.
      e.preventDefault();
      handleSendMessage();
    }
  };

  const onPaste = (e) => {
    if (ticketStatus === "open") {
      handleInputPaste(e);
    }
  };

  const renderPlaceholder = () => {
    if (modoNota) {
      return "Nota interna: só a equipe vê. Não vai para o cliente.";
    }
    if (ticketStatus === "open") {
      return i18n.t("messagesInput.placeholderOpen");
    }
    if (ticketStatus === "bloqueado") {
      return "Atendimento de outro atendente";
    }
    return i18n.t("messagesInput.placeholderClosed");
  };


  const setInputRef = (input) => {
    if (input) {
      input.focus();
      inputRef.current = input;
    }
  };

  return (
    <div
      className={clsx(classes.messageInputWrapper, {
        [classes.campoDeNota]: modoNota,
      })}
    >
      <QuickMessagePicker
        open={!!respostasAbertas}
        onClose={() => setRespostasAbertas(false)}
        options={quickMessages}
        onEscolher={(opt) => {
          setRespostasAbertas(false);
          handleQuickAnswersClick(opt);
          setTimeout(() => {
            if (!inputRef.current) return;
            inputRef.current.focus();
            inputRef.current.scrollTop = inputRef.current.scrollHeight;
          }, 200);
        }}
      />
      <Autocomplete
        freeSolo
        open={popupOpen}
        id="grouped-demo"
        value={inputMessage}
        options={options}
        groupBy={agrupar ? (o) => (isObject(o) ? o.categoria : "") : undefined}
        closeIcon={null}
        getOptionLabel={(option) => {
          if (isObject(option)) {
            return option.label;
          } else {
            return option;
          }
        }}
        onChange={(event, opt) => {
         
          if (isObject(opt) && has(opt, "value") && isNil(opt.mediaPath)) {
            setInputMessage(opt.value);
            setTimeout(() => {
              inputRef.current.scrollTop = inputRef.current.scrollHeight;
            }, 200);
          } else if (isObject(opt) && has(opt, "value") && !isNil(opt.mediaPath)) {
            handleQuickAnswersClick(opt);

            setTimeout(() => {
              inputRef.current.scrollTop = inputRef.current.scrollHeight;
            }, 200);
          }
        }}
        onInputChange={(event, opt, reason) => {
          if (reason === "input") {
            setInputMessage(event.target.value);
          }
        }}
        onPaste={onPaste}
        onKeyPress={onKeyPress}
        style={{ width: "100%" }}
        renderInput={(params) => {
          const { InputLabelProps, InputProps, ...rest } = params;
          return (
            <InputBase
              {...params.InputProps}
              {...rest}
              disabled={disableOption()}
              inputRef={setInputRef}
              placeholder={renderPlaceholder()}
              multiline
              className={classes.messageInput}
              maxRows={5}
            />
          );
        }}
      />
    </div>
  );
};

const MessageInputCustom = (props) => {
  const {
    ticketStatus,
    ticketId,
    contactId,
    contactName,
    ticketUser,
    whatsappId,
    participando,
  } = props;
  const classes = useStyles();

  const [medias, setMedias] = useState([]);
  // Legenda dos arquivos: vai junto da primeira imagem/vídeo/documento, na
  // MESMA mensagem — como o WhatsApp faz.
  const [legenda, setLegenda] = useState("");
  const [inputMessage, setInputMessage] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  // Os atalhos atrás do "+" no celular (ver `ferramentas` nos estilos).
  const [ferramentasAbertas, setFerramentasAbertas] = useState(false);
  const [modalDeLocalizacao, setModalDeLocalizacao] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [respostasAbertas, setRespostasAbertas] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleBody, setScheduleBody] = useState("");
  /*
   * Motivo da última falha de envio. Fica FIXO acima do campo, e não num
   * toast: a causa mais comum é a janela de 24h fechada, e essa é uma
   * informação que muda o que o atendente vai fazer em seguida (mandar
   * template) — não dá para depender de ele estar olhando a tela nos dois
   * segundos em que o toast passa.
   */
  const [erroDeEnvio, setErroDeEnvio] = useState(null);
  const inputRef = useRef();
  const { setReplyingMessage, replyingMessage } =
    useContext(ReplyMessageContext);
  const { user } = useContext(AuthContext);

  const [signMessage, setSignMessage] = useLocalStorage("signOption", true);

  /*
   * Na loja de um computador só ("Escolher o atendente ao aceitar" ligado), a
   * assinatura é de quem ATENDE a conversa, não do login do balcão. O servidor
   * faz o mesmo com o selo de autoria (`AutorDaRespostaNoPainelService`);
   * assinar com o nome do login contradiria o selo logo abaixo do balão.
   */
  const [escolhaLigada, setEscolhaLigada] = useState(false);
  // Configurações › Opções › "Travar o atendimento de outro atendente".
  const [travaDoDono, setTravaDoDono] = useState(false);
  /*
   * Nota interna (2026-12-04): ligado, o texto vai para `/ticket-notes` e
   * NUNCA para `/messages` — não há caminho por onde chegue ao cliente.
   * Continua ligado depois de salvar: o erro caro seria a próxima frase
   * "interna" sair para o cliente, não o contrário.
   */
  const [notaLigada, setNotaLigada] = useState(false);
  const [modoNota, setModoNota] = useState(false);
  useEffect(() => {
    let vivo = true;
    escolhaDeAtendenteLigada().then((v) => vivo && setEscolhaLigada(v));
    travaDoDonoLigada().then((v) => vivo && setTravaDoDono(v));
    notaInternaLigada().then((v) => vivo && setNotaLigada(v));
    // Trocar de conversa volta ao modo mensagem: a nota é de UM atendimento.
    setModoNota(false);
    return () => {
      vivo = false;
    };
  }, [ticketId]);
  const nomeNaAssinatura =
    escolhaLigada && ticketUser?.name && ticketUser?.id !== user?.id
      ? ticketUser.name
      : user?.name;

  /*
   * Atendimento de OUTRA pessoa: só o dono escreve (2026-12-03, nem admin). O
   * servidor recusa de qualquer jeito (`TravaDeEnvioNoTicketService`); aqui o
   * campo trava e diz por quê. Com "Escolher o atendente ao aceitar" ligado o
   * login é o do balcão, e escrever no ticket de outro é o normal.
   */
  const donoId = Number(ticketUser?.id) || null;
  const bloqueadoPorDono =
    ticketStatus === "open" &&
    !!donoId &&
    donoId !== Number(user?.id) &&
    travaDoDono &&
    !escolhaLigada &&
    // O participante (2026-12-04) escreve na conversa do dono.
    !participando;
  const statusDoCampo = bloqueadoPorDono ? "bloqueado" : ticketStatus;

  /*
   * Admin puxa a conversa de outro atendente (2026-12-04). Pelo mesmo
   * PUT /tickets/:id do Aceitar: o servidor libera admin na
   * TravaDeDonoDoTicketService, e o socket atualiza o dono na tela.
   */
  const podeAssumir = bloqueadoPorDono && user?.profile === "admin";
  const [assumindo, setAssumindo] = useState(false);
  const handleAssumir = async () => {
    if (assumindo) return;
    setAssumindo(true);
    try {
      await api.put(`/tickets/${ticketId}`, { userId: user.id, status: "open" });
    } catch (err) {
      toastError(err);
    } finally {
      setAssumindo(false);
    }
  };

  useEffect(() => {
    inputRef.current.focus();
  }, [replyingMessage]);

  /*
   * Em QUAL conversa a tela está agora. Os envios são assíncronos e capturam o
   * `ticketId` do instante do clique; a resposta (ou a falha) chega depois, e
   * nesse meio-tempo a pessoa pode já estar em outra conversa. É por esta
   * referência que cada um deles sabe se ainda está na conversa de origem.
   */
  const ticketNaTela = useRef(ticketId);
  ticketNaTela.current = ticketId;

  const gravando = useRef(false);
  gravando.current = recording;

  useEffect(() => {
    inputRef.current.focus();
    return () => {
      setInputMessage("");
      setShowEmoji(false);
      setMedias([]);
      setErroDeEnvio(null);
      setReplyingMessage(null);
      // A legenda e a gravação ficavam de fora: a legenda digitada em A
      // reaparecia no próximo anexo de B, e um áudio começado em A era
      // ENVIADO para B — o gravador é um só para a página inteira.
      setLegenda("");
      if (gravando.current) {
        Mp3Recorder.stop()
          .getMp3()
          .catch(() => {});
        setRecording(false);
      }
    };
  }, [ticketId, setReplyingMessage]);

  // const handleChangeInput = e => {
  // 	if (isObject(e) && has(e, 'value')) {
  // 		setInputMessage(e.value);
  // 	} else {
  // 		setInputMessage(e.target.value)
  // 	}
  // };

  const handleAddEmoji = (e) => {
    let emoji = e.native;
    setInputMessage((prevState) => prevState + emoji);
  };

  /*
   * Acrescenta à seleção em vez de substituir: é o que deixa escolher várias
   * fotos em pastas diferentes, e o "+" da prévia usa o mesmo caminho. O texto
   * que já estava digitado vira a legenda — quem escreveu e depois anexou quer
   * mandar os dois juntos.
   */
  const acrescentarArquivos = (arquivos) => {
    if (!arquivos.length) return;
    if (!medias.length && inputMessage) {
      setLegenda((l) => l || inputMessage);
      setInputMessage("");
    }
    const todos = [...medias, ...arquivos];
    if (todos.length > MAX_ARQUIVOS) {
      toast.warn(`No máximo ${MAX_ARQUIVOS} arquivos por envio.`);
    }
    setMedias(todos.slice(0, MAX_ARQUIVOS));
  };

  const handleChangeMedias = (e) => {
    if (!e.target.files) {
      return;
    }

    acrescentarArquivos(Array.from(e.target.files));
    // Sem zerar, escolher o MESMO arquivo de novo não dispara o onChange.
    e.target.value = "";
  };

  const handleInputPaste = (e) => {
    const colados = Array.from(e.clipboardData?.files || []);
    if (colados.length) {
      e.preventDefault();
      acrescentarArquivos(colados);
    }
  };

  const removerArquivo = (indice) => {
    setMedias((atuais) => atuais.filter((_, i) => i !== indice));
  };

  const cancelarArquivos = () => {
    // Desistir dos arquivos devolve a legenda ao campo de texto: ela não se perde.
    setInputMessage((atual) => atual || legenda);
    setLegenda("");
    setMedias([]);
  };

  /*
   * Falha de envio: o motivo fica na tela até alguém fechá-lo.
   *
   * Sem motivo reconhecível (o backend não mandou nada, ou a rede caiu antes
   * da resposta) dizemos exatamente isso, em vez de inventar uma causa — mas
   * o aviso aparece do mesmo jeito, porque o que não pode acontecer é a
   * mensagem não sair e a tela não dizer nada.
   */
  const avisarFalhaDeEnvio = (err) => {
    setErroDeEnvio(
      mensagemDoErro(err) ||
        "A mensagem não foi enviada. Tente novamente em alguns instantes."
    );
  };

  const handleUploadQuickMessageMedia = async (blob, message) => {
    setLoading(true);
    try {
      const extension = blob.type.split("/")[1];

      const formData = new FormData();
      const filename = `${new Date().getTime()}.${extension}`;
      formData.append("medias", blob, filename);
      formData.append("body",  message);
      formData.append("fromMe", true);

      await api.post(`/messages/${ticketId}`, formData);
      setErroDeEnvio(null);
    } catch (err) {
      avisarFalhaDeEnvio(err);
      setLoading(false);
    }
    setLoading(false);
  };
  
  const handleQuickAnswersClick = async (value) => {
    if (value.mediaPath) {
      try {
        const { data } = await axios.get(value.mediaPath, {
          responseType: "blob",
        });

        handleUploadQuickMessageMedia(data, value.value);
        setInputMessage("");
        return;
        //  handleChangeMedias(response)
      } catch (err) {
        toastError(err);
      }
    }

    setInputMessage("");
    setInputMessage(value.value);
  };

  const handleUploadMedia = async (e) => {
    setLoading(true);
    e.preventDefault();

    /*
     * A legenda vai na PRIMEIRA mídia que aceita legenda (imagem, vídeo,
     * documento) — uma mensagem só, como no WhatsApp. Áudio não tem legenda
     * na Cloud API: se só houver áudio, o texto sai numa mensagem logo depois.
     * As demais vão sem texto (`body` vazio não escreve o nome do arquivo:
     * ver `corpoDaMidia`). O servidor envia na ORDEM da lista.
     */
    const texto = legenda.trim();
    const corpo = texto && signMessage ? `*${nomeNaAssinatura}:*\n${texto}` : texto;
    const comLegenda = medias.findIndex(
      (m) => !String(m.type || "").startsWith("audio/")
    );

    const formData = new FormData();
    formData.append("fromMe", true);
    medias.forEach((media, i) => {
      formData.append("medias", media);
      formData.append("body", i === comLegenda ? corpo : "");
    });

    try {
      await api.post(`/messages/${ticketId}`, formData);
      if (corpo && comLegenda === -1) {
        await api.post(`/messages/${ticketId}`, {
          read: 1,
          fromMe: true,
          mediaUrl: "",
          body: corpo,
        });
      }
      setErroDeEnvio(null);
      // Só limpa a seleção quando o arquivo REALMENTE saiu: na falha, quem
      // quiser tentar de novo não precisa procurar o arquivo outra vez.
      setMedias([]);
      setLegenda("");
    } catch (err) {
      avisarFalhaDeEnvio(err);
    }

    setLoading(false);
  };

  /*
   * O campo é limpo NA HORA do Enter, não depois que o servidor responde.
   *
   * O `POST /messages/:id` só responde depois que a Meta aceita a mensagem —
   * o controller espera o `SendWhatsAppMessage` de propósito, para saber se
   * ela saiu. São a viagem até a VPS mais a da VPS até a Meta, e durante todo
   * esse tempo o texto ficava parado no campo, que ainda por cima estava
   * DESABILITADO (`disableOption` inclui `loading`). Quem digitou e apertou
   * Enter via a tela sem reagir e não conseguia nem começar a próxima frase.
   *
   * O texto continua não se perdendo numa falha — a regra de 2026-08-17 —, só
   * que agora ele volta ao campo em vez de nunca ter saído.
   */
  const handleSendMessage = async () => {
    const texto = inputMessage.trim();
    if (texto === "") return;

    const respondendo = replyingMessage;
    const conversaDoEnvio = ticketId;

    if (modoNota) {
      setInputMessage("");
      setErroDeEnvio(null);
      try {
        await api.post("/ticket-notes", { note: texto, ticketId });
      } catch (err) {
        toastError(err);
        if (ticketNaTela.current === conversaDoEnvio) {
          setInputMessage((atual) => (atual.trim() === "" ? texto : atual));
        }
      }
      return;
    }

    const message = {
      read: 1,
      fromMe: true,
      mediaUrl: "",
      body: signMessage ? `*${nomeNaAssinatura}:*\n${texto}` : texto,
      quotedMsg: respondendo,
    };

    // Limpa antes de enviar: é o que faz o Enter parecer instantâneo. O envio
    // segue em segundo plano e o balão aparece pelo socket, como sempre.
    setInputMessage("");
    setReplyingMessage(null);
    setShowEmoji(false);
    setErroDeEnvio(null);

    try {
      const { data } = await api.post(`/messages/${ticketId}`, message);
      // `/encerrar` (ligado nas Configurações): nada foi ao cliente — o
      // servidor só devolveu o atendimento para a FixIA e o contato ao agente. Sem este aviso o
      // atendente veria o texto sumir sem balão nenhum.
      if (data && data.comando === "encerrar") {
        if (data.despachado) toast.success("Atendimento devolvido para a FixIA e agente de IA retomado. Nada foi enviado ao cliente.");
        else toast.warn(`Não foi possível devolver para a IA: ${data.motivo || "erro"}. Nada foi enviado ao cliente.`);
      }
    } catch (err) {
      avisarFalhaDeEnvio(err);

      /*
       * Devolve o texto ao campo — mas SÓ se ele continuar vazio.
       *
       * A falha chega centenas de milissegundos depois, e nesse intervalo a
       * pessoa pode já ter começado a escrever outra coisa. Sobrescrever seria
       * trocar um problema (texto perdido) por outro pior (texto apagado
       * enquanto se digita). O updater funcional lê o valor do momento, sem
       * depender de um `inputMessage` capturado no início do envio.
       */
      /*
       * ... e SÓ se a tela ainda estiver na conversa de onde ele saiu. Trocando
       * de conversa antes da falha chegar, o texto (e a citação) de A voltavam
       * para o campo de B: um Enter mandava a mensagem para o cliente errado.
       */
      if (ticketNaTela.current !== conversaDoEnvio) {
        toast.error(
          `A mensagem para ${contactName || "o contato anterior"} não foi enviada: "${texto.slice(0, 60)}${texto.length > 60 ? "…" : ""}"`
        );
        return;
      }
      setInputMessage((atual) => (atual.trim() === "" ? texto : atual));
      setReplyingMessage((atual) => atual ?? respondendo);
    }
  };

  const handleStartRecording = async () => {
    setLoading(true);
    try {
      // Só para pedir a permissão: quem grava é o Mp3Recorder, com o stream
      // dele. Este ficava aberto para sempre, com o indicador de microfone
      // do navegador aceso depois de a gravação terminar.
      const permissao = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissao.getTracks().forEach((faixa) => faixa.stop());
      await Mp3Recorder.start();
      setRecording(true);
      setLoading(false);
    } catch (err) {
      toastError(err);
      setLoading(false);
    }
  };

  const handleUploadAudio = async () => {
    setLoading(true);
    try {
      const [, blob] = await Mp3Recorder.stop().getMp3();
      if (blob.size < 10000) {
        setLoading(false);
        setRecording(false);
        return;
      }

      const formData = new FormData();
      /*
       * O nome do arquivo é a CONVENÇÃO que diz ao servidor que este áudio foi
       * falado aqui e não anexado pelo clipe — é por ele que o backend decide
       * converter para nota de voz (`ehGravacaoDoPainel`). Ele precisa ir no
       * arquivo, e só nele.
       *
       * Ele NÃO vai mais como legenda. Ia, e o servidor grava a legenda como
       * corpo da mensagem: o `audio-record-site-1787325912531.mp3` aparecia
       * embaixo do player e como prévia da conversa na lista de atendimentos.
       * Medido em 2026-08-21: 212 mensagens e 39 cards.
       */
      const filename = `audio-record-site-${new Date().getTime()}.mp3`;
      formData.append("medias", blob, filename);
      formData.append("body", "");
      formData.append("fromMe", true);

      await api.post(`/messages/${ticketId}`, formData);
      setErroDeEnvio(null);
    } catch (err) {
      avisarFalhaDeEnvio(err);
    }

    setRecording(false);
    setLoading(false);
  };

  const handleCancelAudio = async () => {
    try {
      await Mp3Recorder.stop().getMp3();
      setRecording(false);
    } catch (err) {
      toastError(err);
    }
  };

  const disableOption = () => {
    return loading || recording || statusDoCampo !== "open";
  };
  // Na nota, só se escreve texto: anexo, localização, template e agendamento
  // são mensagens ao cliente. O campo vale mesmo em atendimento encerrado ou
  // de outro dono — nota não é resposta.
  const disableFerramenta = () => modoNota || disableOption();
  const disableCampo = () => (modoNota ? loading : disableOption());

  const renderErroDeEnvio = () => {
    if (!erroDeEnvio) {
      if (!bloqueadoPorDono) return null;
      return (
        <div className={classes.erroDeEnvio} role="status">
          <ErrorOutlineIcon className={classes.erroDeEnvioIcone} />
          <span className={classes.erroDeEnvioTexto}>
            {podeAssumir
              ? `Este atendimento está com ${
                  ticketUser?.name || "outro atendente"
                }. Para responder, assuma o atendimento.`
              : `Este atendimento está com ${
                  ticketUser?.name || "outro atendente"
                }. Só quem atende pode responder — peça a transferência.`}
          </span>
          {podeAssumir && (
            <Button
              size="small"
              variant="outlined"
              color="primary"
              disabled={assumindo}
              onClick={handleAssumir}
              style={{ flexShrink: 0, marginLeft: 8 }}
            >
              {assumindo ? "Assumindo…" : "Assumir atendimento"}
            </Button>
          )}
        </div>
      );
    }

    return (
      // role="alert" para o leitor de tela anunciar: quem não vê a cor
      // também precisa saber que a mensagem não saiu.
      <div className={classes.erroDeEnvio} role="alert">
        <ErrorOutlineIcon className={classes.erroDeEnvioIcone} />
        <span className={classes.erroDeEnvioTexto}>{erroDeEnvio}</span>
        <IconButton
          aria-label="Fechar aviso"
          component="span"
          size="small"
          onClick={() => setErroDeEnvio(null)}
          title="Fechar aviso"
        >
          <ClearIcon fontSize="small" />
        </IconButton>
      </div>
    );
  };

  const renderReplyingMessage = (message) => {
    return (
      <div className={classes.replyginMsgWrapper}>
        <div className={classes.replyginMsgContainer}>
          <span
            className={clsx(classes.replyginContactMsgSideColor, {
              [classes.replyginSelfMsgSideColor]: !message.fromMe,
            })}
          ></span>
          <div className={classes.replyginMsgBody}>
            {!message.fromMe && (
              <span className={classes.messageContactName}>
                {message.contact?.name}
              </span>
            )}
            {message.body}
          </div>
        </div>
        <IconButton
          aria-label="showRecorder"
          component="span"
          disabled={loading || statusDoCampo !== "open"}
          onClick={() => setReplyingMessage(null)}
        >
          <ClearIcon className={classes.sendMessageIcons} />
        </IconButton>
      </div>
    );
  };

  if (medias.length > 0)
    return (
      <>
        {renderErroDeEnvio()}
        <Paper elevation={0} square className={classes.viewMediaInputWrapper}>
          <div className={classes.miniaturas}>
            {medias.map((m, i) => (
              <PreviaDoArquivo
                key={`${m.name}-${m.size}-${i}`}
                arquivo={m}
                onRemover={loading ? null : () => removerArquivo(i)}
              />
            ))}
            {medias.length < MAX_ARQUIVOS && !loading && (
              <>
                <input
                  multiple
                  type="file"
                  id="upload-button-mais"
                  className={classes.uploadInput}
                  onChange={handleChangeMedias}
                />
                <label htmlFor="upload-button-mais">
                  <Tooltip title="Adicionar mais arquivos">
                    <IconButton
                      component="span"
                      aria-label="Adicionar mais arquivos"
                      className={classes.maisArquivos}
                    >
                      <AddIcon />
                    </IconButton>
                  </Tooltip>
                </label>
              </>
            )}
          </div>
          <div className={classes.linhaDaLegenda}>
            <IconButton
              aria-label="Cancelar envio dos arquivos"
              component="span"
              onClick={cancelarArquivos}
              disabled={loading}
            >
              <CancelIcon className={classes.sendMessageIcons} />
            </IconButton>
            <InputBase
              className={classes.campoDaLegenda}
              placeholder={
                medias.length > 1
                  ? `Legenda (vai na primeira) · ${medias.length} arquivos`
                  : "Legenda (opcional)"
              }
              multiline
              maxRows={4}
              value={legenda}
              autoFocus
              disabled={loading}
              onChange={(e) => setLegenda(e.target.value)}
              onPaste={handleInputPaste}
              onKeyDown={(e) => {
                if (enterEnvia({ key: e.key, shiftKey: e.shiftKey, toque: ehAparelhoDeToque() })) {
                  e.preventDefault();
                  if (!loading) handleUploadMedia(e);
                }
              }}
            />
            {loading ? (
              <CircularProgress size={24} className={classes.circleLoading} />
            ) : (
              <IconButton
                aria-label="Enviar arquivos"
                component="span"
                onClick={handleUploadMedia}
              >
                <SendIcon className={classes.sendMessageIcons} />
              </IconButton>
            )}
          </div>
        </Paper>
      </>
    );
  else {
    return (
      <Paper square elevation={0} className={classes.mainWrapper}>
        {renderErroDeEnvio()}
        {replyingMessage && renderReplyingMessage(replyingMessage)}
        <div className={classes.newMessageBox}>
          <IconButton
            className={classes.botaoMais}
            aria-label={ferramentasAbertas ? "Fechar atalhos" : "Mais opções"}
            aria-expanded={ferramentasAbertas}
            onClick={() => setFerramentasAbertas((v) => !v)}
          >
            {ferramentasAbertas ? (
              <CloseIcon className={classes.sendMessageIcons} />
            ) : (
              <AddCircleOutlineIcon className={classes.sendMessageIcons} />
            )}
          </IconButton>
          <div
            className={clsx(classes.ferramentas, {
              [classes.ferramentasAbertas]: ferramentasAbertas,
            })}
          >
          <EmojiOptions
            disabled={disableOption()}
            handleAddEmoji={handleAddEmoji}
            showEmoji={showEmoji}
            setShowEmoji={setShowEmoji}
          />

          <FileInput
            disableOption={disableFerramenta}
            handleChangeMedias={handleChangeMedias}
          />

          {/*
            Enviar LOCALIZAÇÃO — ao lado do clipe porque é a mesma intenção:
            mandar algo que não é texto. Até 2026-08-31 o CRM não enviava o
            tipo `location`, e o atendente colava um link do Maps no campo:
            o cliente recebia um link, não o card navegável do WhatsApp.
          */}
          <Tooltip title="Enviar localização">
            <span>
              <IconButton
                aria-label="Enviar localização"
                disabled={disableFerramenta()}
                onClick={() => setModalDeLocalizacao(true)}
              >
                <RoomOutlinedIcon className={classes.sendMessageIcons} />
              </IconButton>
            </span>
          </Tooltip>

          <LocationModal
            open={modalDeLocalizacao}
            onClose={() => setModalDeLocalizacao(false)}
            ticketId={ticketId}
          />

          {/*
            O botão abre a lista COM CAMPO DE BUSCA (atalho, texto e
            categoria). O "/" no campo continua valendo para quem sabe o
            atalho. A janela é desenhada dentro do CustomInput, que é quem
            tem a lista carregada; escolher passa pelo mesmo
            `handleQuickAnswersClick` do "/".
          */}
          <IconButton
            aria-label="Respostas rápidas"
            component="span"
            disabled={disableOption()}
            onClick={() => setRespostasAbertas(true)}
            title="Respostas rápidas (ou digite / no campo)"
          >
            <FlashOnOutlinedIcon className={classes.sendMessageIcons} />
          </IconButton>

          <IconButton
            aria-label="send-template"
            component="span"
            disabled={modoNota || loading || statusDoCampo !== "open"}
            onClick={() => setTemplateModalOpen(true)}
            title="Enviar template"
          >
            <DescriptionOutlinedIcon className={classes.sendMessageIcons} />
          </IconButton>

          <TemplateModal
            open={templateModalOpen}
            onClose={() => setTemplateModalOpen(false)}
            ticketId={ticketId}
          />

          <IconButton
            aria-label="schedule-message"
            component="span"
            disabled={modoNota || loading || statusDoCampo !== "open"}
            onClick={() => {
              // Leva o que já está digitado para o modal e limpa o campo: se o
              // atendente vai agendar, não deve sobrar texto para enviar agora.
              setScheduleBody(inputMessage);
              setInputMessage("");
              setScheduleModalOpen(true);
            }}
            title="Agendar mensagem"
          >
            <ScheduleOutlinedIcon className={classes.sendMessageIcons} />
          </IconButton>

          <ScheduleModal
            open={scheduleModalOpen}
            onClose={() => {
              setScheduleModalOpen(false);
              setScheduleBody("");
            }}
            ticketId={ticketId}
            whatsappId={whatsappId}
            contactId={contactId}
            contactName={contactName}
            initialBody={scheduleBody}
          />
          </div>

          <SignSwitch
            width={props.width}
            setSignMessage={setSignMessage}
            signMessage={signMessage}
          />

          {notaLigada && (
            <Tooltip
              title={
                modoNota
                  ? "Nota interna ligada: só a equipe vê. Clique para voltar a escrever ao cliente."
                  : "Nota interna: só a equipe vê, não vai para o cliente"
              }
            >
              <IconButton
                aria-label="Nota interna"
                aria-pressed={modoNota}
                className={clsx({ [classes.botaoNotaLigado]: modoNota })}
                onClick={() => {
                  setModoNota((v) => !v);
                  setReplyingMessage(null);
                  setTimeout(() => inputRef.current && inputRef.current.focus(), 50);
                }}
              >
                <LockOutlinedIcon className={classes.sendMessageIcons} />
              </IconButton>
            </Tooltip>
          )}

          <CustomInput
            modoNota={modoNota}
            loading={loading}
            inputRef={inputRef}
            ticketId={ticketId}
            ticketStatus={modoNota ? "nota" : statusDoCampo}
            inputMessage={inputMessage}
            setInputMessage={setInputMessage}
            // handleChangeInput={handleChangeInput}
            handleSendMessage={handleSendMessage}
            handleInputPaste={handleInputPaste}
            disableOption={disableCampo}
            handleQuickAnswersClick={handleQuickAnswersClick}
            respostasAbertas={respostasAbertas}
            setRespostasAbertas={setRespostasAbertas}
          />

          <ActionButtons
            inputMessage={inputMessage}
            loading={loading}
            recording={recording}
            ticketStatus={modoNota ? "nota" : statusDoCampo}
            handleSendMessage={handleSendMessage}
            handleCancelAudio={handleCancelAudio}
            handleUploadAudio={handleUploadAudio}
            handleStartRecording={handleStartRecording}
          />
        </div>
      </Paper>
    );
  }
};

export default withWidth()(MessageInputCustom);
