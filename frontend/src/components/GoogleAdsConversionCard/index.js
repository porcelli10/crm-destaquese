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
 */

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
    alignItems: "flex-start",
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
}));

const GoogleAdsConversionCard = () => {
  const classes = useStyles();

  const [status, setStatus] = useState(null);
  const [contas, setContas] = useState([]);
  const [acoes, setAcoes] = useState([]);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/google-ads/status");
      setStatus(data);
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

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

  const conectar = async () => {
    setOcupado(true);
    try {
      const { data } = await api.get("/google-ads/auth-url");
      window.open(data.url, "google-ads", "width=520,height=640");
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const buscarContas = async () => {
    setOcupado(true);
    try {
      const { data } = await api.get("/google-ads/accounts");
      setContas(data.contas || []);
      if (!data.contas?.length) {
        toast.info("Esta conta do Google não administra nenhuma conta de anúncios.");
      }
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const buscarAcoes = async () => {
    setOcupado(true);
    try {
      const { data } = await api.get("/google-ads/conversion-actions");
      setAcoes(data.acoes || []);
      if (!data.acoes?.length) {
        // A ação precisa existir ANTES, criada no painel do Google Ads. O CRM
        // não a cria porque contar como conversão principal ou secundária é
        // decisão de quem cuida da campanha.
        toast.info(
          'Nenhuma ação de conversão do tipo "importação offline" nesta conta. Crie uma no Google Ads em Metas > Conversões.'
        );
      }
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const salvar = async (mudanca) => {
    setOcupado(true);
    try {
      const { data } = await api.put("/google-ads/config", mudanca);
      setStatus(data);
      toast.success("Configuração salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const desconectar = async () => {
    setOcupado(true);
    try {
      await api.delete("/google-ads");
      setContas([]);
      setAcoes([]);
      await carregar();
      toast.success("Google Ads desconectado.");
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  if (!status) return null;

  // Sem as variáveis no servidor o botão aparece DESABILITADO com o motivo, em
  // vez de dar erro no clique — mesma regra da Agenda do Google e do
  // Instagram. E o motivo diz o NOME da variável: quem lê é quem tem acesso ao
  // stack file e resolve em um minuto se souber o nome.
  const semConfiguracao = !status.configurado;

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

      {semConfiguracao ? (
        <Tooltip
          title={`Falta no servidor: ${(status.faltando || []).join(", ")}`}
        >
          <span>
            <Button variant="outlined" color="primary" disabled>
              Conectar Google Ads
            </Button>
          </span>
        </Tooltip>
      ) : !status.conectado ? (
        <Button
          variant="contained"
          color="primary"
          onClick={conectar}
          disabled={ocupado}
        >
          Conectar Google Ads
        </Button>
      ) : (
        <>
          <div className={classes.linha}>
            <TextField
              select
              label="Conta de anúncios"
              variant="outlined"
              size="small"
              className={classes.campo}
              value={status.customerId || ""}
              onClick={() => !contas.length && buscarContas()}
              onChange={(e) => salvar({ customerId: e.target.value })}
              disabled={ocupado}
              helperText={
                contas.length ? " " : "Clique para carregar as contas"
              }
            >
              {(contas.length
                ? contas
                : [status.customerId].filter(Boolean)
              ).map((c) => (
                <MenuItem key={c} value={c}>
                  {c}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              label="Conta gerenciadora (MCC)"
              variant="outlined"
              size="small"
              className={classes.campo}
              defaultValue={status.loginCustomerId || ""}
              onBlur={(e) => salvar({ loginCustomerId: e.target.value })}
              disabled={ocupado}
              // Sem isto, conta gerenciada responde PERMISSION_DENIED mesmo com
              // o token certo — e a mensagem do Google não diz que é isso.
              helperText="Só se a conta acima estiver dentro de uma"
            />
          </div>

          <div className={classes.linha} style={{ marginTop: 12 }}>
            <TextField
              select
              label="Ação de conversão"
              variant="outlined"
              size="small"
              className={classes.campo}
              value={status.conversionActionId || ""}
              onClick={() => !acoes.length && buscarAcoes()}
              onChange={(e) => {
                const acao = acoes.find((a) => a.id === e.target.value);
                salvar({
                  conversionActionId: e.target.value,
                  conversionActionName: acao?.name,
                });
              }}
              disabled={ocupado || !status.customerId}
              helperText={
                acoes.length ? " " : "Clique para carregar as ações da conta"
              }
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
            <Typography className={classes.ok}>
              Última conversão enviada em{" "}
              {new Date(status.lastEventAt).toLocaleString("pt-BR")}
            </Typography>
          ) : (
            <Typography className={classes.ok}>
              Conectado. Nenhuma conversão enviada ainda — a primeira sai quando
              um card com valor entrar na coluna de fechamento.
            </Typography>
          )}

          <div style={{ marginTop: 12 }}>
            <Chip
              size="small"
              label={status.active ? "Ativo" : "Desativado"}
              color={status.active ? "primary" : "default"}
              style={{ marginRight: 8 }}
            />
            <Button size="small" onClick={desconectar} disabled={ocupado}>
              Desconectar
            </Button>
          </div>
        </>
      )}
    </Paper>
  );
};

export default GoogleAdsConversionCard;
