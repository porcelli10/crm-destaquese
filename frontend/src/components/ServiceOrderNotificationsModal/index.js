import React, { useState, useEffect, useCallback } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContentText from "@material-ui/core/DialogContentText";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Chip from "@material-ui/core/Chip";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import ServiceOrderTemplateSection from "../ServiceOrderTemplateSection";
import FollowupPosVendaSection from "../FollowupPosVendaSection";
import LembretesDaOsSection from "../LembretesDaOsSection";
import TemplatePicker from "../TemplatePicker";
import MenuItem from "@material-ui/core/MenuItem";
import {
  SERVICE_ORDER_STATUSES,
  statusLabel,
  statusColor,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  variables: {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  row: {
    borderLeft: "3px solid",
    paddingLeft: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  secao: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
}));

/** Quantas posições {{n}} o corpo do template aprovado tem. */
const posicoesDoModelo = (modelo) => {
  const corpo = (modelo?.components || []).find(
    (c) => String(c?.type || "").toUpperCase() === "BODY"
  );
  const numeros = String(corpo?.text || "").match(/\{\{\s*(\d+)\s*\}\}/g) || [];
  return numeros.reduce(
    (max, m) => Math.max(max, Number(m.replace(/\D/g, "")) || 0),
    0
  );
};

const ServiceOrderNotificationsModal = ({ open, onClose }) => {
  const classes = useStyles();

  const [notifications, setNotifications] = useState({});
  const [variables, setVariables] = useState([]);
  const [template, setTemplate] = useState(null);
  const [variaveisDoTemplate, setVariaveisDoTemplate] = useState([]);
  const [statusNaMeta, setStatusNaMeta] = useState(null);
  const [followup, setFollowup] = useState(null);
  const [followupVars, setFollowupVars] = useState([]);
  const [followupStatus, setFollowupStatus] = useState(null);
  const [followupPadroes, setFollowupPadroes] = useState(null);
  // Régua de lembretes (orçamento sem resposta, pronto sem retirada, abandono).
  const [lembretes, setLembretes] = useState(null);
  const [lembretesStatus, setLembretesStatus] = useState(null);
  const [lembretesSugestoes, setLembretesSugestoes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const [avisos, tpl, fup, lem] = await Promise.all([
        api.get("/service-orders/notifications"),
        api.get("/service-orders/template"),
        api.get("/service-orders/followup-template"),
        // Servidor sem a rota (deploy antigo) não derruba a tela.
        api.get("/service-orders/lembretes").catch(() => ({ data: {} })),
      ]);
      setLembretes(lem.data.config || null);
      setLembretesStatus(lem.data.statusNaMeta || null);
      setLembretesSugestoes(lem.data.sugestoes || null);
      setNotifications(avisos.data.notifications || {});
      setVariables(avisos.data.variables || []);
      setTemplate(tpl.data.template || null);
      setVariaveisDoTemplate(tpl.data.variables || []);
      setStatusNaMeta(tpl.data.statusNaMeta || null);
      setFollowup(fup.data.config || null);
      setFollowupVars(fup.data.variables || []);
      setFollowupStatus(fup.data.statusNaMeta || null);
      setFollowupPadroes(fup.data.padroes || null);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) fetchConfig();
  }, [open, fetchConfig]);

  const handleToggle = (status) => (event) => {
    const { checked } = event.target;
    setNotifications((prev) => ({
      ...prev,
      [status]: { ...prev[status], enabled: checked },
    }));
  };

  const handleMessage = (status) => (event) => {
    const { value } = event.target;
    setNotifications((prev) => ({
      ...prev,
      [status]: { ...prev[status], message: value },
    }));
  };

  /*
   * O template do aviso, por status. Escolher um modelo ajusta o número de
   * variáveis ao que ele tem; limpar o nome tira o template (o servidor grava
   * `null`).
   */
  const handleTemplate = (status) => ({ name, language, template: modelo }) => {
    setNotifications((prev) => {
      const atual = prev[status]?.template || {};
      if (!name) return { ...prev, [status]: { ...prev[status], template: null } };
      const posicoes = modelo ? posicoesDoModelo(modelo) : (atual.variables || []).length;
      const variables = Array.from(
        { length: posicoes },
        (_, i) => (atual.variables || [])[i] || ""
      );
      return {
        ...prev,
        [status]: {
          ...prev[status],
          template: {
            name,
            languageCode: language || atual.languageCode || "pt_BR",
            variables,
          },
        },
      };
    });
  };

  const handleVariavel = (status, indice) => (event) => {
    const { value } = event.target;
    setNotifications((prev) => {
      const tpl = prev[status]?.template;
      if (!tpl) return prev;
      const variables = [...(tpl.variables || [])];
      variables[indice] = value;
      return { ...prev, [status]: { ...prev[status], template: { ...tpl, variables } } };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      /*
       * Duas chaves de Settings, duas rotas — e em SÉRIE, não em paralelo: a do
       * template é de admin e pode dar 403, e nesse caso é melhor os avisos já
       * estarem gravados do que perder as duas coisas.
       */
      const { data } = await api.put("/service-orders/notifications", {
        notifications,
      });
      // O backend devolve a config já normalizada (texto em branco volta ao
      // padrão), então recarregamos o estado com o que ficou gravado.
      setNotifications(data.notifications || {});

      if (template) {
        const { data: tpl } = await api.put("/service-orders/template", {
          template,
        });
        // Idem: variável desconhecida é descartada e "ligado sem nome" volta a
        // desligado. Reler evita a tela afirmar uma configuração que não ficou.
        setTemplate(tpl.template || null);
      }

      if (followup) {
        const { data: fup } = await api.put("/service-orders/followup-template", {
          config: followup,
        });
        setFollowup(fup.config || null);
      }

      if (lembretes) {
        const { data: lem } = await api.put("/service-orders/lembretes", {
          config: lembretes,
        });
        setLembretes(lem.config || null);
      }

      toast.success("Configuração salva.");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Avisos e envio ao cliente</DialogTitle>

      <DialogContent dividers>
        {loading ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <CircularProgress />
          </div>
        ) : (
          <>
            <Typography className={classes.secao}>
              Envio da O.S. fora da janela de 24h
            </Typography>

            {template && (
              <ServiceOrderTemplateSection
                template={template}
                variables={variaveisDoTemplate}
                statusNaMeta={statusNaMeta}
                onChange={setTemplate}
              />
            )}

            <Typography className={classes.secao}>
              Pós-venda (mensagem dias após finalizar)
            </Typography>

            {followup && (
              <FollowupPosVendaSection
                config={followup}
                variables={followupVars}
                statusNaMeta={followupStatus}
                padroes={followupPadroes}
                onChange={setFollowup}
              />
            )}

            <Typography className={classes.secao}>
              Lembretes: orçamento sem resposta e aparelho não retirado
            </Typography>

            {lembretes && (
              <LembretesDaOsSection
                config={lembretes}
                statusNaMeta={lembretesStatus}
                sugestoes={lembretesSugestoes}
                onChange={setLembretes}
              />
            )}

            <Typography className={classes.secao}>
              Avisos automáticos por situação
            </Typography>

            <DialogContentText variant="body2">
              Quando a O.S. muda para um status ligado abaixo, o cliente recebe
              a mensagem no WhatsApp pelo mesmo atendimento que originou a
              ordem. Fora da janela de 24h a Meta só entrega template: escolha
              um em cada status para alcançar o cliente de balcão. Use as
              variáveis:
            </DialogContentText>

            <div className={classes.variables}>
              {variables.map((variable) => (
                <Chip
                  key={variable.key}
                  size="small"
                  label={variable.key}
                  title={variable.label}
                />
              ))}
            </div>

            {SERVICE_ORDER_STATUSES.map((status) => {
              const entry = notifications[status] || {};
              return (
                <div
                  key={status}
                  className={classes.row}
                  style={{ borderLeftColor: statusColor(status) }}
                >
                  <FormControlLabel
                    control={
                      <Switch
                        color="primary"
                        checked={!!entry.enabled}
                        onChange={handleToggle(status)}
                      />
                    }
                    label={statusLabel(status)}
                  />
                  <TextField
                    value={entry.message || ""}
                    onChange={handleMessage(status)}
                    multiline
                    minRows={2}
                    variant="outlined"
                    margin="dense"
                    fullWidth
                    helperText={
                      !String(entry.message || "").trim()
                        ? "Em branco, volta ao texto padrão."
                        : undefined
                    }
                  />
                  <TemplatePicker
                    value={entry.template?.name || ""}
                    language={entry.template?.languageCode}
                    onChange={handleTemplate(status)}
                    label="Template fora da janela de 24h (opcional)"
                    helperText={
                      entry.template?.name
                        ? "Se o cliente não escreveu nas últimas 24h, o aviso sai por este template."
                        : "Sem template, o aviso só chega a quem escreveu nas últimas 24h."
                    }
                  />
                  {(entry.template?.variables || []).map((valor, indice) => (
                    <TextField
                      key={indice}
                      select
                      label={`{{${indice + 1}}}`}
                      value={valor || ""}
                      onChange={handleVariavel(status, indice)}
                      variant="outlined"
                      margin="dense"
                      size="small"
                      fullWidth
                      error={!valor}
                      helperText={!valor ? "Escolha o dado da O.S. para esta posição." : undefined}
                    >
                      {variables.map((v) => (
                        <MenuItem key={v.key} value={String(v.key).replace(/[{}]/g, "")}>
                          {v.label || v.key}
                        </MenuItem>
                      ))}
                    </TextField>
                  ))}
                </div>
              );
            })}
          </>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button
          onClick={handleSave}
          color="primary"
          variant="contained"
          disabled={loading || saving}
        >
          {saving ? "Salvando..." : "Salvar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderNotificationsModal;
