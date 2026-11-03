import React, { useState, useEffect, useRef, useContext } from "react";

import * as Yup from "yup";
import { Formik, Form, Field } from "formik";
import { toast } from "react-toastify";
import { head } from "lodash";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import CircularProgress from "@material-ui/core/CircularProgress";
import AttachFileIcon from "@material-ui/icons/AttachFile";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import { i18n } from "../../translate/i18n";
import moment from "moment";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Tab,
  Tabs,
  Typography,
} from "@material-ui/core";
import { AuthContext } from "../../context/Auth/AuthContext";
import ConfirmationModal from "../ConfirmationModal";
import SmsSegmentCounter from "../SmsSegmentCounter";
import CampaignAudience from "../CampaignAudience";
import ConfirmarCustoDaCampanha from "../ConfirmarCustoDaCampanha";
import CampaignTemplateVariables from "../CampaignTemplateVariables";
import CampaignCarouselCards from "../CampaignCarouselCards";
import { ehCarrossel, cardsDoTemplate } from "../../helpers/carrosselDeTemplate";
import MediaAssetPicker from "../MediaAssetPicker";
import PreviaDoTemplate from "../PreviaDoTemplate";
import CreateTemplateModal from "../CreateTemplateModal";
import {
  tipoDoCabecalhoDeMidia,
  rodapeDoTemplate,
  botoesDoTemplate,
  previaDaMensagem,
} from "../../helpers/cabecalhoDoTemplate";

/**
 * Os campos que no banco são TEXTO e na tela são objeto — o filtro do
 * público e as variáveis do template.
 *
 * JSON quebrado vira objeto vazio em vez de derrubar a tela: um campo
 * corrompido não pode impedir alguém de abrir a campanha para corrigi-la.
 */
const lerJson = (bruto) => {
  if (!bruto) return {};
  if (typeof bruto === "object") return bruto;
  try {
    const lido = JSON.parse(bruto);
    return lido && typeof lido === "object" ? lido : {};
  } catch (err) {
    return {};
  }
};

/** O nome que a pessoa le. A chave e a do servidor. */
const NOME_DO_CANAL = {
  whatsapp: "WhatsApp",
  sms: "SMS",
  email: "E-mail",
};

const useStyles = makeStyles((theme) => ({
  blocoDeCanais: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 6,
    padding: theme.spacing(1.5),
    marginTop: theme.spacing(1),
  },
  tituloDeCanais: {
    marginBottom: theme.spacing(0.5),
  },
  avisoDeCanal: {
    color: theme.palette.tintaSuave,
  },
  /*
   * Cada canal ocupa a própria largura, e o checkbox fica no TOPO.
   *
   * Com o motivo em duas linhas, o alinhamento central do MUI punha o quadrado
   * no meio do texto — o que já era o defeito visível no print: o checkbox do
   * e-mail parecia pertencer à linha de cima.
   */
  canalDaLista: {
    alignItems: "flex-start",
    marginRight: theme.spacing(3),
    "& .MuiCheckbox-root": {
      paddingTop: 4,
    },
  },
  painelDoCanal: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 6,
    padding: theme.spacing(1.5),
    marginTop: theme.spacing(1),
  },
  root: {
    display: "flex",
    flexWrap: "wrap",
    backgroundColor: theme.palette.superficie
  },

  tabmsg: {
    backgroundColor: theme.palette.campaigntab,
  },

  textField: {
    marginRight: theme.spacing(1),
    flex: 1,
  },

  extraAttr: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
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

const CampaignSchema = Yup.object().shape({
  name: Yup.string()
    .min(2, i18n.t("campaigns.dialog.form.nameShort"))
    .max(50, i18n.t("campaigns.dialog.form.nameLong"))
    .required(i18n.t("campaigns.dialog.form.nameRequired")),
});

/**
 * O painel de UM canal: quando sai e o que sai.
 *
 * Componente proprio porque o do WhatsApp precisa buscar os templates da
 * conexao escolhida, e a conexao so existe dentro do render do Formik. Um
 * efeito ali dentro nao e possivel; num filho, e trivial.
 */
const PainelDoCanal = ({
  canal,
  whatsappId,
  editavel,
  onChange,
  classes,
  contactListId,
  resumoDoPublico,
  onPendenciaDeMidia,
}) => {
  const [templates, setTemplates] = useState([]);
  const [erroDeTemplate, setErroDeTemplate] = useState(null);
  // Criar um template sem sair da campanha: a lista é relida quando o modal
  // fecha, e o novo aparece em "Em análise" até a Meta aprovar.
  const [criandoTemplate, setCriandoTemplate] = useState(false);
  const [recarga, setRecarga] = useState(0);
  // O arquivo escolhido, para a prévia mostrar a arte de verdade.
  const [midiaEscolhida, setMidiaEscolhida] = useState(null);

  const templateEscolhido = templates.find((x) => x.name === canal.templateName);
  const tipoDeMidia = tipoDoCabecalhoDeMidia(templateEscolhido);

  /*
   * O template pede mídia e não há arquivo: é o que a Meta recusaria contato a
   * contato (132012). O modal usa isto para barrar o "salvar" com o motivo, em
   * vez de deixar o erro aparecer só no disparo.
   */
  const faltaMidia = canal.channel === "whatsapp" && Boolean(tipoDeMidia) && !canal.headerMediaId;
  useEffect(() => {
    if (onPendenciaDeMidia) onPendenciaDeMidia(canal.channel, faltaMidia);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faltaMidia, canal.channel]);

  // Canal desmarcado: a pendência dele some junto. Sem isto, tirar o WhatsApp
  // de uma campanha deixaria o "salvar" travado por uma mídia que ninguém mais
  // pede.
  useEffect(
    () => () => {
      if (onPendenciaDeMidia) onPendenciaDeMidia(canal.channel, false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    if (!canal.headerMediaId) {
      setMidiaEscolhida(null);
      return undefined;
    }
    let vivo = true;
    (async () => {
      try {
        const { data } = await api.get("/funnels/media");
        if (!vivo) return;
        setMidiaEscolhida(
          (data?.assets || []).find((a) => a.id === Number(canal.headerMediaId)) || null
        );
      } catch (err) {
        if (vivo) setMidiaEscolhida(null);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [canal.headerMediaId]);

  useEffect(() => {
    if (canal.channel !== "whatsapp" || !whatsappId) return undefined;

    let vivo = true;

    (async () => {
      try {
        const { data } = await api.get(`/official-templates/${whatsappId}`);
        if (!vivo) return;

        /*
         * Só os APROVADOS. Oferecer um template em análise deixaria montar uma
         * campanha que a Meta recusa contato a contato, com o erro aparecendo
         * só no disparo.
         */
        const aprovados = (data?.data || data || []).filter(
          (t) => String(t.status).toUpperCase() === "APPROVED"
        );

        setTemplates(aprovados);
        setErroDeTemplate(null);
      } catch (err) {
        if (!vivo) return;
        setTemplates([]);
        setErroDeTemplate("Não foi possível carregar os templates desta conexão.");
      }
    })();

    return () => {
      vivo = false;
    };
  }, [canal.channel, whatsappId, recarga]);

  return (
    <div className={classes.painelDoCanal}>
      <Typography variant="subtitle2">{NOME_DO_CANAL[canal.channel]}</Typography>

      <Grid container spacing={2}>
        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            type="number"
            label="Sai depois de (minutos)"
            helperText={
              canal.delayMinutes > 0
                ? "contado a partir do início da campanha"
                : "sai junto com o início"
            }
            value={canal.delayMinutes}
            onChange={onChange(canal.channel, "delayMinutes")}
            disabled={!editavel}
          />
        </Grid>

        {canal.channel === "whatsapp" && (
          <Grid item xs={12} sm={8}>
            <TextField
              select
              fullWidth
              variant="outlined"
              size="small"
              label="Template aprovado"
              value={canal.templateName || ""}
              onChange={(e) => {
                const t = templates.find((x) => x.name === e.target.value);
                onChange(canal.channel, "templateName")(e);
                if (t) {
                  onChange(canal.channel, "templateLanguage")({
                    target: { value: t.language },
                  });
                }
                // Outro template pode pedir outro tipo de mídia (ou nenhuma):
                // o arquivo do anterior não vale, e levá-lo adiante mandaria
                // à Meta um cabeçalho que ela recusa.
                if (tipoDoCabecalhoDeMidia(t) !== tipoDeMidia) {
                  onChange(canal.channel, "headerMediaId")({
                    target: { value: null },
                  });
                }
                // Carrossel: um valor por card do template aprovado; outro
                // template zera, porque a quantidade e o tipo de mídia mudam.
                onChange(canal.channel, "carouselCards")({
                  target: {
                    value: ehCarrossel(t)
                      ? cardsDoTemplate(t).map(() => ({ mediaAssetId: null, variaveis: {} }))
                      : null,
                  },
                });
              }}
              disabled={!editavel || !whatsappId}
              helperText={
                erroDeTemplate ||
                (!whatsappId
                  ? "Escolha a conexão primeiro."
                  : templates.length
                  ? "Fora da janela de 24h a Meta só aceita template aprovado."
                  : "Nenhum template aprovado nesta conexão.")
              }
            >
              {templates.map((t) => (
                <MenuItem key={t.id || t.name} value={t.name}>
                  {t.name} ({t.language}){ehCarrossel(t) ? " · carrossel" : ""}
                </MenuItem>
              ))}
            </TextField>

            {/*
              As variáveis {{n}} do template escolhido.

              Sem elas o disparo mandava o template SEM parâmetro e a Meta
              recusava (132000): dos 47 templates aprovados, 15 têm variável
              — justamente os de marketing, que trazem o nome do cliente.
              Ou seja, aqueles 15 não podiam ser usados numa campanha.
            */}
            <CampaignTemplateVariables
              template={templates.find((t) => t.name === canal.templateName)}
              valores={canal.templateVariables || {}}
              onChange={(v) =>
                onChange(canal.channel, "templateVariables")({
                  target: { value: v },
                })
              }
              disabled={!editavel}
              totalDoPublico={resumoDoPublico?.total ?? null}
              semNomeNoPublico={resumoDoPublico?.semNome ?? null}
            />

            {ehCarrossel(templateEscolhido) && (
              <CampaignCarouselCards
                template={templateEscolhido}
                valores={canal.carouselCards || []}
                onChange={(v) =>
                  onChange(canal.channel, "carouselCards")({ target: { value: v } })
                }
                disabled={!editavel}
                totalDoPublico={resumoDoPublico?.total ?? null}
                semNomeNoPublico={resumoDoPublico?.semNome ?? null}
              />
            )}

            {/*
              A MÍDIA da mensagem, no lugar em que a mensagem é montada.

              Campanha de WhatsApp só sai por template, e imagem, vídeo ou PDF
              só podem ir no CABEÇALHO dele. Quando o template escolhido tem
              cabeçalho de mídia o seletor aparece aqui — a biblioteca da
              empresa, ou subir um arquivo novo —, e quando não tem, não
              aparece: a Meta recusa tanto a falta quanto o excesso.

              Antes a mídia vivia numa "Lista de arquivos" à parte, que só
              valia para o Baileys. O disparo oficial nunca a enviou.
            */}
            {tipoDeMidia && (
              <div style={{ marginTop: 12 }}>
                <MediaAssetPicker
                  value={canal.headerMediaId || ""}
                  mediaType={tipoDeMidia}
                  label={
                    { image: "Imagem do cabeçalho", video: "Vídeo do cabeçalho", document: "PDF do cabeçalho" }[tipoDeMidia]
                  }
                  onChange={(id) =>
                    onChange(canal.channel, "headerMediaId")({ target: { value: id } })
                  }
                />
              </div>
            )}

            {templateEscolhido && (
              <PreviaDoTemplate
                texto={previaDaMensagem(templateEscolhido, canal.templateVariables)}
                rodape={rodapeDoTemplate(templateEscolhido)}
                botoes={botoesDoTemplate(templateEscolhido)}
                tipoDeMidia={tipoDeMidia}
                midia={midiaEscolhida}
              />
            )}

            {editavel && whatsappId && (
              <div style={{ marginTop: 8 }}>
                <Button
                  size="small"
                  color="primary"
                  onClick={() => setCriandoTemplate(true)}
                >
                  Criar um template novo
                </Button>
                <Typography variant="caption" color="textSecondary" display="block">
                  Um template novo precisa ser aprovado pela Meta antes de
                  aparecer aqui como aprovado.
                </Typography>
              </div>
            )}

            <CreateTemplateModal
              open={criandoTemplate}
              onClose={() => setCriandoTemplate(false)}
              onCreated={() => setRecarga((n) => n + 1)}
              initialWhatsappId={whatsappId}
            />
          </Grid>
        )}

        {canal.channel === "email" && (
          <Grid item xs={12} sm={8}>
            <TextField
              fullWidth
              variant="outlined"
              size="small"
              label="Assunto"
              placeholder="Oferta da semana"
              value={canal.subject || ""}
              onChange={onChange(canal.channel, "subject")}
              disabled={!editavel}
            />
          </Grid>
        )}

        {canal.channel !== "whatsapp" && (
          <Grid item xs={12}>
            <TextField
              fullWidth
              multiline
              rows={4}
              variant="outlined"
              size="small"
              label={
                canal.channel === "sms" ? "Texto do SMS" : "Texto do e-mail"
              }
              value={canal.message || ""}
              onChange={onChange(canal.channel, "message")}
              disabled={!editavel}
            />

            {/* Só no SMS: é o único canal em que cada caractere a mais custa
                dinheiro, e o custo precisa aparecer ANTES do disparo. */}
            {canal.channel === "sms" && (
              <SmsSegmentCounter
                text={canal.message || ""}
                contactListId={contactListId}
              />
            )}
          </Grid>
        )}
      </Grid>
    </div>
  );
};

const CampaignModal = ({
  open,
  onClose,
  campaignId,
  initialValues,
  onSave,
  resetPagination,
}) => {
  const classes = useStyles();
  const isMounted = useRef(true);
  const { user } = useContext(AuthContext);
  const { companyId } = user;
  const [file, setFile] = useState(null);

  const initialState = {
    name: "",
    message1: "",
    message2: "",
    message3: "",
    message4: "",
    message5: "",
    status: "INATIVA", // INATIVA, PROGRAMADA, EM_ANDAMENTO, CANCELADA, FINALIZADA,
    scheduledAt: "",
    whatsappId: "",
    contactListId: "",
    tagListId: "Nenhuma",
    /*
     * Campanha NOVA nasce filtrando a base.
     *
     * O default da COLUNA continua `list`, e são coisas diferentes: aquele
     * protege linhas já gravadas, este decide onde a pessoa começa. Como
     * não há uma única campanha na base, não há comportamento a preservar —
     * e nascer em `list` faria toda campanha nova começar no caminho que
     * não funciona: as listas têm 1 contato contra 139.643 na base.
     */
    audienceSource: "contacts",
    audienceFilters: {},
    channel: "whatsapp",
    companyId,
  };

  const [campaign, setCampaign] = useState(initialState);

  /*
   * O resumo da prévia do público, para o bloco de variáveis dizer quantos
   * contatos vão cair no texto de reserva. Ele mora no modal, e não em cada
   * canal, porque o público é UM só para a campanha inteira.
   */
  const [resumoDoPublico, setResumoDoPublico] = useState(null);

  /*
   * O popup de custo na Meta, mostrado ANTES de agendar um disparo. Guarda os
   * `values` do formulário para o botão "Confirmar disparo" salvar de verdade.
   */
  const [confirmacaoDeCusto, setConfirmacaoDeCusto] = useState({
    aberto: false,
    carregando: false,
    dados: null,
    values: null,
  });
  const [whatsapps, setWhatsapps] = useState([]);
  const [contactLists, setContactLists] = useState([]);
  const [messageTab, setMessageTab] = useState(0);
  const [attachment, setAttachment] = useState(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [campaignEditable, setCampaignEditable] = useState(true);
  const attachmentFile = useRef(null);
  const [tagLists, setTagLists] = useState([]);

  /*
   * Quais canais esta empresa consegue usar, e por que nao.
   *
   * Vem prontos do servidor (`GET /campaigns/channels`). A tela ja tentou
   * decidir isso sozinha e o resultado foi uma empresa com conta propria de
   * SMS vendo o canal como "nao contratado".
   */
  const [canaisDisponiveis, setCanaisDisponiveis] = useState([]);

  /** os canais DESTA campanha, com texto, assunto, template e atraso */
  const [canais, setCanais] = useState([]);

  /*
   * "Lista de arquivos", Msg. 1 a 5 e o botão Anexar são do modelo ANTIGO de
   * campanha, que só valia para o Baileys — e não há conexão Baileys nesta
   * operação. Com canais escolhidos, cada canal carrega a própria mensagem
   * (template, texto do SMS, e-mail) e a mídia vai no cabeçalho do template.
   * Deixar os dois à vista fazia a pessoa montar a mensagem ali, e ela nunca
   * sair. O bloco antigo continua para campanha que ainda não tem canal.
   */
  const modeloAntigo = canais.length === 0;



  useEffect(() => {
    if (!open) return;
    (async () => {
      /*
       * UMA chamada, uma resposta. Antes eram duas — o saldo da revenda de SMS
       * e mais nada —, e era a tela que combinava os campos para decidir se o
       * canal aparecia. Foi assim que uma empresa com conta propria de SMS
       * ficou vendo "nao contratado".
       */
      try {
        const { data } = await api.get("/campaigns/channels");
        setCanaisDisponiveis(data.canais || []);
      } catch (err) {
        setCanaisDisponiveis([]);
      }
    })();
  }, [open]);

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/files/", {
          params: { companyId }
        });

        setFile(data.files);
      } catch (err) {
        toastError(err);
      }
    })();
  }, []);

  useEffect(() => {
    if (isMounted.current) {
      if (initialValues) {
        setCampaign((prevState) => {
          return { ...prevState, ...initialValues };
        });
      }

      api
        .get(`/contact-lists/list`, { params: { companyId } })
        .then(({ data }) => setContactLists(data));

      api
        .get(`/whatsapp`, { params: { companyId, session: 0 } })
        .then(({ data }) => setWhatsapps(data));

      api.get(`/tags`, { params: { companyId } })
        .then(({ data }) => {
          const fetchedTags = data.tags;
          // Perform any necessary data transformation here
          const formattedTagLists = fetchedTags.map((tag) => ({
            id: tag.id,
            name: tag.name,
          }));
          setTagLists(formattedTagLists);
        })
        .catch((error) => {
          console.error("Error retrieving tags:", error);
        });
        
      if (!campaignId) {
        // Campanha nova nasce sem canal: a pessoa escolhe. Herdar os do
        // ultimo que ela abriu mandaria a campanha por um canal que ninguem
        // marcou.
        setCanais([]);
        return;
      }

      api.get(`/campaigns/${campaignId}`).then(({ data }) => {
        setCampaign((prev) => {
          let prevCampaignData = Object.assign({}, prev);

          Object.entries(data).forEach(([key, value]) => {
            if (key === "scheduledAt" && value !== "" && value !== null) {
              prevCampaignData[key] = moment(value).format("YYYY-MM-DDTHH:mm");
            } else {
              prevCampaignData[key] = value === null ? "" : value;
            }
          });

          /*
           * O filtro do público volta como TEXTO e a tela trabalha com
           * objeto. Sem converter, o seletor abriria em branco — e um
           * 'salvar' gravaria o filtro vazio por cima, o que numa campanha
           * quer dizer 'todos os contatos da empresa'.
           */
          return {
            ...prevCampaignData,
            tagListId: data.tagId || "Nenhuma",
            audienceSource: data.audienceSource || "list",
            audienceFilters: lerJson(data.audienceFilters),
          };
        });

        /*
         * Sem isto a tela abriria a campanha sem saber quais canais ela tem, e
         * um "salvar" gravaria a lista VAZIA por cima dos canais gravados.
         */
        setCanais(
          (data.channels || []).map((c) => ({
            channel: c.channel,
            delayMinutes: c.delayMinutes || 0,
            message: c.message || "",
            subject: c.subject || "",
            templateName: c.templateName || "",
            templateLanguage: c.templateLanguage || "",
            /*
             * O banco guarda TEXTO; a tela trabalha com objeto. Sem ler aqui,
             * reabrir a campanha mostraria as variáveis em branco — e um
             * 'salvar' gravaria o vazio por cima do que estava configurado.
             */
            templateVariables: lerJson(c.templateVariables),
            // Sem ler aqui, reabrir a campanha mostraria o canal sem a mídia —
            // e o "salvar" gravaria o vazio por cima dela.
            headerMediaId: c.headerMediaId || null,
            // Idem para os cards do carrossel: nulo = template comum.
            carouselCards: (() => {
              const lido = lerJson(c.carouselCards);
              return Array.isArray(lido) && lido.length ? lido : null;
            })(),
          }))
        );
      });
    }
  }, [campaignId, open, initialValues, companyId]);

  useEffect(() => {
    const now = moment();
    const scheduledAt = moment(campaign.scheduledAt);
    const moreThenAnHour =
      !Number.isNaN(scheduledAt.diff(now)) && scheduledAt.diff(now, "hour") > 1;
    const isEditable =
      campaign.status === "INATIVA" ||
      (campaign.status === "PROGRAMADA" && moreThenAnHour);

    setCampaignEditable(isEditable);
  }, [campaign.status, campaign.scheduledAt]);

  const handleClose = () => {
    onClose();
    setCampaign(initialState);
  };

  const handleAttachmentFile = (e) => {
    const file = head(e.target.files);
    if (file) {
      setAttachment(file);
    }
  };

  /** Marca ou desmarca um canal, preservando o que ja foi digitado nele. */
  const alternarCanal = (channel) => {
    setCanais((atual) => {
      if (atual.some((c) => c.channel === channel)) {
        return atual.filter((c) => c.channel !== channel);
      }

      /*
       * O primeiro canal marcado sai na hora; os seguintes ganham uma
       * sugestao de intervalo. Zero em todos faria os tres sairem no mesmo
       * minuto, que e exatamente o que nao se quer.
       */
      const sugestao = atual.length === 0 ? 0 : atual.length * 60;

      return [
        ...atual,
        {
          channel,
          delayMinutes: sugestao,
          message: "",
          subject: "",
          templateVariables: {},
          templateName: "",
          templateLanguage: "",
          headerMediaId: null,
          carouselCards: null,
        },
      ];
    });
  };

  // Qual canal está com o template pedindo mídia e sem arquivo escolhido. Cada
  // painel avisa o dele; o "salvar" lê daqui e barra com o motivo.
  const [pendenciasDeMidia, setPendenciasDeMidia] = useState({});
  const avisarPendenciaDeMidia = (canal, pendente) =>
    setPendenciasDeMidia((atual) =>
      atual[canal] === pendente ? atual : { ...atual, [canal]: pendente }
    );

  const mudarCanal = (channel, campo) => (e) => {
    const valor = e.target.value;

    setCanais((atual) =>
      atual.map((c) => (c.channel === channel ? { ...c, [campo]: valor } : c))
    );
  };

  /*
   * O salvamento de fato. Separado do `handleSaveCampaign` porque o disparo
   * (campanha com data agendada) passa antes pelo popup de custo na Meta, e é o
   * botão "Confirmar disparo" que chama isto.
   */
  const salvarCampanha = async (values) => {
    try {
      const dataValues = {};
      Object.entries(values).forEach(([key, value]) => {
        if (key === "scheduledAt" && value !== "" && value !== null) {
          dataValues[key] = moment(value).format("YYYY-MM-DD HH:mm:ss");
        } else {
          dataValues[key] = value === "" ? null : value;
        }
      });

      /*
       * Os canais vao FORA do Formik: eles sao uma lista de objetos, e o laco
       * acima transforma "" em null — o que apagaria o texto de um canal que a
       * pessoa deixou em branco de proposito.
       */
      dataValues.channels = canais;

      if (campaignId) {
        await api.put(`/campaigns/${campaignId}`, dataValues);

        if (attachment != null) {
          const formData = new FormData();
          formData.append("file", attachment);
          await api.post(`/campaigns/${campaignId}/media-upload`, formData);
        }
        handleClose();
      } else {
        const { data } = await api.post("/campaigns", dataValues);

        if (attachment != null) {
          const formData = new FormData();
          formData.append("file", attachment);
          await api.post(`/campaigns/${data.id}/media-upload`, formData);
        }
        if (onSave) {
          onSave(data);
        }
        handleClose();
      }
      toast.success(i18n.t("campaigns.toasts.success"));
    } catch (err) {
      console.log(err);
      toastError(err);
    }
  };

  const handleSaveCampaign = async (values) => {
    /*
     * Campanha agendada sem canal (ou WhatsApp sem conexão) não sai para
     * ninguém — foi o caso da campanha 14 em 03/11/2026. O servidor também
     * recusa; aqui é para a pessoa saber antes, com a campanha aberta.
     */
    const agendada = values.scheduledAt !== "" && values.scheduledAt != null;
    if (agendada && !(canais || []).length) {
      toast.warn(
        "Marque ao menos um canal (WhatsApp, SMS ou e-mail) e preencha-o antes de agendar o disparo."
      );
      return;
    }
    if (
      agendada &&
      (canais || []).some((c) => c.channel === "whatsapp") &&
      !values.whatsappId
    ) {
      toast.warn("Escolha a conexão de WhatsApp por onde a campanha vai sair.");
      return;
    }

    /*
     * As duas coisas que a Meta ou o disparo recusariam DEPOIS — e que, a esta
     * altura, dá para dizer em português e com a campanha ainda aberta.
     */
    if (pendenciasDeMidia.whatsapp) {
      toast.warn(
        "O template escolhido leva imagem, vídeo ou PDF no cabeçalho: escolha o arquivo antes de salvar."
      );
      return;
    }

    if (
      values.audienceSource === "contacts" &&
      values.audienceFilters?.somenteEscolhidos &&
      !(values.audienceFilters.contactIds || []).length
    ) {
      toast.warn("Escolha ao menos um contato para receber a campanha.");
      return;
    }

    /*
     * Disparo = campanha com data agendada (o backend a vira PROGRAMADA). É o
     * momento de "fazer um disparo", e só aqui mostramos o custo na Meta. Salvar
     * um rascunho (sem data) não dispara nada e não abre o popup.
     */
    const vaiDisparar = values.scheduledAt !== "" && values.scheduledAt != null;
    const canalWhatsapp = (canais || []).find(
      (c) => c.channel === "whatsapp" && c.templateName
    );
    const total = resumoDoPublico?.total || 0;

    if (vaiDisparar && canalWhatsapp && values.whatsappId && total > 0) {
      setConfirmacaoDeCusto({
        aberto: true,
        carregando: true,
        dados: null,
        values,
      });
      try {
        const { data } = await api.post("/campaigns/cost-estimate", {
          whatsappId: values.whatsappId,
          templateName: canalWhatsapp.templateName,
          contatos: total,
        });
        setConfirmacaoDeCusto((c) => ({
          ...c,
          carregando: false,
          dados: data,
        }));
      } catch (err) {
        /*
         * A estimativa é informativa: se ela falhar, NÃO trava o disparo. Fecha
         * o popup e salva direto — o contrário faria uma consulta de preço
         * impedir o envio, que é o oposto do que ela serve.
         */
        setConfirmacaoDeCusto({
          aberto: false,
          carregando: false,
          dados: null,
          values: null,
        });
        await salvarCampanha(values);
      }
      return;
    }

    await salvarCampanha(values);
  };

  const deleteMedia = async () => {
    if (attachment) {
      setAttachment(null);
      attachmentFile.current.value = null;
    }

    if (campaign.mediaPath) {
      await api.delete(`/campaigns/${campaign.id}/media-upload`);
      setCampaign((prev) => ({ ...prev, mediaPath: null, mediaName: null }));
      toast.success(i18n.t("campaigns.toasts.deleted"));
    }
  };

  const renderMessageField = (identifier, values) => {
    return (
      <>
        <Field
          as={TextField}
          id={identifier}
          name={identifier}
          fullWidth
          rows={5}
          label={i18n.t(`campaigns.dialog.form.${identifier}`)}
          placeholder={i18n.t("campaigns.dialog.form.messagePlaceholder")}
          multiline={true}
          variant="outlined"
          helperText={i18n.t("campaigns.dialog.form.helper")}
          disabled={!campaignEditable && campaign.status !== "CANCELADA"}
        />
        {/* Só no SMS: é o único canal em que cada caractere a mais custa
            dinheiro, e o custo precisa aparecer ANTES do disparo. */}
        {values?.channel === "sms" && (
          <SmsSegmentCounter
            text={values[identifier] || ""}
            contactListId={values.contactListId}
          />
        )}
      </>
    );
  };

  const cancelCampaign = async () => {
    try {
      await api.post(`/campaigns/${campaign.id}/cancel`);
      toast.success(i18n.t("campaigns.toasts.cancel"));
      setCampaign((prev) => ({ ...prev, status: "CANCELADA" }));
      resetPagination();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const restartCampaign = async () => {
    try {
      await api.post(`/campaigns/${campaign.id}/restart`);
      toast.success(i18n.t("campaigns.toasts.restart"));
      setCampaign((prev) => ({ ...prev, status: "EM_ANDAMENTO" }));
      resetPagination();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className={classes.root}>
      <ConfirmationModal
        title={i18n.t("campaigns.confirmationModal.deleteTitle")}
        open={confirmationOpen}
        onClose={() => setConfirmationOpen(false)}
        onConfirm={deleteMedia}
      >
        {i18n.t("campaigns.confirmationModal.deleteMessage")}
      </ConfirmationModal>
      <ConfirmarCustoDaCampanha
        open={confirmacaoDeCusto.aberto}
        carregando={confirmacaoDeCusto.carregando}
        dados={confirmacaoDeCusto.dados}
        onCancel={() =>
          setConfirmacaoDeCusto({
            aberto: false,
            carregando: false,
            dados: null,
            values: null,
          })
        }
        onConfirm={() => {
          const values = confirmacaoDeCusto.values;
          setConfirmacaoDeCusto({
            aberto: false,
            carregando: false,
            dados: null,
            values: null,
          });
          if (values) salvarCampanha(values);
        }}
      />
      <Dialog
        open={open}
        onClose={handleClose}
        fullWidth
        maxWidth="md"
        scroll="paper"
      >
        <DialogTitle id="form-dialog-title">
          {campaignEditable ? (
            <>
              {campaignId
                ? `${i18n.t("campaigns.dialog.update")}`
                : `${i18n.t("campaigns.dialog.new")}`}
            </>
          ) : (
            <>{`${i18n.t("campaigns.dialog.readonly")}`}</>
          )}
        </DialogTitle>
        <div style={{ display: "none" }}>
          <input
            type="file"
            ref={attachmentFile}
            onChange={(e) => handleAttachmentFile(e)}
          />
        </div>
        <Formik
          initialValues={campaign}
          enableReinitialize={true}
          validationSchema={CampaignSchema}
          onSubmit={(values, actions) => {
            setTimeout(() => {
              handleSaveCampaign(values);
              actions.setSubmitting(false);
            }, 400);
          }}
        >
          {({ values, errors, touched, isSubmitting, setFieldValue }) => (
            <Form>
              <DialogContent dividers>
                <Grid spacing={2} container>
                  <Grid xs={12} md={9} item>
                    <Field
                      as={TextField}
                      label={i18n.t("campaigns.dialog.form.name")}
                      name="name"
                      error={touched.name && Boolean(errors.name)}
                      helperText={touched.name && errors.name}
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.textField}
                      disabled={!campaignEditable}
                    />
                  </Grid>
                  {/*
                    QUEM RECEBE.

                    Era um seletor de lista importada e mais nada — e as listas
                    tinham 1 contato em toda a base, contra 139.643 reais. O
                    componente traz o filtro sobre a base e, com ele, o número
                    do público ANTES do disparo: em massa não há desfazer.
                  */}
                  <Grid xs={12} item>
                    <CampaignAudience
                      origem={values.audienceSource}
                      filtros={values.audienceFilters}
                      contactListId={values.contactListId}
                      listas={contactLists}
                      disabled={!campaignEditable}
                      onChangeOrigem={(v) => setFieldValue("audienceSource", v)}
                      onChangeFiltros={(f) => setFieldValue("audienceFilters", f)}
                      onChangeContactList={(v) => setFieldValue("contactListId", v)}
                      onResumo={setResumoDoPublico}
                    />
                  </Grid>

                  {/*
                    A "Lista de Tags" é do caminho ANTIGO: ela gera uma lista
                    de contatos a partir de uma etiqueta. Com o público por
                    filtro, ela vira uma segunda forma de filtrar por
                    etiqueta — e duas configurações para a mesma coisa é o
                    que este projeto evita em toda parte. Some quando o
                    público vem da base; continua onde ainda serve.
                  */}
                  {values.audienceSource !== "contacts" && (
                  <Grid xs={12} md={4} item>
                    <FormControl
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.formControl}
                    >
                      <InputLabel id="tagList-selection-label">
                        {i18n.t("campaigns.dialog.form.tagList")}
                      </InputLabel>
                      <Field
                        as={Select}
                        label={i18n.t("campaigns.dialog.form.tagList")}
                        placeholder={i18n.t("campaigns.dialog.form.tagList")}
                        labelId="tagList-selection-label"
                        id="tagListId"
                        name="tagListId"
                        error={touched.tagListId && Boolean(errors.tagListId)}
                        disabled={!campaignEditable}
                      >
                        <MenuItem value="">Nenhuma</MenuItem>
                        {Array.isArray(tagLists) &&
                          tagLists.map((tagList) => (
                            <MenuItem key={tagList.id} value={tagList.id}>
                              {tagList.name}
                            </MenuItem>
                          ))}
                      </Field>
                    </FormControl>
                  </Grid>
                  )}

                  <Grid xs={12} md={4} item>
                    <FormControl
                      variant="outlined"
                      margin="dense"
                      fullWidth
                      className={classes.formControl}
                      // Campanha por SMS não sai por conexão nenhuma: o
                      // provedor é da plataforma. Deixar o campo habilitado
                      // faria o usuário escolher algo que não é usado.
                      disabled={values.channel === "sms"}
                    >
                      <InputLabel id="whatsapp-selection-label">
                        {i18n.t("campaigns.dialog.form.whatsapp")}
                      </InputLabel>
                      <Field
                        as={Select}
                        label={i18n.t("campaigns.dialog.form.whatsapp")}
                        placeholder={i18n.t("campaigns.dialog.form.whatsapp")}
                        labelId="whatsapp-selection-label"
                        id="whatsappId"
                        name="whatsappId"
                        error={touched.whatsappId && Boolean(errors.whatsappId)}
                        disabled={!campaignEditable}
                      >
                        <MenuItem value="">Nenhuma</MenuItem>
                        {whatsapps &&
                          whatsapps.map((whatsapp) => (
                            <MenuItem key={whatsapp.id} value={whatsapp.id}>
                              {whatsapp.name}
                            </MenuItem>
                          ))}
                      </Field>
                    </FormControl>
                  </Grid>
                  <Grid xs={12} item>
                    {/* Canal antes da conexão de propósito: escolher SMS
                        torna a conexão irrelevante, e perguntar primeiro o que
                        depois some é o que confunde. */}
                    {/*
                      CANAIS, no plural.

                      Era um `Select` de um canal so. A campanha passou a ter
                      varios, cada um com o proprio texto e a propria hora —
                      e um texto compartilhado significaria escrever para o
                      pior deles (o SMS, com 160 caracteres) e mandar isso
                      nos outros dois.

                      O canal indisponivel aparece com o MOTIVO, nao apenas
                      cinza: "conecte uma conta" e "provedor de teste" pedem
                      acoes diferentes.
                    */}
                    <div className={classes.blocoDeCanais}>
                      <Typography variant="subtitle2" className={classes.tituloDeCanais}>
                        Canais da campanha
                      </Typography>

                      <FormGroup row>
                        {canaisDisponiveis.map((c) => {
                          const marcado = canais.some((x) => x.channel === c.channel);

                          return (
                            <FormControlLabel
                              key={c.channel}
                              control={
                                <Checkbox
                                  color="primary"
                                  checked={marcado}
                                  disabled={!c.disponivel || !campaignEditable}
                                  onChange={() => alternarCanal(c.channel)}
                                />
                              }
                              /*
                                O motivo vai numa SEGUNDA linha, menor.

                                Na mesma linha do nome ele fazia o rótulo
                                quebrar em quatro e o checkbox flutuar no
                                meio do texto — os três canais viravam um
                                bloco ilegível. O motivo continua à vista:
                                "conecte uma conta" e "provedor de teste"
                                pedem ações diferentes.
                              */
                              label={
                                c.disponivel ? (
                                  NOME_DO_CANAL[c.channel]
                                ) : (
                                  <span>
                                    {NOME_DO_CANAL[c.channel]}
                                    <Typography
                                      variant="caption"
                                      color="textSecondary"
                                      display="block"
                                    >
                                      {c.motivo}
                                    </Typography>
                                  </span>
                                )
                              }
                              className={classes.canalDaLista}
                            />
                          );
                        })}
                      </FormGroup>

                      {canais.length === 0 && (
                        <Typography variant="body2" className={classes.avisoDeCanal}>
                          Escolha ao menos um canal.
                        </Typography>
                      )}

                      {canais.map((c) => (
                        <PainelDoCanal
                          key={c.channel}
                          canal={c}
                          whatsappId={values.whatsappId}
                          editavel={campaignEditable}
                          onChange={mudarCanal}
                          classes={classes}
                          contactListId={values.contactListId}
                          resumoDoPublico={resumoDoPublico}
                          onPendenciaDeMidia={avisarPendenciaDeMidia}
                        />
                      ))}
                    </div>
                  </Grid>
                  <Grid xs={12} md={4} item>
                    <Field
                      as={TextField}
                      label={i18n.t("campaigns.dialog.form.scheduledAt")}
                      name="scheduledAt"
                      error={touched.scheduledAt && Boolean(errors.scheduledAt)}
                      helperText={touched.scheduledAt && errors.scheduledAt}
                      variant="outlined"
                      margin="dense"
                      type="datetime-local"
                      InputLabelProps={{
                        shrink: true,
                      }}
                      fullWidth
                      className={classes.textField}
                      disabled={!campaignEditable}
                    />
                  </Grid>
                  {modeloAntigo && (
                  <>
                  <Grid xs={12} md={4} item>
                  <FormControl
                      variant="outlined"
                      margin="dense"
                      className={classes.FormControl}
                      fullWidth
                    >
                      <InputLabel id="fileListId-selection-label">{i18n.t("campaigns.dialog.form.fileList")}</InputLabel>
                      <Field
                        as={Select}
                        label={i18n.t("campaigns.dialog.form.fileList")}
                        name="fileListId"
                        id="fileListId"
                        placeholder={i18n.t("campaigns.dialog.form.fileList")}
                        labelId="fileListId-selection-label"
                        value={values.fileListId || ""}
                      >
                        <MenuItem value={""} >{"Nenhum"}</MenuItem>
                        {file.map(f => (
                          <MenuItem key={f.id} value={f.id}>
                            {f.name}
                          </MenuItem>
                        ))}
                      </Field>
                    </FormControl>
                  </Grid>
                  <Grid xs={12} item>
                    <Tabs
                      value={messageTab}
                      indicatorColor="primary"
                      textColor="primary"
                      className={classes.tabmsg}
                      onChange={(e, v) => setMessageTab(v)}
                      variant="fullWidth"
                      centered
                      style={{
                        borderRadius: 2,
                      }}
                    >
                      <Tab label="Msg. 1" index={0} />
                      <Tab label="Msg. 2" index={1} />
                      <Tab label="Msg. 3" index={2} />
                      <Tab label="Msg. 4" index={3} />
                      <Tab label="Msg. 5" index={4} />
                    </Tabs>
                    <Box style={{ paddingTop: 20, border: "none" }}>
                      {messageTab === 0 && (
                        <>{renderMessageField("message1", values)}</>
                      )}
                      {messageTab === 1 && (
                        <>{renderMessageField("message2", values)}</>
                      )}
                      {messageTab === 2 && (
                        <>{renderMessageField("message3", values)}</>
                      )}
                      {messageTab === 3 && (
                        <>{renderMessageField("message4", values)}</>
                      )}
                      {messageTab === 4 && (
                        <>{renderMessageField("message5", values)}</>
                      )}
                    </Box>
                  </Grid>
                  {(campaign.mediaPath || attachment) && (
                    <Grid xs={12} item>
                      <Button startIcon={<AttachFileIcon />}>
                        {attachment != null
                          ? attachment.name
                          : campaign.mediaName}
                      </Button>
                      {campaignEditable && (
                        <IconButton aria-label="Excluir"
                          onClick={() => setConfirmationOpen(true)}
                          color="secondary"
                        >
                          <DeleteOutlineIcon />
                        </IconButton>
                      )}
                    </Grid>
                  )}
                  </>
                  )}
                </Grid>
              </DialogContent>
              <DialogActions>
                {campaign.status === "CANCELADA" && (
                  <Button
                    color="primary"
                    onClick={() => restartCampaign()}
                    variant="outlined"
                  >
                    {i18n.t("campaigns.dialog.buttons.restart")}
                  </Button>
                )}
                {campaign.status === "EM_ANDAMENTO" && (
                  <Button
                    color="primary"
                    onClick={() => cancelCampaign()}
                    variant="outlined"
                  >
                    {i18n.t("campaigns.dialog.buttons.cancel")}
                  </Button>
                )}
                {/* SMS não leva anexo. Deixar o botão aqui faria o usuário
                    montar a campanha com imagem e ela sair sem — sem erro
                    nenhum na tela. */}
                {modeloAntigo &&
                  values.channel !== "sms" &&
                  !attachment &&
                  !campaign.mediaPath &&
                  campaignEditable && (
                    <Button
                      color="primary"
                      onClick={() => attachmentFile.current.click()}
                      disabled={isSubmitting}
                      variant="outlined"
                    >
                      {i18n.t("campaigns.dialog.buttons.attach")}
                    </Button>
                  )}
                <Button
                  onClick={handleClose}
                  color="secondary"
                  disabled={isSubmitting}
                  variant="outlined"
                >
                  {i18n.t("campaigns.dialog.buttons.close")}
                </Button>
                {(campaignEditable || campaign.status === "CANCELADA") && (
                  <Button
                    type="submit"
                    color="primary"
                    disabled={isSubmitting}
                    variant="contained"
                    className={classes.btnWrapper}
                  >
                    {campaignId
                      ? `${i18n.t("campaigns.dialog.buttons.edit")}`
                      : `${i18n.t("campaigns.dialog.buttons.add")}`}
                    {isSubmitting && (
                      <CircularProgress
                        size={24}
                        className={classes.buttonProgress}
                      />
                    )}
                  </Button>
                )}
              </DialogActions>
            </Form>
          )}
        </Formik>
      </Dialog>
    </div>
  );
};

export default CampaignModal;
