import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";

import toastError from "../../errors/toastError";
import api from "../../services/api";

/**
 * Devolver a venda ao Google Ads.
 *
 * O Google sabe quanto gastou para gerar o clique, mas só sabe que ele virou
 * venda se contarmos. Com a conversão, a campanha passa a mirar quem compra em
 * vez de quem só puxa conversa — é o mesmo ciclo que a Conversions API fecha
 * do lado da Meta.
 *
 * ## Só vale para lead que veio pelo CÓDIGO
 *
 * A conversão exige o `gclid`, e ele só existe quando a landing page registrou
 * o clique. Lead reconhecido pela FRASE identifica a campanha e não o clique —
 * a tela diz isso, porque a alternativa é o lojista conectar tudo certo e
 * ficar esperando conversões que nunca vão sair.
 *
 * ## Login da agência (09/11/2026)
 *
 * A agência conecta a Conta Google dela UMA vez (na empresa da agência) e as
 * outras empresas só informam a conta de anúncios e a ação — o CRM fala com
 * elas pelo MCC. Por isso aqui não há lista de contas com o login da agência
 * (seria a lista de todos os clientes): digita-se o id, e a tela mostra o NOME
 * da conta para conferir.
 */

const VINCULO = {
  ACTIVE: { rotulo: "Vinculada à agência", cor: "primary" },
  PENDING: { rotulo: "Vínculo pendente", cor: "default" },
  REFUSED: { rotulo: "Convite recusado", cor: "secondary" },
  CANCELED: { rotulo: "Vínculo cancelado", cor: "secondary" },
  INACTIVE: { rotulo: "Vínculo desfeito", cor: "secondary" },
};

const ENVIO = {
  PROCESSING: "o Google ainda está processando",
  SUCCESS: "aceita pelo Google",
  PARTIAL_SUCCESS: "aceita em parte",
  FAILED: "recusada pelo Google",
  REQUEST_STATUS_UNKNOWN: "situação desconhecida",
};

const useStyles = makeStyles((theme) => ({
  bloco: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  titulo: {
    fontWeight: 700,
    fontSize: "0.95rem",
    color: theme.palette.tinta,
  },
  explicacao: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    marginTop: 2,
    marginBottom: theme.spacing(2),
  },
  linha: {
    display: "flex",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    alignItems: "center",
  },
  campo: {
    minWidth: 240,
    flex: 1,
  },
  erro: {
    marginTop: theme.spacing(1),
    color: theme.palette.error.main,
    fontSize: "0.8125rem",
  },
  ok: {
    marginTop: theme.spacing(1),
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
  },
  guia: {
    marginTop: theme.spacing(1.5),
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    background: theme.palette.action.hover,
    borderRadius: 8,
  },
}));

const GoogleAdsConversionCard = () => {
  const classes = useStyles();

  const [status, setStatus] = useState(null);
  const [contas, setContas] = useState([]);
  const [acoes, setAcoes] = useState([]);
  const [vinculo, setVinculo] = useState(null);
  const [guia, setGuia] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/google-ads/status");
      setStatus(data);
    } catch (err) {
      toastError(err);
    }
  }, []);

  const verificarVinculo = useCallback(async (silencioso = false) => {
    try {
      const { data } = await api.get("/google-ads/link");
      setVinculo(data);
    } catch (err) {
      if (!silencioso) toastError(err);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Com conta escolhida e o login da agência, a tela já abre dizendo se a
  // conta está vinculada e de quem ela é.
  const contaParaConferir =
    status?.conectado && !status?.ehEmpresaDaAgencia ? status?.customerId : null;
  useEffect(() => {
    if (contaParaConferir) verificarVinculo(true);
  }, [contaParaConferir, verificarVinculo]);

  /*
   * O popup avisa por `postMessage` quando termina.
   *
   * Sem isto o admin autorizaria no Google, a janela fecharia e a tela
   * continuaria dizendo "não conectado" até alguém apertar F5 — que se lê como
   * "não funcionou" e leva a tentar de novo.
   */
  useEffect(() => {
    const aoReceber = (evento) => {
      if (evento?.data?.fonte === "google-ads") carregar();
    };
    window.addEventListener("message", aoReceber);
    return () => window.removeEventListener("message", aoReceber);
  }, [carregar]);

  const comOcupado = async (fn) => {
    setOcupado(true);
    try {
      await fn();
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const conectar = () =>
    comOcupado(async () => {
      const { data } = await api.get("/google-ads/auth-url");
      window.open(data.url, "google-ads", "width=520,height=640");
    });

  const buscarContas = () =>
    comOcupado(async () => {
      const { data } = await api.get("/google-ads/accounts");
      setContas(data.contas || []);
      if (!data.contas?.length) {
        toast.info("Esta conta do Google não administra nenhuma conta de anúncios.");
      }
    });

  const buscarAcoes = () =>
    comOcupado(async () => {
      const { data } = await api.get("/google-ads/conversion-actions");
      setAcoes(data.acoes || []);
      if (!data.acoes?.length) {
        toast.info(
          'Nenhuma ação de conversão do tipo "Importar de cliques" nesta conta. Use o botão "Criar ação".'
        );
      }
    });

  const salvar = (mudanca) =>
    comOcupado(async () => {
      const { data } = await api.put("/google-ads/config", mudanca);
      setStatus(data);
      if (mudanca.customerId !== undefined) {
        setAcoes([]);
        setGuia(null);
        setVinculo(null);
      }
      toast.success("Configuração salva.");
    });

  const convidar = () =>
    comOcupado(async () => {
      const { data } = await api.post("/google-ads/link");
      if (data.jaVinculado) {
        toast.success("Esta conta já está vinculada à agência.");
      } else if (data.enviado) {
        toast.success("Convite enviado. O cliente aceita no Google Ads dele.");
      }
      setGuia(data.guia || null);
      await verificarVinculo(true);
    });

  const criarAcao = () =>
    comOcupado(async () => {
      const { data } = await api.post("/google-ads/conversion-actions");
      setStatus(data);
      setAcoes([]);
      toast.success('Ação "Venda no CRM" criada e selecionada.');
    });

  const conferirEnvio = () =>
    comOcupado(async () => {
      const { data } = await api.post("/google-ads/last-upload/check");
      setStatus(data);
    });

  const desconectar = () =>
    comOcupado(async () => {
      await api.delete("/google-ads");
      setContas([]);
      setAcoes([]);
      setVinculo(null);
      await carregar();
      toast.success("Google Ads desconectado.");
    });

  if (!status) return null;

  // Sem as variáveis no servidor o botão aparece DESABILITADO com o motivo, em
  // vez de dar erro no clique — mesma regra da Agenda do Google e do
  // Instagram. E o motivo diz o NOME da variável: quem lê é quem tem acesso ao
  // stack file e resolve em um minuto se souber o nome.
  const semConfiguracao = !status.configurado;
  const situacaoVinculo = vinculo?.status ? VINCULO[vinculo.status] : null;
  const statusDoEnvio = (status.lastRequestStatus || "").split(":")[0];

  const botaoConectar = (rotulo) =>
    semConfiguracao ? (
      <Tooltip title={`Falta no servidor: ${(status.faltando || []).join(", ")}`}>
        <span>
          <Button variant="outlined" color="primary" disabled>
            {rotulo}
          </Button>
        </span>
      </Tooltip>
    ) : (
      <Button variant="contained" color="primary" onClick={conectar} disabled={ocupado}>
        {rotulo}
      </Button>
    );

  return (
    <Paper className={classes.bloco} variant="outlined">
      <Typography className={classes.titulo}>
        Devolver a venda ao Google Ads
      </Typography>
      <Typography className={classes.explicacao}>
        O Google sabe quanto gastou para gerar o clique, mas só sabe que ele
        virou venda se contarmos. Vale para os leads que chegaram pelo código da
        landing — os reconhecidos apenas pela frase identificam a campanha, não
        o clique, e o Google exige o clique.
      </Typography>

      {status.ehEmpresaDaAgencia ? (
        // A empresa da agência só guarda o login que serve a todas as outras.
        <>
          <Typography className={classes.ok} style={{ marginTop: 0, marginBottom: 12 }}>
            Esta é a empresa da agência: a Conta Google conectada aqui é usada
            por todas as empresas que não conectarem uma própria, sempre pelo
            MCC {status.mcc || "(falta GOOGLE_ADS_MCC_ID)"}. Use uma conta com
            acesso Padrão ou Administrador ao MCC.
          </Typography>
          {status.conectadoProprio ? (
            <div className={classes.linha}>
              <Chip size="small" color="primary" label="Login da agência conectado" />
              <Tooltip title="Desconectar para TODAS as empresas que usam o login da agência">
                <Button size="small" onClick={desconectar} disabled={ocupado}>
                  Desconectar
                </Button>
              </Tooltip>
            </div>
          ) : (
            botaoConectar("Conectar a Conta Google da agência")
          )}
        </>
      ) : !status.conectado ? (
        <>
          {botaoConectar("Conectar Google Ads")}
          <Typography className={classes.ok}>
            Ou peça à agência para conectar o login dela — aí basta informar a
            conta de anúncios aqui.
          </Typography>
        </>
      ) : (
        <>
          {status.usaLoginDaAgencia && (
            <Typography className={classes.ok} style={{ marginTop: 0, marginBottom: 12 }}>
              Usando o login da agência, pelo MCC {status.mcc}.
            </Typography>
          )}

          <div className={classes.linha}>
            {status.conectadoProprio && contas.length ? (
              <TextField
                select
                label="Conta de anúncios"
                variant="outlined"
                size="small"
                className={classes.campo}
                value={status.customerId || ""}
                onChange={(e) => salvar({ customerId: e.target.value })}
                disabled={ocupado}
              >
                {contas.map((c) => (
                  <MenuItem key={c} value={c}>
                    {c}
                  </MenuItem>
                ))}
              </TextField>
            ) : (
              <TextField
                key={status.customerId || "vazio"}
                label="ID da conta de anúncios"
                placeholder="123-456-7890"
                variant="outlined"
                size="small"
                className={classes.campo}
                defaultValue={status.customerId || ""}
                onBlur={(e) => {
                  const novo = e.target.value.replace(/\D/g, "");
                  if (novo !== (status.customerId || "")) salvar({ customerId: novo });
                }}
                disabled={ocupado}
                helperText="Está no topo do Google Ads da loja, ao lado do nome da conta"
              />
            )}
            {status.conectadoProprio && !contas.length && (
              <Button size="small" onClick={buscarContas} disabled={ocupado}>
                Ver minhas contas
              </Button>
            )}
          </div>

          {status.customerId && (
            <div className={classes.linha} style={{ marginTop: 12 }}>
              {situacaoVinculo ? (
                <Chip size="small" label={situacaoVinculo.rotulo} color={situacaoVinculo.cor} />
              ) : vinculo ? (
                <Chip size="small" label="Sem vínculo com a agência" />
              ) : null}
              {vinculo?.nome && (
                <Typography className={classes.ok} style={{ marginTop: 0 }}>
                  Conta: <b>{vinculo.nome}</b>
                </Typography>
              )}
              <Button size="small" onClick={() => comOcupado(() => verificarVinculo())} disabled={ocupado}>
                Verificar vínculo
              </Button>
              {vinculo?.status !== "ACTIVE" && (
                <Button size="small" variant="outlined" color="primary" onClick={convidar} disabled={ocupado}>
                  Enviar convite
                </Button>
              )}
            </div>
          )}

          {/* O Google só deixa o CRM mandar o convite com o projeto no nível
              Básico; até lá, o passo a passo para o cliente pedir pelo lado
              dele. Quando o Básico sair, o mesmo botão passa a convidar. */}
          {guia && (
            <div className={classes.guia}>
              <b>
                {guia.passos && vinculo?.status === "PENDING"
                  ? "O vínculo está pendente. Se o pedido partiu do cliente, a agência aceita no MCC; se não, peça ao cliente:"
                  : "O Google ainda não deixa o CRM mandar o convite. Peça ao cliente para fazer isto:"}
              </b>
              <ol style={{ margin: "8px 0 0", paddingLeft: 20 }}>
                {(guia.passos || []).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ol>
            </div>
          )}

          <div className={classes.linha} style={{ marginTop: 12 }}>
            <TextField
              select
              label="Ação de conversão"
              variant="outlined"
              size="small"
              className={classes.campo}
              value={status.conversionActionId || ""}
              onClick={() => !acoes.length && status.customerId && buscarAcoes()}
              onChange={(e) => {
                const acao = acoes.find((a) => a.id === e.target.value);
                salvar({
                  conversionActionId: e.target.value,
                  conversionActionName: acao?.name,
                });
              }}
              disabled={ocupado || !status.customerId}
              helperText={acoes.length ? " " : "Clique para carregar as ações da conta"}
            >
              {(acoes.length
                ? acoes
                : status.conversionActionId
                ? [
                    {
                      id: status.conversionActionId,
                      name: status.conversionActionName || status.conversionActionId,
                    },
                  ]
                : []
              ).map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.name}
                </MenuItem>
              ))}
            </TextField>

            {status.customerId && !status.conversionActionId && (
              <Tooltip title='Cria na conta a ação "Venda no CRM" (Importar de cliques, categoria Compra) e já seleciona'>
                <span>
                  <Button size="small" variant="outlined" onClick={criarAcao} disabled={ocupado}>
                    Criar ação "Venda no CRM"
                  </Button>
                </span>
              </Tooltip>
            )}

            <TextField
              label="Moeda"
              variant="outlined"
              size="small"
              style={{ width: 120 }}
              defaultValue={status.currencyCode || "BRL"}
              onBlur={(e) => salvar({ currencyCode: e.target.value })}
              disabled={ocupado}
            />
          </div>

          {/* "Está funcionando?" respondido na tela, não no log do container —
              a mesma régua da coluna Conversões da tela de Anúncios. */}
          {status.lastError ? (
            <Typography className={classes.erro}>
              Última falha: {status.lastError}
            </Typography>
          ) : status.lastEventAt ? (
            <div className={classes.linha} style={{ marginTop: 8 }}>
              <Typography className={classes.ok} style={{ marginTop: 0 }}>
                Última venda enviada em{" "}
                {new Date(status.lastEventAt).toLocaleString("pt-BR")}
                {statusDoEnvio ? ` — ${ENVIO[statusDoEnvio] || statusDoEnvio}` : ""}
                {status.lastRequestStatus?.includes(":")
                  ? ` (${status.lastRequestStatus.split(":").slice(1).join(":").trim()})`
                  : ""}
              </Typography>
              <Tooltip title="O Google processa o envio em até ~30 minutos">
                <Button size="small" onClick={conferirEnvio} disabled={ocupado}>
                  Conferir último envio
                </Button>
              </Tooltip>
            </div>
          ) : (
            <Typography className={classes.ok}>
              Nenhuma venda enviada ainda — a primeira sai quando um card com
              valor entrar na coluna de fechamento.
            </Typography>
          )}

          <div style={{ marginTop: 12 }}>
            <Chip
              size="small"
              label={status.active ? "Ativo" : "Desativado"}
              color={status.active ? "primary" : "default"}
              style={{ marginRight: 8 }}
            />
            {status.conectadoProprio && (
              <Button size="small" onClick={desconectar} disabled={ocupado}>
                Desconectar
              </Button>
            )}
          </div>
        </>
      )}
    </Paper>
  );
};

export default GoogleAdsConversionCard;
