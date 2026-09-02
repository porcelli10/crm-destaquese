import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Link from "@material-ui/core/Link";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import OpenInNewIcon from "@material-ui/icons/OpenInNew";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";

import ConfirmationModal from "../ConfirmationModal";
import copiarTexto from "../../helpers/copiarTexto";
import { Can } from "../Can";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";

/**
 * Conectar a conta de SMS **do próprio cliente** (BYOA).
 *
 * O dinheiro não passa pela Destaque-se: a empresa contrata o provedor, paga
 * direto a ele, e o CRM só envia com a credencial dela. Por isso aqui não há
 * recarga, checkout nem saldo nosso — o botão "Adicionar créditos" apenas
 * **leva** ao ambiente de pagamento do provedor.
 *
 * A chave nunca volta do servidor: a tela recebe só `hasKey`.
 */

const useStyles = makeStyles(theme => ({
  cartao: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    background: theme.palette.superficie
  },
  titulo: {
    fontWeight: 700,
    color: theme.palette.tinta,
    marginBottom: theme.spacing(0.5)
  },
  linha: {
    display: "flex",
    flexWrap: "wrap",
    gap: theme.spacing(1),
    alignItems: "center",
    marginTop: theme.spacing(1)
  },
  /*
   * Grade que QUEBRA, e nao uma linha unica.
   *
   * Os quatro campos (provedor, chave, remetente, rota) espremidos lado a lado
   * ficavam ilegiveis abaixo de ~1400px, e como cada `helperText` tem altura
   * diferente o alinhamento saia torto. Com `auto-fit` eles viram 2x2 ou 4x1
   * conforme a largura, sempre alinhados pelo TOPO.
   */
  campos: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    gap: theme.spacing(2),
    alignItems: "start",
    marginTop: theme.spacing(2)
  },
  /* O saldo e os botoes: alinhados pela BASE, nao pelo centro — senao os
     botoes flutuam no meio do numero grande. */
  linhaDoSaldo: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "flex-end",
    gap: theme.spacing(1.5),
    marginTop: theme.spacing(2)
  },
  blocoDoSaldo: { minWidth: 200 },
  acoes: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing(1),
    marginTop: theme.spacing(2)
  },
  saldo: {
    fontSize: "1.75rem",
    fontWeight: 700,
    color: theme.palette.tinta,
    lineHeight: 1.2
  },
  rotulo: {
    fontSize: "0.75rem",
    textTransform: "uppercase",
    letterSpacing: "1.2px",
    color: theme.palette.tintaFraca
  },
  ajuda: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave
  },
  erro: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.error.main
  },
  ok: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.success.main
  },
  /* O endereço é longo e vai ser COPIADO — monoespaçado e quebrando. */
  endereco: {
    marginTop: theme.spacing(0.5),
    padding: theme.spacing(1),
    borderRadius: 4,
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    fontFamily: "monospace",
    fontSize: "0.8125rem",
    color: theme.palette.tinta,
    wordBreak: "break-all"
  },
  blocoDoWebhook: { marginTop: theme.spacing(2) }
}));

const SmsIntegrationCard = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [integracao, setIntegracao] = useState(null);
  const [provedores, setProvedores] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [saldo, setSaldo] = useState(null);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);

  const [provider, setProvider] = useState("comtele");
  const [apiKey, setApiKey] = useState("");
  const [senderName, setSenderName] = useState("");
  const [rotas, setRotas] = useState([]);
  const [rotaSuportada, setRotaSuportada] = useState(false);
  const [routeId, setRouteId] = useState("");

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/sms/integration");
      setProvedores(data.provedores || []);
      setIntegracao(data.integracao);
      if (data.integracao) {
        setProvider(data.integracao.provider);
        setSenderName(data.integracao.senderName || "");
        setRouteId(data.integracao.routeId || "");
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  /*
   * O saldo é buscado só depois de haver integração ativa, e numa chamada à
   * parte: ele sai da API do provedor, então é mais lento e pode falhar
   * sozinho sem derrubar o resto do cartão.
   */
  const buscarSaldo = useCallback(async () => {
    try {
      const { data } = await api.get("/sms/integration/balance");
      setSaldo(data);
    } catch (err) {
      setSaldo({ ok: false, erro: "não foi possível consultar o saldo" });
    }
  }, []);

  useEffect(() => {
    if (integracao?.hasKey && integracao?.active) buscarSaldo();
  }, [integracao, buscarSaldo]);

  /*
   * As rotas sao da CONTA do cliente e tem precos diferentes — na conta de
   * teste, Marketing R$ 0,10 e Premium R$ 0,12. Escolher por ele seria
   * escolher quanto ele paga, entao a lista vem do provedor e a decisao e
   * dele. Provedor sem rota nao desenha o seletor.
   */
  useEffect(() => {
    if (!integracao?.hasKey) return;
    api
      .get("/sms/integration/routes")
      .then(({ data }) => {
        setRotaSuportada(Boolean(data.suportado));
        setRotas(data.rotas || []);
      })
      .catch(() => setRotaSuportada(false));
  }, [integracao]);

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/sms/integration", {
        provider,
        // Vazio significa "mantenha a que está guardada" — o servidor trata.
        apiKey: apiKey || undefined,
        senderName: senderName || null,
        routeId: routeId === "" ? null : Number(routeId),
        routeName:
          rotas.find((r) => String(r.id) === String(routeId))?.nome || null
      });
      setIntegracao(data);
      setApiKey("");
      toast.success("Conta de SMS conectada.");
      buscarSaldo();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  /*
   * Testar valida a credencial CONSULTANDO O SALDO — não gasta SMS nem manda
   * nada para ninguém. Mesma ideia do "Testar" das conversões da Meta.
   */
  const testar = async () => {
    setTestando(true);
    try {
      const { data } = await api.post("/sms/integration/test", {
        apiKey: apiKey || undefined
      });
      if (data.ok) {
        toast.success(`Credencial válida. Saldo: ${data.saldo} créditos.`);
        setSaldo(data);
      } else {
        toast.error(data.erro || "A credencial não foi aceita pelo provedor.");
      }
      carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setTestando(false);
    }
  };

  const copiarEndereco = async () => {
    if (await copiarTexto(integracao.webhookUrl)) {
      toast.success("Endereço copiado.");
    } else {
      toast.error("Não consegui copiar — selecione e copie à mão.");
    }
  };

  const remover = async () => {
    try {
      await api.delete("/sms/integration");
      setIntegracao(null);
      setSaldo(null);
      setApiKey("");
      toast.success("Conta desconectada.");
    } catch (err) {
      toastError(err);
    }
  };

  if (carregando) return null;

  const escolhido = provedores.find(p => p.key === provider);
  const conectado = integracao?.hasKey;

  /*
   * O provedor SALVO, e não o que está no seletor.
   *
   * `escolhido` acompanha o combo, então trocar para o Dizparos sem salvar
   * faria o endereço de webhook aparecer para uma integração que ainda é da
   * Comtele — e, como o servidor calcula a URL a partir do que está gravado,
   * ela viria nula e a tela acusaria falta de BACKEND_URL, que não é o caso.
   */
  const provedorSalvo = provedores.find(p => p.key === integracao?.provider);

  return (
    <>
      <ConfirmationModal
        title="Desconectar a conta de SMS?"
        open={confirmarRemocao}
        onClose={() => setConfirmarRemocao(false)}
        onConfirm={remover}
      >
        A chave guardada será apagada e o CRM deixa de enviar SMS por esta
        conta. Os créditos continuam no provedor, com você.
      </ConfirmationModal>

      <Paper className={classes.cartao} variant="outlined">
        <Typography className={classes.titulo}>Sua conta de SMS</Typography>

        <Typography className={classes.ajuda}>
          A conta é sua: você contrata o provedor e paga direto a ele. O CRM só
          envia as mensagens — não intermedia pagamento nem cobra margem.
        </Typography>

        {conectado && (
          <>
            <div className={classes.linhaDoSaldo}>
              <div className={classes.blocoDoSaldo}>
                <div className={classes.rotulo}>Saldo no provedor</div>
                <div className={classes.saldo}>
                  {/* O provedor responde em CRÉDITOS, não em reais. Escrever
                      "R$" aqui afirmaria um valor que ele nunca disse. */}
                  {saldo?.ok
                    ? `${Number(saldo.saldo).toLocaleString("pt-BR", {
                        maximumFractionDigits: 2
                      })} créditos`
                    : "—"}
                </div>
              </div>

              {escolhido?.recarga && (
                <Button
                  variant="contained"
                  color="primary"
                  endIcon={<OpenInNewIcon />}
                  href={escolhido.recarga}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Adicionar créditos
                </Button>
              )}

              <Button variant="outlined" onClick={buscarSaldo}>
                Atualizar saldo
              </Button>
            </div>

            {saldo && !saldo.ok && (
              <div className={classes.erro}>
                Não foi possível consultar o saldo: {saldo.erro}
              </div>
            )}

            {integracao?.lastError && (
              <div className={classes.erro}>
                Última falha: {integracao.lastError}
              </div>
            )}

            {/*
              O endereço para onde o provedor devolve o status de entrega.

              Só aparece em quem entrega status por webhook. O Dizparos não
              tem endpoint para perguntar o que saiu — sem colar isto no
              painel dele, a aba Entregas mostra os envios e nenhum status,
              para sempre.
            */}
            {/*
              Só admin, e não é só arrumação de tela: o TOKEN está dentro do
              endereço, e quem o tem forja status de entrega nas mensagens
              da empresa. O servidor já não manda a URL para quem não é
              admin — sem esta guarda, o atendente veria o aviso de
              BACKEND_URL ausente, que não é o caso dele.
            */}
            <Can
              role={user.profile}
              perform="dashboard:view"
              yes={() =>
                provedorSalvo?.statusPorWebhook && (
                  <div className={classes.blocoDoWebhook}>
                    <div className={classes.rotulo}>
                      Endereço para o status de entrega
                    </div>

                    {integracao?.webhookUrl ? (
                      <>
                        <div className={classes.endereco}>
                          {integracao.webhookUrl}
                        </div>
                        <div className={classes.linha}>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<FileCopyOutlinedIcon />}
                            onClick={copiarEndereco}
                          >
                            Copiar endereço
                          </Button>
                        </div>
                        <Typography className={classes.ajuda}>
                          {provedorSalvo.ondeConfigurarWebhook} Enquanto ele não
                          estiver lá, os envios aparecem em Entregas sem status.
                        </Typography>
                      </>
                    ) : (
                      /*
                        Sem `BACKEND_URL` o servidor devolve nulo em vez de um
                        endereço com "undefined" no meio — que seria colado no
                        painel do provedor e falharia em silêncio.
                      */
                      <div className={classes.erro}>
                        O endereço não pôde ser montado. Falta configurar a
                        variável BACKEND_URL no servidor.
                      </div>
                    )}
                  </div>
                )
              }
            />
          </>
        )}

        <Can
          role={user.profile}
          perform="dashboard:view"
          yes={() => (
            <>
              <div className={classes.campos}>
                <TextField
                  fullWidth
                  select
                  size="small"
                  variant="outlined"
                  label="Provedor"
                  value={provider}
                  onChange={e => setProvider(e.target.value)}
                >
                  {provedores.map(p => (
                    <MenuItem key={p.key} value={p.key}>
                      {p.label}
                    </MenuItem>
                  ))}
                </TextField>

                <TextField
                  fullWidth
                  size="small"
                  variant="outlined"
                  type="password"
                  label="Chave de API"
                  value={apiKey}
                  onChange={e => setApiKey(e.target.value)}
                  placeholder={conectado ? "•••••• (já configurada)" : ""}
                  helperText={
                    conectado
                      ? "Deixe em branco para manter a chave atual"
                      : escolhido?.ondeAchar
                  }
                />

                <TextField
                  fullWidth
                  size="small"
                  variant="outlined"
                  label="Remetente (opcional)"
                  value={senderName}
                  onChange={e => setSenderName(e.target.value)}
                  helperText="Se o provedor aceitar remetente alfanumérico"
                />

                {rotaSuportada && (
                  <TextField
                    fullWidth
                    select
                    size="small"
                    variant="outlined"
                    label="Rota de envio"
                    value={routeId}
                    onChange={(e) => setRouteId(e.target.value)}
                    helperText={
                      rotas.length
                        ? "A rota decide o preço por SMS na sua conta"
                        : "Nenhuma rota cadastrada na sua conta da Comtele"
                    }
                  >
                    <MenuItem value="">
                      <em>Escolha uma rota</em>
                    </MenuItem>
                    {rotas.map((r) => (
                      <MenuItem key={r.id} value={r.id}>
                        {r.nome}
                        {r.precoPorCredito != null &&
                          ` — R$ ${Number(r.precoPorCredito)
                            .toFixed(2)
                            .replace(".", ",")} por crédito`}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              </div>

              {conectado && rotaSuportada && !routeId && (
                <div className={classes.erro}>
                  Escolha a rota de envio e salve — sem ela a Comtele recusa o
                  envio.
                </div>
              )}

              <div className={classes.acoes}>
                <Button
                  variant="contained"
                  color="primary"
                  onClick={salvar}
                  disabled={salvando || (!conectado && !apiKey)}
                >
                  {conectado ? "Salvar" : "Conectar"}
                </Button>

                <Button
                  variant="outlined"
                  color="primary"
                  onClick={testar}
                  disabled={testando || (!conectado && !apiKey)}
                >
                  Testar
                </Button>

                {(salvando || testando) && <CircularProgress size={22} />}

                {conectado && (
                  <Button
                    color="secondary"
                    onClick={() => setConfirmarRemocao(true)}
                  >
                    Desconectar
                  </Button>
                )}
              </div>

              {escolhido?.site && !conectado && (
                <Typography className={classes.ajuda}>
                  Ainda não tem conta?{" "}
                  <Link
                    href={escolhido.site}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Crie a sua na {escolhido.label}
                  </Link>{" "}
                  e cole a chave aqui.
                </Typography>
              )}
            </>
          )}
        />
      </Paper>
    </>
  );
};

export default SmsIntegrationCard;
