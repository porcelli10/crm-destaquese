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

import ConfirmationModal from "../ConfirmationModal";
import { Can, check } from "../Can";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import { esquecerSituacaoDaTelefonia } from "../../hooks/useTelefonia";
import api from "../../services/api";

/**
 * Ligar de dentro do CRM, pela conta Directcall DA LOJA (2026-09-29).
 *
 * A loja contrata a Directcall e paga a ela direto; aqui entram só o
 * client_id e o client_secret da API. O secret nunca volta do servidor (a tela
 * recebe `hasSecret`), e salvar com o campo em branco mantém o guardado.
 *
 * Salvar já testa a credencial e cadastra na Directcall o endereço que recebe
 * o status das ligações — sem ele a ligação sai, mas nada volta para o CRM.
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
  ok: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.success.main,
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
}));

const VoipIntegrationCard = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  // A rota é de admin: a permissão decide o fetch, não só o desenho.
  const podeConfigurar = check(user.profile, "dashboard:view");

  const [integracao, setIntegracao] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);

  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [record, setRecord] = useState(true);
  const [active, setActive] = useState(true);

  const preencher = (dados) => {
    setIntegracao(dados);
    if (dados) {
      setClientId(dados.clientId || "");
      setRecord(dados.record);
      setActive(dados.active);
    }
  };

  const carregar = useCallback(async () => {
    if (!podeConfigurar) {
      setCarregando(false);
      return;
    }
    try {
      const { data } = await api.get("/voip/integration");
      preencher(data.integracao);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [podeConfigurar]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const relatarTeste = (teste) => {
    if (!teste) return;
    if (teste.ok && teste.aviso) toast.warn(teste.aviso);
    else if (teste.ok) toast.success("Conta da Directcall conectada.");
    else toast.error(teste.erro || "A Directcall recusou a credencial.");
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/voip/integration", {
        clientId,
        // Vazio = "mantenha o guardado" — o servidor trata.
        clientSecret: clientSecret || undefined,
        record,
        active,
      });
      preencher(data.integracao);
      setClientSecret("");
      esquecerSituacaoDaTelefonia();
      relatarTeste(data.teste);
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  // Não faz ligação nenhuma: pede um token e garante o endereço de status.
  const testar = async () => {
    setTestando(true);
    try {
      const { data } = await api.post("/voip/integration/test");
      relatarTeste(data);
      carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setTestando(false);
    }
  };

  const remover = async () => {
    try {
      await api.delete("/voip/integration");
      setIntegracao(null);
      setClientId("");
      setClientSecret("");
      esquecerSituacaoDaTelefonia();
      toast.success("Conta da Directcall desconectada.");
    } catch (err) {
      toastError(err);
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
            title="Desconectar a conta da Directcall?"
            open={confirmarRemocao}
            onClose={() => setConfirmarRemocao(false)}
            onConfirm={remover}
          >
            O botão "Ligar agora" deixa de aparecer para toda a equipe. O
            histórico das ligações já feitas continua nos atendimentos.
          </ConfirmationModal>

          <Paper className={classes.cartao} variant="outlined">
            <Typography className={classes.titulo}>
              Ligar pelo CRM (Directcall)
            </Typography>

            <Typography className={classes.ajuda}>
              Com a conta da loja na{" "}
              <Link
                href="https://directcall.com.br/produto/api/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Directcall
              </Link>
              , o botão <strong>Ligar agora</strong> do atendimento faz a
              Directcall tocar primeiro o <strong>celular do atendente</strong>{" "}
              e, quando ele atende, chamar o cliente. A ligação fica registrada
              na conversa e conta no relatório de vendedores. O celular de cada
              atendente é cadastrado em <strong>Usuários</strong>. As ligações
              são cobradas pela Directcall, na conta da loja.
            </Typography>

            <div className={classes.campos}>
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label="client_id"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                type="password"
                label="client_secret"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={integracao?.hasSecret ? "•••••• (já salvo)" : ""}
                helperText={
                  integracao?.hasSecret
                    ? "Deixe em branco para manter o atual"
                    : "Fornecido pela Directcall junto do client_id"
                }
              />
            </div>

            <FormControlLabel
              style={{ marginTop: 8, display: "block" }}
              control={
                <Switch
                  checked={record}
                  onChange={(e) => setRecord(e.target.checked)}
                  color="primary"
                />
              }
              label="Gravar as ligações (a gravação fica 90 dias na Directcall)"
            />
            <FormControlLabel
              control={
                <Switch
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  color="primary"
                />
              }
              label="Ativo"
            />

            {integracao && !integracao.lastError && integracao.callbackAtivo && (
              <div className={classes.ok}>
                Conectada, e o status das ligações volta para o CRM.
              </div>
            )}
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
                disabled={
                  salvando || !clientId || (!integracao && !clientSecret)
                }
              >
                Salvar e testar
              </Button>

              {integracao && (
                <Button variant="outlined" onClick={testar} disabled={testando}>
                  Testar
                </Button>
              )}

              {(salvando || testando) && <CircularProgress size={22} />}

              {integracao && (
                <Button
                  color="secondary"
                  onClick={() => setConfirmarRemocao(true)}
                >
                  Desconectar
                </Button>
              )}
            </div>
          </Paper>
        </>
      )}
    />
  );
};

export default VoipIntegrationCard;
