import React, { useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Checkbox from "@material-ui/core/Checkbox";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  ajuda: {
    fontSize: "0.75rem",
    lineHeight: 1.55,
    color: theme.palette.type === "light" ? "#6B6B6B" : "#A5A5A5",
    marginTop: theme.spacing(1),
  },
  lista: {
    marginTop: theme.spacing(2),
    maxHeight: 260,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  linha: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(0.5, 0),
    borderBottom:
      theme.palette.type === "light" ? "1px solid #EDEAE3" : "1px solid #333",
  },
  conta: {
    fontFamily: "monospace",
    fontSize: "0.7rem",
    color: theme.palette.type === "light" ? "#8A8A8A" : "#7A7A85",
  },
}));

const MetaAdsConnectModal = ({ open, onClose, onSaved }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [token, setToken] = useState("");
  const [label, setLabel] = useState("");
  const [credentialId, setCredentialId] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [selecionadas, setSelecionadas] = useState({});
  const [empresas, setEmpresas] = useState([]);
  const [empresaAlvo, setEmpresaAlvo] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const limpar = () => {
    setToken("");
    setLabel("");
    setCredentialId(null);
    setAccounts([]);
    setSelecionadas({});
    setEmpresaAlvo("");
  };

  useEffect(() => {
    if (!open) return;
    limpar();

    // Só o super-admin escolhe a empresa de destino — é ele quem gerencia
    // anúncios de terceiros. Para os demais o destino é a própria empresa.
    if (!user?.super) return;
    (async () => {
      try {
        const { data } = await api.get("/companies/list");
        setEmpresas(Array.isArray(data) ? data : data?.companies || []);
      } catch (err) {
        // Sem a lista, o modal ainda funciona vinculando à própria empresa.
        setEmpresas([]);
      }
    })();
  }, [open, user]);

  const handleValidar = async () => {
    setOcupado(true);
    try {
      const { data } = await api.post("/meta-ads/connect", {
        accessToken: token,
        label,
      });
      setCredentialId(data.credentialId);
      setAccounts(data.accounts || []);
      if (!data.accounts?.length) {
        toast.info("O token é válido mas não enxerga nenhuma conta.");
      }
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const handleVincular = async () => {
    const escolhidas = accounts.filter((a) => selecionadas[a.adAccountId]);
    if (!escolhidas.length) {
      toast.error("Escolha ao menos uma conta de anúncios.");
      return;
    }

    setOcupado(true);
    try {
      // Uma chamada por conta: o backend valida o destino em cada uma, e um
      // erro numa não invalida as demais.
      for (const conta of escolhidas) {
        await api.post("/meta-ads/accounts", {
          credentialId,
          targetCompanyId: empresaAlvo || undefined,
          adAccountId: conta.adAccountId,
          name: conta.name,
          currency: conta.currency,
        });
      }
      toast.success(
        `${escolhidas.length} conta${
          escolhidas.length === 1 ? "" : "s"
        } vinculada${escolhidas.length === 1 ? "" : "s"}.`
      );
      if (typeof onSaved === "function") onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const etapaToken = !credentialId;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {etapaToken ? "Conectar Meta" : "Escolher contas de anúncios"}
      </DialogTitle>
      <DialogContent>
        {etapaToken ? (
          <>
            <TextField
              label="Token de acesso da Meta"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              rows={3}
              autoFocus
            />
            <TextField
              label="Identificação (opcional)"
              placeholder="Ex.: Business Manager da Ótica Ipês"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
            />
            <Typography className={classes.ajuda}>
              Gere um token com a permissão <strong>ads_read</strong> no
              Business Manager da Meta. Ele é validado aqui antes de ser
              guardado — se não servir, você descobre agora e não semanas
              depois, quando o relatório aparecer vazio.
              <br />
              <br />
              O botão de autorizar pelo Facebook, sem token, entra quando a
              revisão do app na Meta liberar o acesso avançado a{" "}
              <strong>ads_read</strong>. O que você conectar agora continua
              valendo.
            </Typography>
          </>
        ) : (
          <>
            {user?.super && (
              <TextField
                select
                label="Vincular à empresa"
                value={empresaAlvo}
                onChange={(e) => setEmpresaAlvo(e.target.value)}
                variant="outlined"
                margin="dense"
                fullWidth
                helperText="Deixe em branco para vincular à sua própria empresa."
              >
                <MenuItem value="">Minha empresa</MenuItem>
                {empresas.map((empresa) => (
                  <MenuItem key={empresa.id} value={empresa.id}>
                    {empresa.name}
                  </MenuItem>
                ))}
              </TextField>
            )}

            <div className={classes.lista}>
              {accounts.map((conta) => (
                <div key={conta.adAccountId} className={classes.linha}>
                  <Checkbox
                    color="primary"
                    checked={Boolean(selecionadas[conta.adAccountId])}
                    onChange={(e) =>
                      setSelecionadas((prev) => ({
                        ...prev,
                        [conta.adAccountId]: e.target.checked,
                      }))
                    }
                  />
                  <div>
                    <div>{conta.name || "(sem nome)"}</div>
                    <div className={classes.conta}>
                      {conta.adAccountId}
                      {conta.currency ? ` · ${conta.currency}` : ""}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={ocupado}>
          Cancelar
        </Button>
        {ocupado && <CircularProgress size={22} />}
        {etapaToken ? (
          <Button
            onClick={handleValidar}
            color="primary"
            variant="contained"
            disabled={ocupado || token.trim().length < 20}
          >
            Validar token
          </Button>
        ) : (
          <Button
            onClick={handleVincular}
            color="primary"
            variant="contained"
            disabled={ocupado}
          >
            Vincular
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default MetaAdsConnectModal;
