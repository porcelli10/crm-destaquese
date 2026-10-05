import React, { useState, useEffect } from "react";
import * as Yup from "yup";
import { Formik, Form, Field } from "formik";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";

import {
  Dialog,
  DialogContent,
  DialogTitle,
  Button,
  DialogActions,
  CircularProgress,
  TextField,
  Switch,
  FormControlLabel,
  Grid,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Tooltip,
} from "@material-ui/core";

import api from "../../services/api";
import { i18n } from "../../translate/i18n";
import toastError from "../../errors/toastError";
import QueueSelect from "../QueueSelect";
import ConfirmationModal from "../ConfirmationModal";

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    flexWrap: "wrap",
  },

  multFieldLine: {
    display: "flex",
    "& > *:not(:last-child)": {
      marginRight: theme.spacing(1),
    },
  },

  btnWrapper: {
    position: "relative",
  },

  buttonProgress: {
    color: green[500],
    position: "absolute",
    top: "50%",
    left: "50%",
    marginTop: -12,
    marginLeft: -12,
  },
}));

const SessionSchema = Yup.object().shape({
  name: Yup.string()
    .min(2, i18n.t("whatsappModal.formErrors.name.short"))
    .max(50, i18n.t("whatsappModal.formErrors.name.long"))
    .required(i18n.t("whatsappModal.formErrors.name.required")),
});

const FB_GRAPH_VERSION =
  process.env.REACT_APP_FACEBOOK_GRAPH_VERSION || "v21.0";

// Origens de onde o popup do Embedded Signup pode postar mensagens.
const FB_ALLOWED_ORIGINS = [
  "https://www.facebook.com",
  "https://web.facebook.com",
  "https://business.facebook.com",
];

// Origem do popup do Instagram: NÃO é o instagram.com, e sim o nosso próprio
// backend — quem posta a mensagem é a página de callback que ele devolve, já
// depois de trocar o code por token. Aceitar instagram.com aqui não protegeria
// nada, porque não é de lá que a mensagem vem.
const BACKEND_ORIGIN = (() => {
  try {
    return new URL(process.env.REACT_APP_BACKEND_URL).origin;
  } catch (e) {
    return null;
  }
})();

// Carrega o SDK do Facebook sob demanda e o inicializa uma única vez.
const loadFacebookSdk = () =>
  new Promise((resolve, reject) => {
    if (window.FB) {
      resolve(window.FB);
      return;
    }
    window.fbAsyncInit = function () {
      window.FB.init({
        appId: process.env.REACT_APP_FACEBOOK_APP_ID,
        autoLogAppEvents: true,
        xfbml: true,
        version: FB_GRAPH_VERSION,
      });
      resolve(window.FB);
    };
    const scriptId = "facebook-jssdk";
    if (document.getElementById(scriptId)) return; // já está carregando
    const js = document.createElement("script");
    js.id = scriptId;
    js.src = "https://connect.facebook.net/en_US/sdk.js";
    js.async = true;
    js.defer = true;
    js.crossOrigin = "anonymous";
    js.onerror = () =>
      reject(new Error("Falha ao carregar o SDK do Facebook."));
    document.body.appendChild(js);
  });

/**
 * A frase que explica o estado da importação do histórico.
 *
 * Cada estado tem um texto próprio porque "sem histórico" tem causas
 * diferentes, e a diferença muda o que a pessoa faz a seguir: esperar, avisar
 * o cliente, ou aceitar que não dá mais.
 */
const textoDoHistorico = (h) => {
  if (!h) return "";
  switch (h.status) {
    case "recebido":
      return "Importado. As conversas do celular estão nos atendimentos deste contato.";
    case "pedido":
      return "Pedido à Meta. As conversas aparecem em alguns minutos, se o cliente tiver autorizado o compartilhamento na tela de conexão.";
    case "recusado_pelo_cliente":
      return "O cliente não autorizou o compartilhamento na tela de conexão. Não há como pedir de novo.";
    case "expirado":
      return "A janela de 24 horas da Meta expirou. O histórico só viria reconectando o número do zero.";
    default:
      break;
  }
  if (!h.janelaAberta) {
    return "A janela de 24 horas da Meta expirou. O histórico só viria reconectando o número do zero.";
  }
  if (h.status === "falhou") {
    return "A última tentativa falhou. Ainda dá tempo de tentar de novo.";
  }
  return "Dá para trazer até 6 meses de conversa do app do celular. Grupos não vêm, e mídia com mais de 14 dias vem sem o arquivo.";
};

const WhatsAppModal = ({ open, onClose, whatsAppId }) => {

  const classes = useStyles();
  const initialState = {
    name: "",
    greetingMessage: "",
    complationMessage: "",
    outOfHoursMessage: "",
    ratingMessage: "",
    isDefault: false,
    token: "",
    provider: "beta",
    //timeSendQueue: 0,
    //sendIdQueue: 0,
    expiresInactiveMessage: "",
    expiresTicket: 0,
    // Em qual funil do Kanban nasce o lead que chegar por esta conexão.
    // Vazio = o funil padrão da empresa.
    pipelineId: "",
    timeUseBotQueues: 0,
    maxUseBotQueues: 3,
    integration: null,
    // Canal da conexão: "baileys" (QR Code) ou "official" (API Oficial / Meta Cloud API)
    // Baileys (QR Code) desativado temporariamente — somente API Oficial.
    channel: "official",
    officialWabaId: "",
    officialPhoneNumberId: "",
    officialAccessToken: "",
    officialVerifyToken: "",
    officialApiVersion: "v21.0",
    // Coexistência: número que já roda no app WhatsApp Business e continua
    // funcionando nele depois de conectar na Cloud API. Toda conexão oficial é
    // feita assim — não há mais switch para desligar.
    officialCoexistence: true,
    // Canal Hub NotificaMe (WhatsApp / Facebook / Instagram)
    hubToken: "",
    hubChannel: "whatsapp",
    hubFrom: "",
    // Canal Instagram Direct nativo (Instagram API com Instagram Login).
    // Não há campo de token aqui de propósito: o token fica no servidor, e o
    // que trafega é o handle de uso único devolvido pelo callback.
    instagramUserId: "",
    instagramUsername: "",
    instagramConnectHandle: "",
    // Canal Telegram (Bot API). O token só existe no formulário enquanto é
    // digitado: o servidor o valida, guarda e nunca o devolve.
    telegramBotToken: "",
    // Canal Messenger (Página do Facebook). O token da Página fica no servidor;
    // o que trafega é o handle de uso único e a Página escolhida.
    messengerConnectHandle: "",
    messengerPageId: "",
    messengerPageName: "",
    // Canal iaSolution Hub (WhatsApp Cloud API)
    iasolutionToken: "",
    // Canal uazapi: exibir mensagens de grupo no CRM (nunca vão ao agente)
    importGroups: false
  };

  const [whatsApp, setWhatsApp] = useState(initialState);
  /** Os funis do Kanban, para escolher onde nasce o lead desta conexão. */
  const [pipelines, setPipelines] = useState([]);
  const [selectedQueueIds, setSelectedQueueIds] = useState([]);
  const [queues, setQueues] = useState([]);
  const [selectedQueueId, setSelectedQueueId] = useState(null)
  const [selectedPrompt, setSelectedPrompt] = useState(null);
  const [prompts, setPrompts] = useState([]);
  const [integrations, setIntegrations] = useState([]);
  const [selectedIntegration, setSelectedIntegration] = useState(null);
  const [fbLoading, setFbLoading] = useState(false);
  // Vira true quando o Embedded Signup conclui nesta sessão do modal. Junto de
  // whatsAppId (edição de conexão já existente), define se escondemos os campos
  // de credencial — que só interessam a quem preenche manualmente.
  const [fbConnected, setFbConnected] = useState(false);

  /*
   * Registrar o número na nuvem é o passo que TIRA o número do app do celular.
   * Ele já foi automático dentro do Embedded Signup; virou botão em
   * 2026-09-02 — ver RegistrarNumeroNaNuvemService no backend.
   */
  const [registrando, setRegistrando] = useState(false);
  const [confirmarRegistro, setConfirmarRegistro] = useState(false);
  const [igLoading, setIgLoading] = useState(false);
  // O backend tem INSTAGRAM_APP_ID/SECRET/REDIRECT_URI? Perguntamos ao abrir
  // para desabilitar o botão com a explicação, em vez de deixar o usuário
  // descobrir no clique.
  const [igConfigurado, setIgConfigurado] = useState(true);
  // Messenger: o login devolve a lista de Páginas (só id e nome); o admin escolhe.
  const [msgrLoading, setMsgrLoading] = useState(false);
  const [msgrConfigurado, setMsgrConfigurado] = useState(true);
  const [msgrPaginas, setMsgrPaginas] = useState([]);
  const [historico, setHistorico] = useState(null);
  const [pedindoHistorico, setPedindoHistorico] = useState(false);

  // Inicia o Embedded Signup da Meta: abre o popup do Facebook, captura o
  // waba_id/phone_number_id e o authorization code, envia ao backend para
  // trocar pelas credenciais e preenche o formulário automaticamente.
  //
  // É UM FLUXO SÓ, para todo mundo. Quem decide entre Coexistência e
  // onboarding comum é a META, a partir do número que o cliente digita: número
  // que já está no app WhatsApp Business cai na Coexistência, os demais seguem
  // o fluxo padrão. Havia um switch aqui pedindo essa escolha ao lojista —
  // decisão técnica que ele não tem como tomar, e errar significava ou não
  // conseguir concluir, ou migrar o número e matar o app do celular.
  const handleEmbeddedSignup = async (setFieldValue, currentName) => {
    const appId = process.env.REACT_APP_FACEBOOK_APP_ID;
    const configId = process.env.REACT_APP_FACEBOOK_CONFIG_ID;
    if (!appId || !configId) {
      toast.error(
        "Embedded Signup não configurado (App ID / Config ID ausentes no frontend)."
      );
      return;
    }

    setFbLoading(true);

    const sessionInfo = {
      wabaId: null,
      phoneNumberId: null,
      event: null,
      currentStep: null,
    };
    const messageHandler = (event) => {
      // Allowlist explícita. Um endsWith("facebook.com") aceitaria origens do
      // tipo https://evil-facebook.com.
      if (!FB_ALLOWED_ORIGINS.includes(event.origin)) return;
      try {
        const data =
          typeof event.data === "string"
            ? JSON.parse(event.data)
            : event.data;
        if (data.type === "WA_EMBEDDED_SIGNUP") {
          // O session logging é automático a partir do v3 — não se pede mais
          // com `sessionInfoVersion`. O `event` continua vindo, e no v4 são
          // cinco: FINISH, FINISH_ONLY_WABA (conclui SEM número),
          // FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING (Coexistência),
          // FINISH_OBO_MIGRATION, FINISH_GRANT_ONLY_API_ACCESS — e CANCEL,
          // que traz o passo em que o usuário parou ou o erro que ele viu.
          sessionInfo.event = data.event || sessionInfo.event;
          sessionInfo.currentStep =
            data.data?.current_step || sessionInfo.currentStep;
          sessionInfo.wabaId = data.data?.waba_id || sessionInfo.wabaId;
          sessionInfo.phoneNumberId =
            data.data?.phone_number_id || sessionInfo.phoneNumberId;
        }
      } catch (e) {
        /* mensagens não-JSON do Facebook são ignoradas */
      }
    };
    window.addEventListener("message", messageHandler);

    try {
      const FB = await loadFacebookSdk();

      // O SDK do Facebook rejeita callbacks async (constructor AsyncFunction).
      // Por isso o callback é uma função normal que delega o trabalho assíncrono
      // para uma IIFE interna.
      const onLogin = (response) => {
        window.removeEventListener("message", messageHandler);
        const code = response?.authResponse?.code;
        if (!code) {
          setFbLoading(false);
          toast.error(
            sessionInfo.currentStep
              ? `Conexão interrompida na etapa "${sessionInfo.currentStep}".`
              : "Conexão cancelada ou não autorizada."
          );
          return;
        }
        (async () => {
          try {
            /*
             * Vai o EVENTO da Meta, não um booleano da tela: é ela que sabe
             * qual fluxo rodou de verdade. O backend só registra o número no
             * "FINISH" puro — registrar um número em Coexistência desconecta o
             * app do celular do cliente, e isso não tem desfazer.
             */
            const { data } = await api.post("/whatsapp/embedded-signup", {
              code,
              wabaId: sessionInfo.wabaId,
              phoneNumberId: sessionInfo.phoneNumberId,
              event: sessionInfo.event,
            });
            setFieldValue("channel", "official");
            setFieldValue(
              "officialPhoneNumberId",
              data.officialPhoneNumberId || ""
            );
            setFieldValue("officialWabaId", data.officialWabaId || "");
            setFieldValue(
              "officialAccessToken",
              data.officialAccessToken || ""
            );
            setFieldValue(
              "officialApiVersion",
              data.officialApiVersion || FB_GRAPH_VERSION
            );
            setFieldValue(
              "officialCoexistence",
              Boolean(data.officialCoexistence)
            );
            setFbConnected(true);
            // O nome da conexão é sempre o número conectado (vem do backend),
            // mesmo que algo tenha sido digitado antes — o campo segue editável.
            if (data.suggestedName) {
              setFieldValue("name", data.suggestedName);
            }
            toast.success(
              data.officialCoexistence
                ? "WhatsApp conectado em Coexistência! O app do celular continua funcionando. Revise os dados e salve a conexão."
                : "WhatsApp conectado! Revise os dados e salve a conexão."
            );
          } catch (err) {
            toastError(err);
          } finally {
            setFbLoading(false);
          }
        })();
      };

      /*
       * `featureType` é o que PEDE o fluxo de Coexistência à Meta — o que faz
       * o app WhatsApp Business do celular do cliente CONTINUAR funcionando
       * depois de conectar. Ele vai SEMPRE, para todo mundo: não há switch,
       * porque quem decide de verdade é a Meta, pelo número que o cliente
       * digita. Número que já está no app cai na Coexistência; os demais
       * seguem o fluxo padrão.
       *
       * ## Por que isto NÃO é `extras: {}` (o formato do v4)
       *
       * O v4 foi tentado em 2026-09-02 com DUAS configurações de login
       * (`28682610961323476` e `2312262806255789`) e as duas derrubaram o
       * diálogo com "Sorry, something went wrong" **antes de qualquer `code`
       * voltar** — zero linhas `[embedded-signup]` no backend, ou seja a falha
       * é dentro da Meta, não nossa. Três deploys revertidos.
       *
       * Isto é v2, e a Meta o **deprecia em 15/10/2026**. Não é solução
       * definitiva, é o que funciona: as 23 conexões da base foram feitas
       * assim. Migrar para o v4 continua sendo obrigatório antes daquela data,
       * e o pré-requisito é uma configuração de login que passe no **Embedded
       * Signup Builder** do painel — foi esse teste que faltou nas três
       * tentativas.
       */
      FB.login(onLogin, {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: "whatsapp_business_app_onboarding",
          sessionInfoVersion: "3",
        },
      });
    } catch (err) {
      window.removeEventListener("message", messageHandler);
      setFbLoading(false);
      toast.error(err.message || "Erro ao iniciar o Embedded Signup.");
    }
  };

  // Login do Instagram (Instagram API com Instagram Login).
  //
  // Não usa o SDK do Facebook nem "configuração de login": o Instagram não tem
  // SDK JS, o consentimento é um redirecionamento comum. O popup vai ao
  // Instagram, o Instagram devolve o code ao BACKEND, e o backend responde uma
  // página que avisa esta janela por postMessage e se fecha.
  //
  // O que volta é um HANDLE de uso único, nunca o token — ele fica no servidor.
  const handleInstagramConnect = async (setFieldValue, currentName) => {
    setIgLoading(true);

    let popup = null;
    let watcher = null;

    const finish = () => {
      window.removeEventListener("message", onMessage);
      if (watcher) clearInterval(watcher);
      setIgLoading(false);
    };

    const onMessage = (event) => {
      if (!BACKEND_ORIGIN || event.origin !== BACKEND_ORIGIN) return;
      if (event.data?.source !== "instagram-login") return;

      finish();

      if (!event.data.ok) {
        toast.error(event.data.message || "Não foi possível conectar o Instagram.");
        return;
      }

      const account = event.data.account || {};
      setFieldValue("channel", "instagram");
      setFieldValue("instagramConnectHandle", account.handle || "");
      setFieldValue("instagramUserId", account.instagramUserId || "");
      setFieldValue("instagramUsername", account.instagramUsername || "");
      if (account.suggestedName && !currentName) {
        setFieldValue("name", account.suggestedName);
      }

      toast.success(
        "Instagram autorizado! Salve a conexão para concluir — a autorização vale 15 minutos."
      );
    };

    try {
      const { data } = await api.get("/instagram/auth-url");

      window.addEventListener("message", onMessage);
      popup = window.open(
        data.url,
        "instagram-login",
        "width=600,height=760,menubar=no,toolbar=no"
      );

      if (!popup) {
        finish();
        toast.error(
          "O navegador bloqueou a janela de autorização. Libere os pop-ups deste site e tente de novo."
        );
        return;
      }

      // Fechar o popup na mão não dispara postMessage nenhum: sem este vigia o
      // botão ficaria em "Conectando..." para sempre.
      watcher = setInterval(() => {
        if (popup.closed) finish();
      }, 500);
    } catch (err) {
      finish();
      toastError(err);
    }
  };

    useEffect(() => {
      const fetchSession = async () => {
        if (!whatsAppId) return;

        try {
          
          const { data } = await api.get(`whatsapp/${whatsAppId}?session=0`);

          // O token do Instagram não tem por que existir no formulário: ele é
          // mantido no servidor e só é trocado quando o usuário reconecta. Sem
          // este descarte ele voltaria no PUT do salvar, sem nenhuma razão.
          delete data.instagramAccessToken;
          delete data.instagramTokenExpiresAt;

          /*
           * `pipelineId` nulo vira "" para o Select: com null o MUI trata o
           * campo como não-controlado e passa a avisar no console a cada
           * abertura — e o valor escolhido some ao salvar.
           */
          setWhatsApp({
            ...data,
            pipelineId: data.pipelineId || "",
            instagramConnectHandle: "",
            telegramBotToken: "",
            messengerConnectHandle: "",
          });
          setSelectedPrompt( data.promptId );
          setSelectedIntegration(data.integrationId)

          const whatsQueueIds = data.queues?.map((queue) => queue.id);
          setSelectedQueueIds(whatsQueueIds);
          setSelectedQueueId(data.transferQueueId);
        } catch (err) {
          toastError(err);
        }
      };
      fetchSession();
    }, [whatsAppId]);

    const carregarEstadoDoHistorico = async () => {
      try {
        const { data } = await api.get(`/whatsapp/${whatsAppId}/history-sync`);
        setHistorico(data);
      } catch (err) {
        // Informativo: falhar aqui não pode atrapalhar a edição da conexão.
        setHistorico(null);
      }
    };

    const handlePedirHistorico = async () => {
      setPedindoHistorico(true);
      try {
        const { data } = await api.post(`/whatsapp/${whatsAppId}/history-sync`);
        setHistorico(data);
        toast.success(
          "Histórico pedido à Meta. As conversas aparecem em alguns minutos, se o cliente tiver autorizado o compartilhamento."
        );
      } catch (err) {
        toastError(err);
        // O botão pode estar velho: o pedido automático da criação roda em
        // paralelo, e o estado muda embaixo de um modal já aberto. Recarregar
        // faz o botão sumir sozinho em vez de continuar convidando ao clique.
        await carregarEstadoDoHistorico();
      }
      setPedindoHistorico(false);
    };

    /*
     * Registrar o número na Cloud API.
     *
     * Não roda mais dentro do Embedded Signup: até 2026-09-02 o backend
     * chamava o `/register` sozinho quando a Meta devolvia o evento `FINISH`, e
     * essa régua deixa de ser confiável em 15/10/2026, quando a Meta deprecia o
     * Embedded Signup v2/v3 e o fluxo de Coexistência passa a cair no padrão.
     *
     * O `confirmo: true` no corpo é exigido pelo servidor. A tela já pergunta,
     * mas isto não tem desfazer: um botão mal ligado custaria o atendimento de
     * uma loja que responde pelo aparelho.
     */
    const handleRegistrarNaNuvem = async () => {
      setRegistrando(true);
      try {
        const { data } = await api.post(
          `/whatsapp/${whatsAppId}/register-cloud`,
          { confirmo: true }
        );
        toast.success(
          "Número registrado na Cloud API. O app WhatsApp Business do celular não responde mais por ele."
        );
        if (data?.officialCoexistence === false) {
          setWhatsApp((antes) => ({ ...antes, officialCoexistence: false }));
        }
        await carregarEstadoDoHistorico();
      } catch (err) {
        // O motivo da Meta vem no erro ("already registered", PIN errado,
        // número em outra WABA) e é ele que muda o que a pessoa faz em
        // seguida — por isso o toastError, e não uma frase nossa.
        toastError(err);
      }
      setRegistrando(false);
    };

    // Estado da importação do histórico do app (Coexistência). Quem decide se
    // ainda dá para pedir é o backend — a janela é de 24h a partir do
    // onboarding, e duplicar essa regra aqui produziria um botão que aparece
    // sem poder funcionar.
    useEffect(() => {
      if (!whatsAppId) {
        setHistorico(null);
        return;
      }
      carregarEstadoDoHistorico();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [whatsAppId]);

  /*
   * Os funis, para o campo "Funil dos leads desta conexão".
   *
   * Falhar aqui não derruba o modal: sem a lista o campo simplesmente não
   * aparece, e a conexão continua usando o funil padrão — que é o
   * comportamento de antes de existirem funis.
   */
  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/pipelines");
        setPipelines(data || []);
      } catch (err) {
        console.log(err);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/prompt");
        setPrompts(data.prompts);

        const {data: dataIntegration} = await api.get("/queueIntegration");
        setIntegrations(dataIntegration.queueIntegrations);

      } catch (err) {
        toastError(err);
      }
    })();
  }, [whatsAppId]);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/queue");
        setQueues(data);
      } catch (err) {
        toastError(err);
      }
    })();
  }, []);

  // Silencioso de propósito: quem não é admin recebe 403 nesta rota, e um toast
  // de erro ao abrir o modal assustaria sem motivo.
  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/instagram/config");
        setIgConfigurado(Boolean(data?.configurado));
      } catch (err) {
        setIgConfigurado(false);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/messenger/config");
        setMsgrConfigurado(Boolean(data?.configurado));
      } catch (err) {
        setMsgrConfigurado(false);
      }
    })();
  }, []);

  // Autoriza as Páginas do Facebook num popup. Mesmo desenho do Instagram: o
  // token nunca passa pelo navegador — volta um handle e a lista { id, name }.
  const handleMessengerConnect = async (setFieldValue, currentName) => {
    setMsgrLoading(true);
    let popup = null;
    let watcher = null;

    const finish = () => {
      window.removeEventListener("message", onMessage);
      if (watcher) clearInterval(watcher);
      setMsgrLoading(false);
    };

    const onMessage = (event) => {
      if (!BACKEND_ORIGIN || event.origin !== BACKEND_ORIGIN) return;
      if (event.data?.source !== "messenger-login") return;

      finish();

      if (!event.data.ok) {
        toast.error(event.data.message || "Não foi possível conectar o Messenger.");
        return;
      }

      const conta = event.data.account || {};
      const paginas = conta.pages || [];
      setMsgrPaginas(paginas);
      setFieldValue("channel", "messenger");
      setFieldValue("messengerConnectHandle", conta.handle || "");
      // Uma Página só: já escolhida. Várias: o admin escolhe na lista.
      if (paginas.length === 1) {
        setFieldValue("messengerPageId", paginas[0].id);
        setFieldValue("messengerPageName", paginas[0].name);
        if (!currentName) setFieldValue("name", paginas[0].name);
      } else {
        setFieldValue("messengerPageId", "");
      }

      toast.success(
        "Facebook autorizado! Escolha a Página e salve a conexão — a autorização vale 15 minutos."
      );
    };

    try {
      const { data } = await api.get("/messenger/auth-url");
      window.addEventListener("message", onMessage);
      popup = window.open(
        data.url,
        "messenger-login",
        "width=600,height=760,menubar=no,toolbar=no"
      );
      if (!popup) {
        finish();
        toast.error(
          "O navegador bloqueou a janela de autorização. Libere os pop-ups deste site e tente de novo."
        );
        return;
      }
      watcher = setInterval(() => {
        if (popup.closed) finish();
      }, 500);
    } catch (err) {
      finish();
      toastError(err);
    }
  };

  const handleSaveWhatsApp = async (values) => {
    const whatsappData = {
      ...values, queueIds: selectedQueueIds, transferQueueId: selectedQueueId,
      promptId: selectedPrompt ? selectedPrompt : null,
      integrationId: selectedIntegration,
      // "" é o rótulo "funil padrão da empresa" no Select, e a coluna é
      // INTEGER: mandado cru, o Postgres recusa a gravação inteira. O
      // servidor também converte (`semStringVazia`, no
      // UpdateWhatsAppService), porque a aba aberta continua com o bundle
      // antigo por dias.
      pipelineId: values.pipelineId || null,
    };
    delete whatsappData["queues"];
    delete whatsappData["session"];

    try {
      if (whatsAppId) {
        await api.put(`/whatsapp/${whatsAppId}`, whatsappData);
      } else {
        await api.post("/whatsapp", whatsappData);
      }
      toast.success(i18n.t("whatsappModal.success"));
      handleClose();
    } catch (err) {
      toastError(err);
    }
  };

  const handleChangeQueue = (e) => {
    setSelectedQueueIds(e);
    setSelectedPrompt(null);
  };

  const handleChangePrompt = (e) => {
    setSelectedPrompt(e.target.value);
    setSelectedQueueIds([]);
  };

  const handleChangeIntegration = (e) => {
    setSelectedIntegration(e.target.value);
  }

  const handleClose = () => {
    onClose();
    setWhatsApp(initialState);
	  setSelectedQueueId(null);
    setSelectedQueueIds([]);
    setFbConnected(false);
    // O handle do Instagram vive no formulário e volta a "" com o initialState
    // acima — fechar o modal com uma autorização pendente simplesmente a
    // descarta, e o Redis a expira sozinho em 15 min.
    setIgLoading(false);
  };

  return (
    <div className={classes.root}>
      {/*
        * A confirmação é um diálogo e não um toast: o efeito é irreversível e
        * a pessoa precisa ler a frase antes, não depois.
        */}
      <ConfirmationModal
        title="Registrar o número na nuvem?"
        open={confirmarRegistro}
        onClose={setConfirmarRegistro}
        onConfirm={handleRegistrarNaNuvem}
      >
        O app WhatsApp Business do celular vai parar de funcionar neste número,
        e não há como desfazer. Faça isto só se o número não é atendido pelo
        aparelho.
      </ConfirmationModal>
      <Dialog
        open={open}
        onClose={handleClose}
        maxWidth="md"
        fullWidth
        scroll="paper"
      >
        <DialogTitle>
          {whatsAppId
            ? i18n.t("whatsappModal.title.edit")
            : i18n.t("whatsappModal.title.add")}
        </DialogTitle>
        <Formik
          initialValues={whatsApp}
          enableReinitialize={true}
          validationSchema={SessionSchema}
          onSubmit={(values, actions) => {
            setTimeout(() => {
              handleSaveWhatsApp(values);
              actions.setSubmitting(false);
            }, 400);
          }}
        >
          {({ values, touched, errors, isSubmitting, setFieldValue }) => (
            <Form>
              <DialogContent dividers>
                <div className={classes.multFieldLine}>
                  <Grid spacing={2} container>
                    <Grid item>
                      <Field
                        as={TextField}
                        label={i18n.t("whatsappModal.form.name")}
                        autoFocus
                        name="name"
                        error={touched.name && Boolean(errors.name)}
                        helperText={touched.name && errors.name}
                        variant="outlined"
                        margin="dense"
                        className={classes.textField}
                      />
                    </Grid>
                    <Grid style={{ paddingTop: 15 }} item>
                      <FormControlLabel
                        control={
                          <Field
                            as={Switch}
                            color="primary"
                            name="isDefault"
                            checked={values.isDefault}
                          />
                        }
                        label={i18n.t("whatsappModal.form.default")}
                      />
                    </Grid>
                  </Grid>
                </div>
                <FormControl
                  margin="dense"
                  variant="outlined"
                  fullWidth
                >
                  <InputLabel id="channel-select-label">
                    {i18n.t("whatsappModal.form.channel") || "Tipo de conexão"}
                  </InputLabel>
                  <Field
                    as={Select}
                    labelId="channel-select-label"
                    id="channel-select"
                    name="channel"
                    label={i18n.t("whatsappModal.form.channel") || "Tipo de conexão"}
                    disabled={Boolean(whatsAppId)}
                  >
                    {/* Baileys (QR Code) desativado temporariamente — reativar removendo o comentario abaixo */}
                    {/* <MenuItem value="baileys">WhatsApp (QR Code)</MenuItem> */}
                    <MenuItem value="official">WhatsApp API Oficial (Meta Cloud)</MenuItem>
                    <MenuItem value="instagram">Instagram Direct (Meta)</MenuItem>
                    <MenuItem value="messenger">Messenger (Página do Facebook)</MenuItem>
                    <MenuItem value="telegram">Telegram (bot / Telegram Business)</MenuItem>
                    <MenuItem value="hub">Hub NotificaMe (WhatsApp / Facebook / Instagram)</MenuItem>
                    <MenuItem value="iasolution">iaSolution Hub (WhatsApp)</MenuItem>
                    <MenuItem value="uazapi">WhatsApp (uazapi — QR Code)</MenuItem>
                  </Field>
                </FormControl>
                {values.channel === "official" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        textAlign: "center",
                      }}
                    >
                      <p style={{ margin: "0 0 8px", fontSize: 13 }}>
                        Conecte o WhatsApp automaticamente pelo Facebook — sem
                        precisar copiar tokens manualmente.
                      </p>
                      {/*
                        * Não há escolha a fazer aqui, e é isso que faz o fluxo
                        * servir a todo mundo: quem decide entre Coexistência e
                        * onboarding comum é a Meta, pelo número que o cliente
                        * digita na tela dela.
                        */}
                      <p
                        style={{
                          margin: "0 0 8px",
                          fontSize: 11,
                          color: "#888",
                        }}
                      >
                        Se o número já é usado no app <b>WhatsApp Business</b>, a
                        Meta reconhece sozinha e mantém o app do celular
                        funcionando (Coexistência) — para isso o número precisa
                        estar ativo no app há pelo menos <b>7 dias</b>, com o app
                        atualizado. Número novo segue o cadastro comum.
                      </p>
                      {/*
                        * Este aviso é a ÚNICA defesa contra o cliente cujo
                        * número não atende aos pré-requisitos: a Meta cai no
                        * fluxo padrão e migra o número, e de fora não há como
                        * impedir. O que dá para fazer é ensinar a reconhecer e
                        * abortar — o pedido de código por SMS ou ligação é o
                        * sinal, e ele aparece ANTES de o estrago acontecer.
                        */}
                      <p
                        style={{
                          margin: "0 0 8px",
                          fontSize: 11,
                          textAlign: "left",
                          padding: "6px 8px",
                          borderRadius: 4,
                          background: "rgba(211, 47, 47, 0.10)",
                          border: "1px solid rgba(211, 47, 47, 0.35)",
                          // Fundo claro fixo pede tinta fixa: herdar a cor do
                          // tema deixaria quase branco sobre quase branco no
                          // modo escuro.
                          color: "#7A1414",
                        }}
                      >
                        <b>Durante o cadastro, na tela do número:</b> se a Meta
                        pedir um <b>código por SMS ou ligação</b>, ela não
                        reconheceu o WhatsApp Business do aparelho — seguir dali
                        <b> migra o número e o app do celular para de funcionar
                        nele</b>, sem desfazer. Feche a janela e confira se o
                        número está no app há 7+ dias. O caminho certo avisa pelo
                        próprio WhatsApp, com um botão de <b>conectar</b> ou um
                        código para colar.
                      </p>
                      <Button
                        onClick={() =>
                          handleEmbeddedSignup(setFieldValue, values.name)
                        }
                        disabled={fbLoading}
                        variant="contained"
                        style={{
                          backgroundColor: "#1877F2",
                          color: "#fff",
                          textTransform: "none",
                          fontWeight: 600,
                        }}
                      >
                        {fbLoading
                          ? "Conectando..."
                          : fbConnected || (whatsAppId && values.officialPhoneNumberId)
                          ? "Reconectar com o Facebook"
                          : "Conectar com o Facebook"}
                        {fbLoading && (
                          <CircularProgress
                            size={18}
                            style={{ color: "#fff", marginLeft: 8 }}
                          />
                        )}
                      </Button>
                      {!(fbConnected || (whatsAppId && values.officialPhoneNumberId)) && (
                        <p style={{ margin: "8px 0 0", fontSize: 11, color: "#888" }}>
                          ou preencha os dados manualmente abaixo
                        </p>
                      )}
                    </div>
                    {(fbConnected || (whatsAppId && values.officialPhoneNumberId)) && (
                      <div
                        style={{
                          border: "1px solid #C8E6C9",
                          background: "#F1F8E9",
                          borderRadius: 8,
                          padding: "10px 14px",
                          margin: "8px 0 4px",
                          fontSize: 13,
                          color: "#2E7D32",
                        }}
                      >
                        <b>✓ Conectado à API Oficial</b>
                        {values.officialCoexistence && " · Coexistência ativa"}
                        <div style={{ marginTop: 4, fontSize: 12, color: "#5b6b5b" }}>
                          {values.officialPhoneNumberId
                            ? `Número (ID …${String(values.officialPhoneNumberId).slice(-4)})`
                            : ""}
                          {values.officialWabaId
                            ? ` · WABA …${String(values.officialWabaId).slice(-4)}`
                            : ""}
                        </div>
                        <div style={{ marginTop: 4, fontSize: 11, color: "#888" }}>
                          As credenciais são gerenciadas automaticamente. Para
                          trocá-las, use “Reconectar com o Facebook”.
                        </div>
                      </div>
                    )}
                    {/*
                      * Registrar o número na nuvem — o passo que TIRA o número
                      * do app do celular.
                      *
                      * Ele já foi automático dentro do Embedded Signup. Virou
                      * botão porque a Meta deprecia o Embedded Signup v2/v3 em
                      * 15/10/2026, e a partir daí o evento que decidia isso
                      * deixa de distinguir Coexistência de onboarding comum:
                      * cada conexão nova registraria o número, calada,
                      * derrubando o WhatsApp do celular do cliente.
                      *
                      * Fica escondido enquanto a conexão não está salva: a rota
                      * é /whatsapp/:id/register-cloud e não existe id antes.
                      */}
                    {whatsAppId && values.officialPhoneNumberId && (
                      <div
                        style={{
                          border: "1px solid rgba(211, 47, 47, 0.4)",
                          background: "rgba(211, 47, 47, 0.08)",
                          borderRadius: 8,
                          padding: "10px 14px",
                          margin: "4px 0 8px",
                          fontSize: 13,
                          // Fundo claro fixo pede tinta fixa: herdar a cor do
                          // tema deixaria quase branco sobre quase branco no
                          // modo escuro.
                          color: "#7A1414",
                        }}
                      >
                        <b>Registrar o número na nuvem</b>
                        <div style={{ marginTop: 4, fontSize: 12 }}>
                          Só para número que <b>não</b> é usado no app WhatsApp
                          Business. Depois disto o <b>app do celular para de
                          funcionar neste número</b>, e não há como desfazer.
                          {values.officialCoexistence &&
                            " Esta conexão está marcada como Coexistência — o app do celular está em uso."}
                        </div>
                        <Button
                          onClick={() => setConfirmarRegistro(true)}
                          variant="outlined"
                          size="small"
                          disabled={registrando}
                          style={{
                            marginTop: 8,
                            color: "#B71C1C",
                            borderColor: "rgba(211, 47, 47, 0.6)",
                          }}
                        >
                          {registrando ? "Registrando…" : "Registrar na nuvem"}
                        </Button>
                      </div>
                    )}
                    {historico?.aplicavel && (
                      <div
                        style={{
                          border: "1px solid #E5E2DA",
                          borderRadius: 8,
                          padding: "10px 14px",
                          margin: "4px 0 8px",
                          fontSize: 13,
                          // Fundo claro fixo pede tinta fixa: herdar a cor do
                          // tema deixaria quase branco sobre quase branco no
                          // modo escuro.
                          background: "#FAF9F7",
                          color: "#1A1A1A",
                        }}
                      >
                        <b>Histórico do celular</b>
                        <div style={{ marginTop: 4, fontSize: 12, color: "#5b5b5b" }}>
                          {textoDoHistorico(historico)}
                        </div>
                        {historico.podePedir && (
                          <Button
                            onClick={handlePedirHistorico}
                            color="primary"
                            variant="outlined"
                            size="small"
                            disabled={pedindoHistorico}
                            style={{ marginTop: 8 }}
                          >
                            {pedindoHistorico
                              ? "Pedindo…"
                              : "Importar histórico do celular"}
                          </Button>
                        )}
                      </div>
                    )}
                    {!(fbConnected || (whatsAppId && values.officialPhoneNumberId)) && (
                      <>
                        <div>
                          <Field
                            as={TextField}
                            label="Phone Number ID"
                            name="officialPhoneNumberId"
                            fullWidth
                            variant="outlined"
                            margin="dense"
                            helperText="ID do número de telefone (Cloud API) — usado para receber as mensagens."
                          />
                        </div>
                        <div>
                          <Field
                            as={TextField}
                            label="WhatsApp Business Account ID (WABA ID)"
                            name="officialWabaId"
                            fullWidth
                            variant="outlined"
                            margin="dense"
                          />
                        </div>
                        <div>
                          <Field
                            as={TextField}
                            label="Token de Acesso (Permanente)"
                            name="officialAccessToken"
                            fullWidth
                            multiline
                            rows={2}
                            variant="outlined"
                            margin="dense"
                            helperText="Token do System User com permissão whatsapp_business_messaging."
                          />
                        </div>
                        <div>
                          <Field
                            as={TextField}
                            label="Verify Token (webhook)"
                            name="officialVerifyToken"
                            fullWidth
                            variant="outlined"
                            margin="dense"
                            helperText="Token de verificação cadastrado na Meta ao configurar o webhook."
                          />
                        </div>
                        <div>
                          <Field
                            as={TextField}
                            label="Versão da API"
                            name="officialApiVersion"
                            fullWidth
                            variant="outlined"
                            margin="dense"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <TextField
                        label="Callback URL (cadastrar na Meta)"
                        value={`${process.env.REACT_APP_PUBLIC_URL || process.env.REACT_APP_BACKEND_URL || ""}/webhooks`}
                        fullWidth
                        variant="outlined"
                        margin="dense"
                        InputProps={{ readOnly: true }}
                        helperText="Cole esta URL no campo Callback URL do webhook do app na Meta."
                      />
                    </div>
                  </>
                )}
                {values.channel === "instagram" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        textAlign: "center",
                      }}
                    >
                      <p style={{ margin: "0 0 8px", fontSize: 13 }}>
                        Conecte o Instagram Direct entrando com a{" "}
                        <b>própria conta do Instagram</b>. Ela precisa ser{" "}
                        <b>Comercial ou de Criador</b> e estar com{" "}
                        <b>"Permitir acesso a mensagens"</b> ligado nas
                        configurações de privacidade. Não é preciso Página do
                        Facebook.
                      </p>
                      <p
                        style={{
                          margin: "0 0 8px",
                          fontSize: 11,
                          color: "#888",
                        }}
                      >
                        Atenção: o Instagram não tem template. Só é possível
                        responder dentro de <b>24h</b> desde a última mensagem
                        do cliente — passado esse prazo, não há como reabrir a
                        conversa.
                      </p>
                      <Tooltip
                        title={
                          igConfigurado
                            ? ""
                            : "Conexão do Instagram não configurada no servidor (INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET e INSTAGRAM_REDIRECT_URI)."
                        }
                      >
                        <span>
                          <Button
                            onClick={() =>
                              handleInstagramConnect(setFieldValue, values.name)
                            }
                            color="primary"
                            variant="contained"
                            disabled={igLoading || !igConfigurado}
                          >
                            {igLoading
                              ? "Conectando..."
                              : values.instagramUserId
                              ? "Conectar outra conta"
                              : "Conectar com Instagram"}
                          </Button>
                        </span>
                      </Tooltip>
                    </div>

                    {values.instagramUserId && (
                      <div>
                        <TextField
                          label="Conta autorizada"
                          value={
                            values.instagramUsername
                              ? `@${values.instagramUsername} (${values.instagramUserId})`
                              : values.instagramUserId
                          }
                          fullWidth
                          variant="outlined"
                          margin="dense"
                          InputProps={{ readOnly: true }}
                          helperText={
                            values.instagramConnectHandle
                              ? "Autorização pendente — salve a conexão para concluir."
                              : "Conta conectada."
                          }
                        />
                      </div>
                    )}
                  </>
                )}
                {values.channel === "messenger" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        textAlign: "center",
                      }}
                    >
                      <p style={{ margin: "0 0 8px", fontSize: 13 }}>
                        Conecte o Messenger entrando com o <b>Facebook</b>. Você
                        precisa ser <b>administrador (ou ter acesso a mensagens)</b>{" "}
                        da Página que vai atender.
                      </p>
                      <p style={{ margin: "0 0 8px", fontSize: 11, color: "#888" }}>
                        Atenção: o Messenger não tem template. Só é possível
                        responder dentro de <b>24h</b> desde a última mensagem do
                        cliente; passado o prazo, uma pessoa ainda pode responder
                        por até 7 dias se a Meta liberar o recurso Human Agent.
                      </p>
                      <Tooltip
                        title={
                          msgrConfigurado
                            ? ""
                            : "Conexão do Messenger não configurada no servidor (MESSENGER_REDIRECT_URI)."
                        }
                      >
                        <span>
                          <Button
                            onClick={() =>
                              handleMessengerConnect(setFieldValue, values.name)
                            }
                            color="primary"
                            variant="contained"
                            disabled={msgrLoading || !msgrConfigurado}
                          >
                            {msgrLoading
                              ? "Conectando..."
                              : values.messengerPageId || values.messengerHasToken
                              ? "Conectar outra Página"
                              : "Conectar com o Facebook"}
                          </Button>
                        </span>
                      </Tooltip>
                    </div>

                    {values.messengerConnectHandle && msgrPaginas.length > 1 && (
                      <FormControl margin="dense" variant="outlined" fullWidth>
                        <InputLabel id="messenger-page-label">Página</InputLabel>
                        <Select
                          labelId="messenger-page-label"
                          label="Página"
                          value={values.messengerPageId || ""}
                          onChange={(e) => {
                            const p = msgrPaginas.find((x) => x.id === e.target.value);
                            setFieldValue("messengerPageId", e.target.value);
                            setFieldValue("messengerPageName", p ? p.name : "");
                            if (p && !values.name) setFieldValue("name", p.name);
                          }}
                        >
                          {msgrPaginas.map((p) => (
                            <MenuItem key={p.id} value={p.id}>
                              {p.name}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                    )}

                    {values.messengerPageName && (
                      <div>
                        <TextField
                          label="Página"
                          value={values.messengerPageName}
                          fullWidth
                          variant="outlined"
                          margin="dense"
                          InputProps={{ readOnly: true }}
                          helperText={
                            values.messengerConnectHandle
                              ? "Autorização pendente — salve a conexão para concluir."
                              : "Página conectada."
                          }
                        />
                      </div>
                    )}
                  </>
                )}
                {values.channel === "telegram" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        fontSize: 13,
                      }}
                    >
                      <p style={{ margin: "0 0 8px" }}>
                        <b>1.</b> No Telegram, abra o <b>@BotFather</b>, mande{" "}
                        <b>/newbot</b> e copie o <b>token</b> que ele devolver.
                        <br />
                        <b>2.</b> Cole o token abaixo e salve.
                      </p>
                      <p style={{ margin: "0 0 8px" }}>
                        <b>Para receber as mensagens da sua conta</b> (Telegram
                        Premium): no BotFather ligue o <b>Business Mode</b> do
                        bot e, no Telegram, vá em Configurações →{" "}
                        <b>Telegram Business → Chatbots</b> e escolha este bot.
                        Sem isso, só chegam as conversas de quem abrir o bot.
                      </p>
                      <p style={{ margin: 0, fontSize: 11, color: "#888" }}>
                        O bot não inicia conversa: o cliente precisa mandar uma
                        mensagem (ou /start) primeiro. Não há janela de 24h.
                        Grupos são ignorados.
                      </p>
                    </div>
                    <div>
                      <Field
                        as={TextField}
                        label="Token do bot"
                        name="telegramBotToken"
                        type="password"
                        autoComplete="off"
                        fullWidth
                        variant="outlined"
                        margin="dense"
                        placeholder={
                          values.telegramHasToken
                            ? "Token já salvo — cole outro só para trocar"
                            : "123456789:ABC..."
                        }
                        helperText="O token dá controle total do bot. Ele é guardado no servidor e nunca volta para esta tela."
                      />
                    </div>
                    {values.telegramBotUsername && (
                      <div>
                        <TextField
                          label="Bot conectado"
                          value={`@${values.telegramBotUsername}`}
                          fullWidth
                          variant="outlined"
                          margin="dense"
                          InputProps={{ readOnly: true }}
                          helperText={
                            values.telegramBusinessUsername
                              ? `Conta Business ligada: ${values.telegramBusinessUsername}`
                              : "Nenhuma conta Telegram Business ligada ao bot."
                          }
                        />
                      </div>
                    )}
                  </>
                )}
                {values.channel === "hub" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        fontSize: 13,
                      }}
                    >
                      Conecte o canal no painel do{" "}
                      <strong>NotificaMe Hub</strong> (hub.notificame.com.br),
                      copie o <strong>token</strong> e o{" "}
                      <strong>identificador do canal</strong> e preencha abaixo.
                      O número/página é conectado lá, não aqui.
                    </div>
                    <FormControl
                      margin="dense"
                      variant="outlined"
                      fullWidth
                    >
                      <InputLabel id="hub-channel-select-label">
                        Canal do Hub
                      </InputLabel>
                      <Field
                        as={Select}
                        labelId="hub-channel-select-label"
                        id="hub-channel-select"
                        name="hubChannel"
                        label="Canal do Hub"
                      >
                        <MenuItem value="whatsapp">WhatsApp</MenuItem>
                        <MenuItem value="facebook">Facebook (Messenger)</MenuItem>
                        <MenuItem value="instagram">Instagram</MenuItem>
                      </Field>
                    </FormControl>
                    <div>
                      <Field
                        as={TextField}
                        label="Token do NotificaMe Hub"
                        name="hubToken"
                        fullWidth
                        multiline
                        rows={2}
                        variant="outlined"
                        margin="dense"
                        helperText="Token de autenticação obtido no painel do NotificaMe Hub."
                      />
                    </div>
                    <div>
                      <Field
                        as={TextField}
                        label="Identificador do canal (from)"
                        name="hubFrom"
                        fullWidth
                        variant="outlined"
                        margin="dense"
                        helperText="Identificador do remetente/canal no Hub (ex.: número do WhatsApp ou ID do canal)."
                      />
                    </div>
                    <div>
                      <TextField
                        label="URL do Webhook (cadastrar no NotificaMe)"
                        value={`${process.env.REACT_APP_PUBLIC_URL || process.env.REACT_APP_BACKEND_URL || ""}/hub-webhook`}
                        fullWidth
                        variant="outlined"
                        margin="dense"
                        InputProps={{ readOnly: true }}
                        helperText="Cole esta URL como webhook do canal no painel do NotificaMe Hub."
                      />
                    </div>
                  </>
                )}
                {values.channel === "iasolution" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        fontSize: 13,
                      }}
                    >
                      Conecte o número no painel do{" "}
                      <strong>iaSolution Hub</strong> (hub.iasolution.app),
                      abra <strong>Canais &gt; Detalhes do Canal</strong> e copie
                      o <strong>token do canal</strong>. O número é conectado lá,
                      não aqui.
                    </div>
                    <div>
                      <Field
                        as={TextField}
                        label="Token do canal (iaSolution)"
                        name="iasolutionToken"
                        fullWidth
                        multiline
                        rows={2}
                        variant="outlined"
                        margin="dense"
                        helperText="Token do canal obtido em Canais > Detalhes do Canal no painel do iaSolution."
                      />
                    </div>
                    {whatsAppId ? (
                      <div>
                        <TextField
                          label="URL do Webhook (cadastrar no iaSolution)"
                          value={`${process.env.REACT_APP_PUBLIC_URL || process.env.REACT_APP_BACKEND_URL || ""}/iasolution-webhook/${whatsAppId}`}
                          fullWidth
                          variant="outlined"
                          margin="dense"
                          InputProps={{ readOnly: true }}
                          helperText="Cole esta URL em Canais > Webhooks no painel do iaSolution."
                        />
                      </div>
                    ) : (
                      <div
                        style={{
                          fontSize: 12,
                          color: "#888",
                          padding: "4px 2px 0",
                        }}
                      >
                        Salve a conexão e edite-a para gerar a URL do webhook a
                        cadastrar no iaSolution.
                      </div>
                    )}
                  </>
                )}
                {values.channel === "uazapi" && (
                  <>
                    <div
                      style={{
                        border: "1px solid #682EE3",
                        borderRadius: 8,
                        padding: "12px 16px",
                        margin: "8px 0 4px",
                        fontSize: 13,
                      }}
                    >
                      Conexão via <strong>QR Code</strong>. Dê um nome à conexão e
                      clique em <strong>Salvar</strong>: o QR Code aparecerá na
                      tela de Conexões. Abra o WhatsApp no celular em{" "}
                      <strong>Aparelhos conectados &gt; Conectar um aparelho</strong>{" "}
                      e escaneie. O servidor uazapi já está configurado no sistema
                      — não é preciso informar tokens aqui.
                    </div>
                    <FormControlLabel
                      control={
                        <Field
                          as={Switch}
                          color="primary"
                          name="importGroups"
                          checked={values.importGroups}
                        />
                      }
                      label="Receber mensagens de grupos no CRM"
                    />
                    <p style={{ margin: "0 0 4px", fontSize: 11, color: "#888" }}>
                      Quando ligado, conversas de grupo aparecem no CRM. Mensagens
                      de grupo nunca são enviadas ao agente de IA.
                    </p>
                  </>
                )}
                <div>
                  <Field
                    as={TextField}
                    label={i18n.t("queueModal.form.greetingMessage")}
                    type="greetingMessage"
                    multiline
                    rows={4}
                    fullWidth
                    name="greetingMessage"
                    error={
                      touched.greetingMessage && Boolean(errors.greetingMessage)
                    }
                    helperText={
                      touched.greetingMessage && errors.greetingMessage
                    }
                    variant="outlined"
                    margin="dense"
                  />
                </div>
                <div>
                  <Field
                    as={TextField}
                    label={i18n.t("queueModal.form.complationMessage")}
                    type="complationMessage"
                    multiline
                    rows={4}
                    fullWidth
                    name="complationMessage"
                    error={
                      touched.complationMessage &&
                      Boolean(errors.complationMessage)
                    }
                    helperText={
                      touched.complationMessage && errors.complationMessage
                    }
                    variant="outlined"
                    margin="dense"
                  />
                </div>
                <div>
                  <Field
                    as={TextField}
                    label={i18n.t("queueModal.form.outOfHoursMessage")}
                    type="outOfHoursMessage"
                    multiline
                    rows={4}
                    fullWidth
                    name="outOfHoursMessage"
                    error={
                      touched.outOfHoursMessage &&
                      Boolean(errors.outOfHoursMessage)
                    }
                    helperText={
                      touched.outOfHoursMessage && errors.outOfHoursMessage
                    }
                    variant="outlined"
                    margin="dense"
                  />
                </div>
                <div>
                  <Field
                    as={TextField}
                    label={i18n.t("queueModal.form.ratingMessage")}
                    type="ratingMessage"
                    multiline
                    rows={4}
                    fullWidth
                    name="ratingMessage"
                    error={
                      touched.ratingMessage && Boolean(errors.ratingMessage)
                    }
                    helperText={touched.ratingMessage && errors.ratingMessage}
                    variant="outlined"
                    margin="dense"
                  />
                </div>
                <div>
                  <Field
                    as={TextField}
                    label={i18n.t("queueModal.form.token")}
                    type="token"
                    fullWidth
                    name="token"
                    variant="outlined"
                    margin="dense"
                  />
                </div>
                <QueueSelect
                  selectedQueueIds={selectedQueueIds}
                  onChange={(selectedIds) => handleChangeQueue(selectedIds)}
                />
                <FormControl
                  margin="dense"
                  variant="outlined"
                  fullWidth
                >
                  <InputLabel>
                    {i18n.t("whatsappModal.form.prompt")}
                  </InputLabel>
                  <Select
                    labelId="dialog-select-prompt-label"
                    id="dialog-select-prompt"
                    name="promptId"
                    value={selectedPrompt || ""}
                    onChange={handleChangePrompt}
                    label={i18n.t("whatsappModal.form.prompt")}
                    fullWidth
                    MenuProps={{
                      anchorOrigin: {
                        vertical: "bottom",
                        horizontal: "left",
                      },
                      transformOrigin: {
                        vertical: "top",
                        horizontal: "left",
                      },
                      getContentAnchorEl: null,
                    }}
                  >
                    {prompts.map((prompt) => (
                      <MenuItem
                        key={prompt.id}
                        value={prompt.id}
                      >
                        {prompt.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl
                  margin="dense"
                  variant="outlined"
                  fullWidth
                >
                  <InputLabel>
                    {i18n.t("whatsappModal.form.integration")}
                  </InputLabel>
                  <Select
                    labelId="dialog-select-integration-label"
                    id="dialog-select-integration"
                    name="promptId"
                    value={selectedIntegration || ""}
                    onChange={handleChangeIntegration}
                    label={i18n.t("whatsappModal.form.integration")}
                    fullWidth
                    MenuProps={{
                      anchorOrigin: {
                        vertical: "bottom",
                        horizontal: "left",
                      },
                      transformOrigin: {
                        vertical: "top",
                        horizontal: "left",
                      },
                      getContentAnchorEl: null,
                    }}
                  >
                    {integrations.map((prompt) => (
                      <MenuItem
                        key={prompt.id}
                        value={prompt.id}
                      >
                        {prompt.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <div>
                  <h3>{i18n.t("whatsappModal.form.queueRedirection")}</h3>
                  <p>{i18n.t("whatsappModal.form.queueRedirectionDesc")}</p>
				<Grid container spacing={2}>
                  <Grid item sm={6} >
                    <Field
                      fullWidth
                      type="number"
                      as={TextField}
                      label={i18n.t("whatsappModal.form.timeToTransfer")}
                      name="timeToTransfer"
                      error={touched.timeToTransfer && Boolean(errors.timeToTransfer)}
                      helperText={touched.timeToTransfer && errors.timeToTransfer}
                      variant="outlined"
                      margin="dense"
                      className={classes.textField}
                      InputLabelProps={{ shrink: values.timeToTransfer ? true : false }}
                    />

                  </Grid>

                  <Grid item sm={6}>
                    <QueueSelect
                      selectedQueueIds={selectedQueueId}
                      onChange={(selectedId) => {
                        setSelectedQueueId(selectedId)
                      }}
                      multiple={false}
                      title={i18n.t("whatsappModal.form.queue")}
                    />
                  </Grid>

                  </Grid>
                  {/*
                    FUNIL DOS LEADS DESTA CONEXÃO.

                    Só aparece com mais de um funil: com um só ele teria uma
                    opção que não separa nada. É o campo que resolve quem
                    atende dois públicos no mesmo painel (Varejo e Atacado) e
                    até aqui virava uma das conexões em COLUNA do quadro, por
                    não ter onde pôr.
                  */}
                  {pipelines.length > 1 && (
                    <Grid spacing={2} container>
                      <Grid xs={12} md={12} item>
                        <FormControl
                          variant="outlined"
                          margin="dense"
                          fullWidth
                        >
                          <InputLabel id="pipeline-selection-label">
                            Funil dos leads desta conexão
                          </InputLabel>
                          <Field
                            as={Select}
                            label="Funil dos leads desta conexão"
                            labelId="pipeline-selection-label"
                            name="pipelineId"
                          >
                            <MenuItem value="">Funil padrão da empresa</MenuItem>
                            {pipelines.map((p) => (
                              <MenuItem key={p.id} value={p.id}>
                                {p.name}
                              </MenuItem>
                            ))}
                          </Field>
                        </FormControl>
                      </Grid>
                    </Grid>
                  )}
                  <Grid spacing={2} container>
                    {/* ENCERRAR CHATS ABERTOS APÓS X HORAS */}
                    <Grid xs={12} md={12} item>
                      <Field
                        as={TextField}
                        label={i18n.t("whatsappModal.form.expiresTicket")}
                        fullWidth
                        name="expiresTicket"
                        variant="outlined"
                        margin="dense"
                        error={touched.expiresTicket && Boolean(errors.expiresTicket)}
                        helperText={touched.expiresTicket && errors.expiresTicket}
                      />
                    </Grid>
                  </Grid>
                  {/* MENSAGEM POR INATIVIDADE*/}
                  <div>
                    <Field
                      as={TextField}
                      label={i18n.t("whatsappModal.form.expiresInactiveMessage")}
                      multiline
                      rows={4}
                      fullWidth
                      name="expiresInactiveMessage"
                      error={touched.expiresInactiveMessage && Boolean(errors.expiresInactiveMessage)}
                      helperText={touched.expiresInactiveMessage && errors.expiresInactiveMessage}
                      variant="outlined"
                      margin="dense"
                    />
                  </div>
                </div>
              </DialogContent>
              <DialogActions>
                <Button
                  onClick={handleClose}
                  color="secondary"
                  disabled={isSubmitting}
                  variant="outlined"
                >
                  {i18n.t("whatsappModal.buttons.cancel")}
                </Button>
                <Button
                  type="submit"
                  color="primary"
                  disabled={isSubmitting}
                  variant="contained"
                  className={classes.btnWrapper}
                >
                  {whatsAppId
                    ? i18n.t("whatsappModal.buttons.okEdit")
                    : i18n.t("whatsappModal.buttons.okAdd")}
                  {isSubmitting && (
                    <CircularProgress
                      size={24}
                      className={classes.buttonProgress}
                    />
                  )}
                </Button>
              </DialogActions>
            </Form>
          )}
        </Formik>
      </Dialog>
    </div>
  );
};

export default React.memo(WhatsAppModal);
