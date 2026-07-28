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
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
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
}));

const ServiceOrderNotificationsModal = ({ open, onClose }) => {
  const classes = useStyles();

  const [notifications, setNotifications] = useState({});
  const [variables, setVariables] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/service-orders/notifications");
      setNotifications(data.notifications || {});
      setVariables(data.variables || []);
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

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data } = await api.put("/service-orders/notifications", {
        notifications,
      });
      // O backend devolve a config já normalizada (texto em branco volta ao
      // padrão), então recarregamos o estado com o que ficou gravado.
      setNotifications(data.notifications || {});
      toast.success("Avisos automáticos salvos.");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Avisos automáticos ao cliente</DialogTitle>

      <DialogContent dividers>
        {loading ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <CircularProgress />
          </div>
        ) : (
          <>
            <DialogContentText variant="body2">
              Quando a O.S. muda para um status ligado abaixo, o cliente recebe
              a mensagem no WhatsApp pelo mesmo atendimento que originou a
              ordem. Use as variáveis:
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
