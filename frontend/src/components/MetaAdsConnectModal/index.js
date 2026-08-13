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

const FB_GRAPH_VERSION =
  process.env.REACT_APP_FACEBOOK_GRAPH_VERSION || "v21.0";

// Carrega o SDK sob demanda e inicializa uma vez só — mesma rotina do
// WhatsAppModal. Se o SDK já estiver na página (o usuário passou pela tela de
// Conexões antes), reaproveita.
const carregarSdk = () =>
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
    if (document.getElementById(scriptId)) return;
    const js = document.createElement("script");
    js.id = scriptId;
    js.src = "https://connect.facebook.net/en_US/sdk.js";
    js.async = true;
    js.defer = true;
    js.crossOrigin = "anonymous";
    js.onerror = () => reject(new Error("Falha ao carregar o SDK do Facebook."));
    document.body.appendChild(js);
  });

const useStyles = makeStyles((theme) => ({
  ajuda: {
    fontSize: "0.75rem",
    lineHeight: 1.55,
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
    marginTop: theme.spacing(1),
  },
  lista: {
    marginTop: theme.spacing(2),
    maxHeight: 260,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  // Avisa sem barrar: a conexão serve para relatório mesmo sem a permissão de
  // eventos, então o tom é de alerta, não de erro.
  aviso: {
    fontSize: "0.8rem",
    lineHeight: 1.5,
    padding: theme.spacing(1.25, 1.5),
    borderRadius: 6,
    borderLeft: "3px solid #E0A800",
    backgroundColor:
      theme.palette.type === "light" ? "#FDF6E3" : "rgba(224,168,0,0.12)",
    marginBottom: theme.spacing(1.5),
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
    color: theme.palette.type === "light" ? "#8A8A8A" : theme.palette.tintaFraca,
  },
  separador: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    margin: theme.spacing(2, 0, 1),
    fontSize: "0.6875rem",
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: theme.palette.type === "light" ? "#9A9A9A" : theme.palette.tintaFraca,
    "&::before, &::after": {
      content: '""',
      flex: 1,
      height: 1,
      backgroundColor:
        theme.palette.type === "light" ? "#EDEAE3" : "#3A3A48",
    },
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
  const [conversions, setConversions] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const limpar = () => {
    setToken("");
    setLabel("");
    setCredentialId(null);
    setAccounts([]);
    setSelecionadas({});
    setEmpresaAlvo("");
    setConversions(null);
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

  /**
   * Autoriza pelo popup do Facebook. O cliente não vê token nenhum.
   *
   * EXIGE uma configuração de login (`config_id`). Este app é do tipo
   * "Business", e nele o Facebook recusa `scope` solto com "Invalid Scopes:
   * ads_read" — as permissões têm que vir da configuração. Tentar assim
   * mostrava ao usuário um erro do Facebook que não dizia o que fazer, então
   * preferimos barrar antes, com a instrução.
   */
  const handleFacebook = async () => {
    const configId = process.env.REACT_APP_FACEBOOK_ADS_CONFIG_ID;

    if (!configId) {
      toast.error(
        "Falta criar a configuração de login de anúncios na Meta (com ads_read e business_management) e informar o id dela no build. Use o token manual enquanto isso."
      );
      return;
    }

    setOcupado(true);
    try {
      const FB = await carregarSdk();

      const resposta = await new Promise((resolve) =>
        FB.login(resolve, {
          config_id: configId,
          response_type: "code",
          override_default_response_type: true,
        })
      );
      const code = resposta?.authResponse?.code;

      if (!code) {
        // Fechar o popup no meio cai aqui. Não é erro do sistema.
        toast.info("Autorização cancelada.");
        return;
      }

      const { data } = await api.post("/meta-ads/oauth", { code, label });
      setCredentialId(data.credentialId);
      setAccounts(data.accounts || []);
      setConversions(data.conversions || null);
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const handleValidar = async () => {
    setOcupado(true);
    try {
      const { data } = await api.post("/meta-ads/connect", {
        accessToken: token,
        label,
      });
      setCredentialId(data.credentialId);
      setAccounts(data.accounts || []);
      setConversions(data.conversions || null);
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
            <Button
              variant="contained"
              color="primary"
              fullWidth
              disabled={ocupado}
              onClick={handleFacebook}
              style={{ marginBottom: 12 }}
            >
              Autorizar com o Facebook
            </Button>

            <Typography className={classes.ajuda} style={{ marginTop: 0 }}>
              O cliente entra com a conta dele e escolhe quais portfólios e
              contas de anúncios liberar. Nenhum token passa pelas suas mãos.
              {!process.env.REACT_APP_FACEBOOK_ADS_CONFIG_ID && (
                <>
                  <br />
                  <br />
                  <strong>Ainda não configurado:</strong> falta criar a
                  configuração de login de anúncios na Meta (Login para Empresas
                  → Configurações), com <strong>ads_read</strong> e{" "}
                  <strong>business_management</strong>, e informar o id dela no
                  build. Até lá, use o token manual abaixo.
                </>
              )}
            </Typography>

            <div className={classes.separador}>
              ou informe um token manualmente
            </div>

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
              O caminho manual serve para quando a autorização pelo Facebook não
              é possível — conta de sistema, ou acesso concedido por terceiro.
              Gere o token com a permissão <strong>ads_read</strong> no Business
              Manager.
              <br />
              <br />
              De um jeito ou de outro, o acesso é validado antes de ser
              guardado: se não servir, você descobre agora e não semanas depois,
              quando o relatório aparecer vazio.
            </Typography>
          </>
        ) : (
          <>
            {/* Conectou, mas consegue devolver as vendas? Sem este aviso, a
                resposta só apareceria no primeiro fechamento — semanas depois,
                e longe de quem autorizou. */}
            {conversions && !conversions.ready && (
              <Typography variant="body2" className={classes.aviso}>
                <strong>Conversões não vão sair por esta conexão.</strong>{" "}
                {conversions.known
                  ? `Falta autorizar ${conversions.missing.join(" e ")}.`
                  : "Não deu para conferir as permissões deste token."}{" "}
                O restante (gasto e desempenho das campanhas) funciona
                normalmente — dá para vincular agora e resolver a permissão
                depois.
              </Typography>
            )}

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
