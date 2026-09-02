import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Link from "@material-ui/core/Link";
import Paper from "@material-ui/core/Paper";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";

import ConfirmationModal from "../ConfirmationModal";
import { Can, check } from "../Can";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import copiarTexto from "../../helpers/copiarTexto";
import api from "../../services/api";

/**
 * O aviso de ligação: manda o número do lead para o celular, pelo ntfy.
 *
 * **Um tópico por empresa, e a empresa inteira recebe** — decisão do Fabio em
 * 2026-09-02. Quem clica no botão do Kanban ou no menu do atendimento faz o
 * número cair no celular de todos os inscritos.
 *
 * O token nunca volta do servidor (a tela recebe só `hasToken`), e a
 * configuração inteira é de admin: no ntfy.sh público o nome do tópico é a
 * senha, e quem o tem lê todo número que a loja despachar.
 */

const useStyles = makeStyles((theme) => ({
  cartao: {
    padding: theme.spacing(2),
    marginTop: theme.spacing(1),
    background: theme.palette.superficie,
  },
  titulo: {
    fontWeight: 700,
    color: theme.palette.tinta,
    marginBottom: theme.spacing(0.5),
  },
  ajuda: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
  },
  erro: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.error.main,
  },
  /* Laranja, não vermelho: não é falha, é um risco a considerar. */
  atencao: {
    marginTop: theme.spacing(1),
    padding: theme.spacing(1),
    borderRadius: 4,
    border: `1px solid ${theme.palette.warning.main}`,
    fontSize: "0.8125rem",
    color: theme.palette.tinta,
  },
  campos: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    gap: theme.spacing(2),
    alignItems: "start",
    marginTop: theme.spacing(2),
  },
  acoes: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
  },
  /* O endereço de inscrição é longo e vai ser digitado no celular. */
  endereco: {
    marginTop: theme.spacing(0.5),
    padding: theme.spacing(1),
    borderRadius: 4,
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    fontFamily: "monospace",
    fontSize: "0.8125rem",
    color: theme.palette.tinta,
    wordBreak: "break-all",
  },
  rotulo: {
    fontSize: "0.75rem",
    textTransform: "uppercase",
    letterSpacing: "1.2px",
    color: theme.palette.tintaFraca,
  },
}));

const NtfyIntegrationCard = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [integracao, setIntegracao] = useState(null);
  const [servidorPadrao, setServidorPadrao] = useState("https://ntfy.sh");
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);

  const [serverUrl, setServerUrl] = useState("");
  const [topic, setTopic] = useState("");
  const [token, setToken] = useState("");
  const [active, setActive] = useState(true);

  /*
   * A permissão decide o FETCH, não só o que se desenha.
   *
   * O `Can` gateia a renderização, mas os hooks rodam de qualquer jeito — e
   * a rota é de admin. Sem isto, todo atendente que abrisse Configurações ›
   * Opções levaria um toast de 403 vindo de um cartão que ele nem vê.
   *
   * A régua sai do `check` do próprio `Can`, e não de um
   * `profile === "admin"` escrito aqui: seria uma segunda implementação da
   * permissão, e as duas divergiriam no dia em que a primeira mudasse.
   */
  const podeConfigurar = check(user.profile, "dashboard:view");

  const carregar = useCallback(async () => {
    if (!podeConfigurar) {
      setCarregando(false);
      return;
    }

    try {
      const { data } = await api.get("/ntfy/integration");
      setServidorPadrao(data.servidorPadrao);
      setIntegracao(data.integracao);
      if (data.integracao) {
        setServerUrl(data.integracao.serverUrl);
        setTopic(data.integracao.topic || "");
        setActive(data.integracao.active);
      } else {
        setServerUrl(data.servidorPadrao);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [podeConfigurar]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const gerar = async () => {
    try {
      const { data } = await api.post("/ntfy/integration/topic");
      setTopic(data.topic);
      toast.info("Tópico gerado. Salve e assine este tópico no app.");
    } catch (err) {
      toastError(err);
    }
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/ntfy/integration", {
        serverUrl,
        topic,
        // Vazio significa "mantenha o guardado" — o servidor trata.
        token: token || undefined,
        active,
      });
      setIntegracao(data);
      setTopic(data.topic || "");
      setToken("");
      toast.success("Configuração salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  /*
   * "Testar" manda uma notificação DE VERDADE, e é o certo: o que a pessoa
   * precisa saber não é se a credencial vale, é se o celular dela apita.
   */
  const testar = async () => {
    setTestando(true);
    try {
      const { data } = await api.post("/ntfy/integration/test");
      if (data.ok) {
        toast.success("Enviado. Confira a notificação no celular.");
      } else {
        toast.error(data.erro || "O servidor recusou.");
      }
      carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setTestando(false);
    }
  };

  const remover = async () => {
    try {
      await api.delete("/ntfy/integration");
      setIntegracao(null);
      setToken("");
      setTopic("");
      setServerUrl(servidorPadrao);
      toast.success("Configuração removida.");
    } catch (err) {
      toastError(err);
    }
  };

  const enderecoDeInscricao =
    serverUrl && topic ? `${serverUrl.replace(/\/+$/, "")}/${topic}` : "";

  const copiar = async () => {
    if (await copiarTexto(enderecoDeInscricao)) {
      toast.success("Endereço copiado.");
    } else {
      toast.error("Não consegui copiar — selecione e copie à mão.");
    }
  };

  if (carregando) return null;

  return (
    <Can
      role={user.profile}
      perform="dashboard:view"
      yes={() => (
        <>
          <ConfirmationModal
            title="Remover a configuração do ntfy?"
            open={confirmarRemocao}
            onClose={() => setConfirmarRemocao(false)}
            onConfirm={remover}
          >
            O botão "Ligar" do Kanban e o item do menu do atendimento deixam de
            funcionar até você configurar de novo.
          </ConfirmationModal>

          <Paper className={classes.cartao} variant="outlined">
            <Typography className={classes.titulo}>
              Aviso de ligação (ntfy)
            </Typography>

            <Typography className={classes.ajuda}>
              O botão <strong>Ligar</strong> no card do Kanban e no menu do
              atendimento manda o número do lead para o celular. Instale o app{" "}
              <Link
                href="https://ntfy.sh/"
                target="_blank"
                rel="noopener noreferrer"
              >
                ntfy
              </Link>{" "}
              e assine o tópico abaixo — quem estiver inscrito recebe, e toca na
              notificação para discar.
            </Typography>

            {integracao?.servidorPublico && (
              <div className={classes.atencao}>
                Você está no <strong>ntfy.sh público</strong>, onde o nome do
                tópico é a senha: quem souber o tópico lê todo número que sair
                daqui. Por isso o tópico é gerado aleatório — não o troque por
                algo fácil de adivinhar, e não o divulgue fora da equipe.
              </div>
            )}

            <div className={classes.campos}>
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label="Servidor"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                helperText="Deixe o padrão, ou aponte para um ntfy próprio"
              />

              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label="Tópico"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                helperText="Letras, números, hífen e sublinhado"
              />

              <TextField
                fullWidth
                size="small"
                variant="outlined"
                type="password"
                label="Token (opcional)"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={integracao?.hasToken ? "•••••• (já salvo)" : ""}
                helperText={
                  integracao?.hasToken
                    ? "Deixe em branco para manter o atual"
                    : "Só num servidor com autenticação"
                }
              />
            </div>

            {enderecoDeInscricao && (
              <>
                <div className={classes.rotulo} style={{ marginTop: 16 }}>
                  Endereço para assinar no app
                </div>
                <div className={classes.endereco}>{enderecoDeInscricao}</div>
              </>
            )}

            <FormControlLabel
              style={{ marginTop: 8 }}
              control={
                <Switch
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  color="primary"
                />
              }
              label="Ativo"
            />

            {integracao?.lastError && (
              <div className={classes.erro}>
                Última falha: {integracao.lastError}
              </div>
            )}

            <div className={classes.acoes}>
              <Button
                variant="contained"
                color="primary"
                onClick={salvar}
                disabled={salvando || !topic}
              >
                Salvar
              </Button>

              <Button variant="outlined" color="primary" onClick={gerar}>
                Gerar tópico
              </Button>

              {integracao && (
                <Button
                  variant="outlined"
                  onClick={testar}
                  disabled={testando}
                >
                  Testar
                </Button>
              )}

              {enderecoDeInscricao && (
                <Button
                  variant="outlined"
                  startIcon={<FileCopyOutlinedIcon />}
                  onClick={copiar}
                >
                  Copiar endereço
                </Button>
              )}

              {(salvando || testando) && <CircularProgress size={22} />}

              {integracao && (
                <Button
                  color="secondary"
                  onClick={() => setConfirmarRemocao(true)}
                >
                  Remover
                </Button>
              )}
            </div>
          </Paper>
        </>
      )}
    />
  );
};

export default NtfyIntegrationCard;
