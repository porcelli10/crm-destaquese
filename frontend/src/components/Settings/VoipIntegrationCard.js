import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import MenuItem from "@material-ui/core/MenuItem";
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
 * Ligar de dentro do CRM, pela conta de telefonia DA LOJA.
 *
 * A loja contrata o provedor e paga a ele direto; aqui entram só as
 * credenciais da API. O segredo nunca volta do servidor (a tela recebe
 * `hasSecret`), e salvar com o campo em branco mantém o guardado.
 *
 * **O cartão não aparece enquanto não houver provedor disponível** no
 * servidor (`provedores` vazio) — é o estado de 2026-09-29, à espera da
 * documentação da API da Digital Vox. Um formulário que sempre responde
 * "provedor indisponível" só confundiria.
 */

const useStyles = makeStyles((theme) => ({
  secao: {
    fontSize: "0.75rem",
    textTransform: "uppercase",
    letterSpacing: "1.2px",
    color: theme.palette.tintaFraca,
    marginTop: theme.spacing(2),
  },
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
  const [provedores, setProvedores] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);

  const [provider, setProvider] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [serverUrl, setServerUrl] = useState("");
  const [dialMode, setDialMode] = useState("softphone");
  const [record, setRecord] = useState(true);
  const [active, setActive] = useState(true);

  const preencher = (dados, lista = []) => {
    setIntegracao(dados);
    if (dados) {
      setProvider(dados.provider || "");
      setClientId(dados.clientId || "");
      setDeviceId(dados.deviceId || "");
      setServerUrl(dados.serverUrl || "");
      setDialMode(dados.dialMode || "softphone");
      setRecord(dados.record);
      setActive(dados.active);
    } else if (lista.length) {
      setProvider(lista[0].nome);
    }
  };

  const carregar = useCallback(async () => {
    if (!podeConfigurar) {
      setCarregando(false);
      return;
    }
    try {
      const { data } = await api.get("/voip/integration");
      setProvedores(data.provedores || []);
      preencher(data.integracao, data.provedores || []);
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
    else if (teste.ok) toast.success("Conta de telefonia conectada.");
    else toast.error(teste.erro || "O provedor recusou a credencial.");
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/voip/integration", {
        provider,
        clientId,
        // Vazio = "mantenha o guardado" — o servidor trata.
        clientSecret: clientSecret || undefined,
        deviceId,
        serverUrl,
        dialMode,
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

  // Não faz ligação nenhuma: prova a credencial e garante o endereço de status.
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
      toast.success("Conta de telefonia desconectada.");
    } catch (err) {
      toastError(err);
    }
  };

  // Sem provedor disponível e sem conta salva, não há o que configurar.
  if (carregando || (!provedores.length && !integracao)) return null;

  const rotuloDoProvedor =
    provedores.find((p) => p.nome === provider)?.rotulo || provider;

  return (
    <Can
      role={user.profile}
      perform="dashboard:view"
      yes={() => (
        <>
          <div className={classes.secao}>Telefonia</div>

          <ConfirmationModal
            title="Desconectar a conta de telefonia?"
            open={confirmarRemocao}
            onClose={() => setConfirmarRemocao(false)}
            onConfirm={remover}
          >
            O botão "Ligar agora" deixa de aparecer para toda a equipe. O
            histórico das ligações já feitas continua nos atendimentos.
          </ConfirmationModal>

          <Paper className={classes.cartao} variant="outlined">
            <Typography className={classes.titulo}>
              Ligar pelo CRM{rotuloDoProvedor ? ` (${rotuloDoProvedor})` : ""}
            </Typography>

            <Typography className={classes.ajuda}>
              Com a conta de telefonia da loja, o botão{" "}
              <strong>Ligar agora</strong> do atendimento faz o provedor tocar
              primeiro o <strong>ramal ou celular do atendente</strong> e,
              quando ele atende, chamar o cliente. A ligação fica registrada na
              conversa (com duração e gravação) e conta no relatório de
              vendedores. O ramal ou celular de cada atendente é cadastrado em{" "}
              <strong>Usuários</strong>. As ligações são cobradas
              pelo provedor, na conta da loja.
            </Typography>

            <div className={classes.campos}>
              {provedores.length > 1 && (
                <TextField
                  select
                  fullWidth
                  size="small"
                  variant="outlined"
                  label="Provedor"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                >
                  {provedores.map((p) => (
                    <MenuItem key={p.nome} value={p.nome}>
                      {p.rotulo}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <TextField
                select
                fullWidth
                size="small"
                variant="outlined"
                label="Como ligar"
                value={dialMode}
                onChange={(e) => setDialMode(e.target.value)}
                helperText={
                  dialMode === "softphone"
                    ? "O botão abre o MicroSIP do computador já discando. O MicroSIP precisa estar instalado e aberto em cada PC."
                    : "O provedor toca primeiro o ramal ou celular do atendente (cadastrado em Usuários) e depois chama o cliente."
                }
              >
                <MenuItem value="softphone">Pelo computador (MicroSIP)</MenuItem>
                <MenuItem value="api">Pelo provedor (toca o ramal/celular primeiro)</MenuItem>
              </TextField>
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label="API TOKEN"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                type="password"
                label="API KEY"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={integracao?.hasSecret ? "•••••• (já salva)" : ""}
                helperText={
                  integracao?.hasSecret
                    ? "Deixe em branco para manter a atual"
                    : "Fornecida pelo provedor junto do TOKEN"
                }
              />
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label="ID da linha (device_id)"
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                helperText="A linha que paga as ligações — informada pelo provedor"
              />
              <TextField
                fullWidth
                size="small"
                variant="outlined"
                label="Servidor (opcional)"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://sip1.digitalvoxtelecom.com.br"
                helperText="Deixe em branco para usar o padrão"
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
              label="Gravar as ligações (a gravação fica guardada no provedor)"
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

            {integracao && !integracao.lastError && integracao.lastCheckedAt && (
              <div className={classes.ok}>Conectada.</div>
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
                  salvando ||
                  !provider ||
                  !clientId ||
                  (!integracao && !clientSecret)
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
