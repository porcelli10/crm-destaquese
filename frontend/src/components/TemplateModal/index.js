import React, { useState, useEffect, useMemo } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import Paper from "@material-ui/core/Paper";
import Chip from "@material-ui/core/Chip";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import SearchIcon from "@material-ui/icons/Search";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { limparCacheDeTemplates } from "../TemplatePicker";
import TemplateVariables from "../TemplateVariables";
import {
  corpoDoTemplate,
  variaveisDoTemplate,
  variaveisParaEnvio,
  variaveisEmBranco,
} from "../../helpers/variaveisDoTemplate";
import CarrosselDoEnvio from "../CarrosselDoEnvio";
import { casaComBusca } from "../../helpers/buscaNaLista";
import {
  ehCarrossel,
  cardsDoEnvioVazios,
  variaveisDosCardsEmBranco,
  cardsParaEnvio,
} from "../../helpers/carrosselDeTemplate";

const useStyles = makeStyles((theme) => ({
  templateItem: {
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(1),
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  templateHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  templateBody: {
    whiteSpace: "pre-wrap",
    color: theme.palette.text.secondary,
    fontSize: "0.85rem",
  },
  empty: {
    padding: theme.spacing(3),
    textAlign: "center",
    color: theme.palette.text.secondary,
  },
  busca: {
    marginBottom: theme.spacing(1.5),
  },
  loadingBox: {
    display: "flex",
    justifyContent: "center",
    padding: theme.spacing(3),
  },
}));

const getComponentText = (template, type) =>
  template?.components?.find((c) => c.type === type)?.text || "";

const TemplateModal = ({ open, onClose, ticketId }) => {
  const classes = useStyles();
  const [loading, setLoading] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [sendingName, setSendingName] = useState(null);
  const [error, setError] = useState("");
  const [whatsappId, setWhatsappId] = useState(null);
  const [syncing, setSyncing] = useState(false);

  /*
   * Modelo com variável não é enviado do clique na lista: o diálogo troca para
   * o preenchimento daquele modelo, com Voltar e Enviar.
   *
   * A alternativa era abrir os campos dentro de cada linha da lista. São até
   * 47 modelos numa conexão, e 4 campos por linha transformariam a lista numa
   * parede de formulários — sendo que só um vai ser enviado.
   */
  const [preenchendo, setPreenchendo] = useState(null);
  const [variaveis, setVariaveis] = useState({});
  const [cardsDoEnvio, setCardsDoEnvio] = useState([]);
  const [busca, setBusca] = useState("");

  // Uma conexão chega a ter dezenas de modelos: rolar procurando o nome não é
  // usável. Casa por nome, cabeçalho, corpo e categoria, palavra a palavra.
  const visiveis = useMemo(
    () =>
      templates.filter((t) =>
        casaComBusca(busca, [
          t.name,
          t.category,
          getComponentText(t, "HEADER"),
          getComponentText(t, "BODY"),
        ])
      ),
    [templates, busca]
  );

  useEffect(() => {
    if (!open || !ticketId) return;

    const fetchTemplates = async () => {
      setLoading(true);
      setError("");
      setTemplates([]);
      setWhatsappId(null);
      setPreenchendo(null);
      setVariaveis({});
      setBusca("");
      try {
        // descobre a conexão do ticket
        const { data: ticket } = await api.get(`/tickets/${ticketId}`);
        const wId = ticket?.whatsappId;

        const TEMPLATE_CHANNELS = ["official", "iasolution"];
        if (!TEMPLATE_CHANNELS.includes(ticket?.whatsapp?.channel)) {
          setError(
            "Templates estão disponíveis apenas para conexões WhatsApp API Oficial ou iaSolution."
          );
          return;
        }

        setWhatsappId(wId);
        const { data } = await api.get(`/official-templates/${wId}`);
        setTemplates(data || []);
      } catch (err) {
        toastError(err);
        setError("Não foi possível carregar os templates.");
      } finally {
        setLoading(false);
      }
    };

    fetchTemplates();
  }, [open, ticketId]);

  const handleSync = async () => {
    if (!whatsappId) return;
    setSyncing(true);
    setPreenchendo(null);
    setVariaveis({});
    try {
      const { data } = await api.post(`/official-templates/${whatsappId}/sync`);
      setTemplates(data || []);
      toast.success("Templates sincronizados!");
      limparCacheDeTemplates();
    } catch (err) {
      toastError(err);
    } finally {
      setSyncing(false);
    }
  };

  /*
   * Um clique em "Enviar" na lista: se o modelo tem variável, abre o
   * preenchimento em vez de disparar. Mandar sem parâmetro é o que a Meta
   * recusa com 132000 — era o que acontecia com 15 dos 47 modelos aprovados
   * até 2026-08-19.
   */
  const handleEscolher = (template) => {
    // Carrossel sempre abre o preenchimento: é ali que se vê os cards e se
    // troca a mídia de cada um, mesmo sem variável nenhuma.
    if (variaveisDoTemplate(template).length || ehCarrossel(template)) {
      setPreenchendo(template);
      setVariaveis({});
      setCardsDoEnvio(cardsDoEnvioVazios(template));
      return;
    }
    handleSend(template);
  };

  const handleSend = async (template, valores) => {
    setSendingName(template.name);
    try {
      await api.post(`/official-templates/${ticketId}/send`, {
        templateName: template.name,
        languageCode: template.language,
        // `processedText` + `manualVariables` no lugar do `previewBody`
        // pronto: quem troca os {{n}} e monta os parâmetros da Meta é o
        // backend, num lugar só. Modelo sem variável passa igual.
        processedText: corpoDoTemplate(template),
        manualVariables: variaveisParaEnvio(template, valores || {}),
        ...(ehCarrossel(template)
          ? { carrossel: { cards: cardsParaEnvio(template, cardsDoEnvio) } }
          : {}),
      });
      toast.success("Template enviado!");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSendingName(null);
    }
  };

  const emBranco = preenchendo
    ? [
        ...variaveisEmBranco(preenchendo, variaveis),
        ...(ehCarrossel(preenchendo)
          ? variaveisDosCardsEmBranco(preenchendo, cardsDoEnvio)
          : []),
      ]
    : [];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Enviar template</DialogTitle>
      <DialogContent dividers>
        {preenchendo ? (
          <>
            <Typography variant="subtitle2">{preenchendo.name}</Typography>
            <TemplateVariables
              template={preenchendo}
              valores={variaveis}
              onChange={setVariaveis}
            />
            {ehCarrossel(preenchendo) && (
              <CarrosselDoEnvio
                template={preenchendo}
                valores={cardsDoEnvio}
                onChange={setCardsDoEnvio}
              />
            )}
          </>
        ) : loading ? (
          <div className={classes.loadingBox}>
            <CircularProgress />
          </div>
        ) : error ? (
          <Typography className={classes.empty}>{error}</Typography>
        ) : templates.length === 0 ? (
          <Typography className={classes.empty}>
            Nenhum template aprovado encontrado para esta conexão.
          </Typography>
        ) : (
          <>
          <TextField
            className={classes.busca}
            variant="outlined"
            size="small"
            fullWidth
            autoFocus
            placeholder="Buscar por nome ou texto"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="disabled" />
                </InputAdornment>
              ),
            }}
          />
          {visiveis.length === 0 && (
            <Typography className={classes.empty}>
              Nenhum template com "{busca.trim()}".
            </Typography>
          )}
          {visiveis.map((template) => (
            <Paper
              key={`${template.name}_${template.language}`}
              variant="outlined"
              className={classes.templateItem}
            >
              <div className={classes.templateHeader}>
                <div>
                  <Typography variant="subtitle2">{template.name}</Typography>
                  <Chip
                    size="small"
                    label={template.language}
                    style={{ marginRight: 4 }}
                  />
                  <Chip size="small" label={template.category} />
                  {ehCarrossel(template) && (
                    <Chip size="small" label="carrossel" style={{ marginLeft: 4 }} />
                  )}
                </div>
                <Button
                  variant="contained"
                  color="primary"
                  size="small"
                  disabled={sendingName !== null}
                  onClick={() => handleEscolher(template)}
                >
                  {sendingName === template.name ? (
                    <CircularProgress size={18} color="inherit" />
                  ) : (
                    "Enviar"
                  )}
                </Button>
              </div>
              {getComponentText(template, "HEADER") && (
                <Typography variant="caption">
                  <b>{getComponentText(template, "HEADER")}</b>
                </Typography>
              )}
              <Typography className={classes.templateBody}>
                {getComponentText(template, "BODY")}
              </Typography>
            </Paper>
          ))}
          </>
        )}
      </DialogContent>
      <DialogActions>
        {preenchendo ? (
          <>
            <Button
              onClick={() => setPreenchendo(null)}
              color="primary"
              style={{ marginRight: "auto" }}
              disabled={sendingName !== null}
            >
              Voltar
            </Button>
            <Button onClick={onClose} color="secondary" disabled={sendingName !== null}>
              Fechar
            </Button>
            <Button
              onClick={() => handleSend(preenchendo, variaveis)}
              color="primary"
              variant="contained"
              disabled={sendingName !== null || !!emBranco.length}
            >
              {sendingName ? (
                <CircularProgress size={20} color="inherit" />
              ) : (
                "Enviar"
              )}
            </Button>
          </>
        ) : (
          <>
            <Button
              onClick={handleSync}
              color="primary"
              disabled={!whatsappId || loading || syncing}
              style={{ marginRight: "auto" }}
            >
              {syncing ? (
                <CircularProgress size={18} color="inherit" />
              ) : (
                "Sincronizar"
              )}
            </Button>
            <Button onClick={onClose} color="secondary">
              Fechar
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default TemplateModal;
