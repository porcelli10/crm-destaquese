import React, { useCallback, useContext, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Grid from "@material-ui/core/Grid";
import Chip from "@material-ui/core/Chip";
import Switch from "@material-ui/core/Switch";
import Tooltip from "@material-ui/core/Tooltip";
import IconButton from "@material-ui/core/IconButton";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { toast } from "react-toastify";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import SmsIntegrationCard from "../../components/SmsIntegrationCard";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import SmsSegmentCounter from "../../components/SmsSegmentCounter";

const useStyles = makeStyles(theme => ({
  entregue: { color: theme.palette.success.main, fontWeight: 600 },
  recusado: { color: theme.palette.error.main, fontWeight: 600 },
  /* Secundários: eles explicam a linha, não competem com ela. */
  resposta: {
    marginTop: 2,
    fontSize: "0.75rem",
    color: theme.palette.tintaSuave,
    fontStyle: "italic"
  },
  semStatus: { fontSize: "0.75rem", color: theme.palette.tintaFraca },
  area: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
  },
  cartao: {
    padding: theme.spacing(2),
    height: "100%",
  },
  numero: {
    fontSize: 30,
    fontWeight: 700,
    lineHeight: 1.1,
  },
  rotulo: {
    textTransform: "uppercase",
    fontSize: 10,
    letterSpacing: 1.2,
    color: theme.palette.text.secondary,
  },
  bloco: {
    marginTop: theme.spacing(3),
  },
  linhaForm: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    flexWrap: "wrap",
    marginBottom: theme.spacing(1),
  },
}));

const formatarData = valor =>
  valor ? new Date(valor).toLocaleString("pt-BR") : "—";

const ROTULO_TIPO = {
  credit: "Crédito",
  debit: "Envio",
  refund: "Estorno",
};

/**
 * Saldo de SMS, extrato e descadastros.
 *
 * Duas plateias na mesma tela, e a divisão é a mesma do backend: a empresa vê
 * o próprio saldo e administra a própria lista de descadastro; o super admin
 * ganha, embaixo, a tabela de todas as empresas — é ali que a Destaque-se
 * libera crédito e liga o SMS de quem contratou.
 */
const Sms = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const isSuper = Boolean(user?.super);

  const [saldo, setSaldo] = useState(null);
  const [extrato, setExtrato] = useState([]);
  const [descadastros, setDescadastros] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [entregas, setEntregas] = useState(null);

  /*
   * Ha conta PROPRIA conectada?
   *
   * `suportado` so vem verdadeiro quando existe integracao com chave — e e
   * ele que decide se os blocos do caminho de REVENDA aparecem. Com conta
   * propria eles se contradizem com o cartao de cima: o saldo interno diz "8
   * SMS disponiveis" e a situacao diz "Provedor: simulado", enquanto a conta
   * real da Comtele esta logo acima com outro numero. Duas verdades para a
   * mesma coisa na mesma tela.
   */
  const contaPropria = entregas?.suportado === true;

  const [novoNumero, setNovoNumero] = useState("");
  const [envioNumero, setEnvioNumero] = useState("");
  const [envioTexto, setEnvioTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [s, e] = await Promise.all([
        api.get("/sms/balance"),
        api.get("/sms/transactions"),
      ]);
      setSaldo(s.data);
      setExtrato(e.data.transactions || []);

      // Descadastro e painel são de admin: pedir para um usuário comum daria
      // 403 e um toast de erro numa tela que, para ele, funcionou.
      if (user?.profile === "admin") {
        const o = await api.get("/sms/opt-outs");
        setDescadastros(o.data.optOuts || []);
      }
      if (isSuper) {
        const c = await api.get("/sms/admin/companies");
        setEmpresas(c.data.companies || []);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [isSuper, user]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const podeEnviar = Boolean(saldo?.enabled && saldo?.providerReady);

  /**
   * O backend responde 200 mesmo recusando, com o motivo no corpo — "sem
   * saldo", "descadastrado" e "o provedor recusou" precisam virar mensagens
   * diferentes. Um erro genérico faria o usuário tentar de novo sem saber o
   * que corrigir.
   */
  const handleEnviar = async () => {
    setEnviando(true);
    try {
      const { data } = await api.post("/sms/send", {
        number: envioNumero,
        text: envioTexto,
      });

      if (data.ok) {
        toast.success(
          `SMS enviado (${data.segmentos} ${
            data.segmentos === 1 ? "segmento" : "segmentos"
          } debitados).`
        );
        setEnvioNumero("");
        setEnvioTexto("");
        carregar();
      } else {
        const motivos = {
          numero_invalido: "Número inválido.",
          descadastrado:
            "Este número pediu para não receber SMS. Reative-o na lista abaixo se foi engano.",
          sem_saldo: "Saldo insuficiente.",
          limite_diario: "Limite diário atingido.",
          desligado: "SMS não está ativo para esta empresa.",
          recusado_pelo_provedor: `O provedor recusou: ${data.detalhe || "sem detalhe"}. O crédito foi estornado.`,
        };
        toast.error(motivos[data.motivo] || "Não foi possível enviar.");
        carregar();
      }
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(false);
    }
  };

  const handleDescadastrar = async () => {
    if (!novoNumero.trim()) return;
    try {
      await api.post("/sms/opt-outs", { number: novoNumero });
      setNovoNumero("");
      toast.success("Número descadastrado.");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const handleReativar = async numero => {
    try {
      await api.delete(`/sms/opt-outs/${numero}`);
      toast.success("Número reativado.");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  /*
   * As entregas vem do PROVEDOR, nao do CRM: no BYOA nao ha debito local e
   * portanto nao ha linha de envio aqui. A confirmacao de entrega vem da
   * operadora e so o provedor a tem — foi o que encerrou o diagnostico de
   * 25/08, quando tres mensagens "que nao chegaram" estavam Delivered.
   */
  const carregarEntregas = useCallback(async () => {
    try {
      const { data } = await api.get("/sms/integration/sent", {
        params: { dias: 7, limite: 50 },
      });
      setEntregas(data);
    } catch (err) {
      setEntregas({ ok: false, suportado: true, erro: "falha ao consultar" });
    }
  }, []);

  useEffect(() => {
    carregarEntregas();
  }, [carregarEntregas]);

  const handleAlternarEmpresa = async (empresa, campo, valor) => {
    try {
      await api.put(`/sms/admin/companies/${empresa.companyId}`, {
        [campo]: valor,
      });
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Créditos de SMS, histórico de consumo e números que pediram para não receber.">
          SMS
        </Title>
        <MainHeaderButtonsWrapper />
      </MainHeader>

      <div className={classes.area}>
        {/* A conta do proprio cliente vem primeiro: sem ela conectada,
            o resto da tela descreve o caminho de revenda, que a maioria
            das empresas nao usa. */}
        <SmsIntegrationCard />

        {/* Estado do serviço --------------------------------------------- */}
        {!contaPropria && (
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Saldo</div>
              <div className={classes.numero}>{saldo?.balance ?? "—"}</div>
              <Typography variant="caption" color="textSecondary">
                SMS disponíveis
              </Typography>
            </Paper>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Enviados hoje</div>
              <div className={classes.numero}>{saldo?.usedToday ?? "—"}</div>
              <Typography variant="caption" color="textSecondary">
                {saldo?.dailyLimit > 0
                  ? `de ${saldo.dailyLimit} por dia`
                  : "sem limite diário"}
              </Typography>
            </Paper>
          </Grid>
          <Grid item xs={12} sm={4}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Situação</div>
              <div style={{ marginTop: 8 }}>
                {!saldo?.enabled && (
                  <Chip size="small" label="SMS não contratado" />
                )}
                {saldo?.enabled && !saldo?.providerReady && (
                  <Chip
                    size="small"
                    label="Provedor não configurado"
                    color="secondary"
                  />
                )}
                {saldo?.enabled && saldo?.providerReady && (
                  <Chip size="small" label="Ativo" color="primary" />
                )}
              </div>
              <Typography variant="caption" color="textSecondary">
                {saldo?.enabled
                  ? `Provedor: ${saldo?.providerName}`
                  : "Fale com o suporte para contratar"}
              </Typography>
            </Paper>
          </Grid>
        </Grid>
        )}

        {/* Envio avulso ---------------------------------------------------- */}
        {user?.profile === "admin" && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Enviar um SMS</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              Para mandar um SMS único, sem montar campanha.{" "}
              {contaPropria
                ? "Sai pela sua conta no provedor e aparece em Entregas."
                : "Desconta do saldo e aparece no extrato abaixo."}
            </Typography>

            <Grid container spacing={2} alignItems="flex-start">
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  variant="outlined"
                  label="Número"
                  placeholder="5511999999999"
                  value={envioNumero}
                  onChange={e => setEnvioNumero(e.target.value)}
                  disabled={!podeEnviar}
                />
              </Grid>
              <Grid item xs={12} sm={8}>
                <TextField
                  fullWidth
                  size="small"
                  variant="outlined"
                  label="Mensagem"
                  multiline
                  rows={3}
                  value={envioTexto}
                  onChange={e => setEnvioTexto(e.target.value)}
                  disabled={!podeEnviar}
                />
                <SmsSegmentCounter text={envioTexto} />
                <div style={{ marginTop: 8 }}>
                  <Button
                    variant="contained"
                    color="primary"
                    onClick={handleEnviar}
                    disabled={
                      !podeEnviar ||
                      enviando ||
                      !envioNumero.trim() ||
                      !envioTexto.trim()
                    }
                  >
                    {enviando ? "Enviando..." : "Enviar"}
                  </Button>
                  {!podeEnviar && (
                    <Typography
                      variant="caption"
                      color="textSecondary"
                      style={{ marginLeft: 12 }}
                    >
                      {saldo?.enabled
                        ? "Provedor não configurado no servidor."
                        : "SMS não contratado para esta empresa."}
                    </Typography>
                  )}
                </div>
              </Grid>
            </Grid>
          </div>
        )}

        {/* Extrato -------------------------------------------------------- */}
        {!contaPropria && (
        <div className={classes.bloco}>
          <Typography variant="subtitle1" gutterBottom>
            <strong>Extrato</strong>
          </Typography>
          <Paper variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Quando</TableCell>
                  <TableCell>Tipo</TableCell>
                  <TableCell align="right">SMS</TableCell>
                  <TableCell align="right">Saldo depois</TableCell>
                  <TableCell>Descrição</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {carregando && <TableRowSkeleton columns={5} />}
                {!carregando && extrato.length === 0 && (
                  <EmptyState
                    colSpan={5}
                    title="Nenhum movimento ainda"
                    description="Assim que houver crédito ou envio, o histórico aparece aqui."
                  />
                )}
                {extrato.map(linha => (
                  <TableRow key={linha.id}>
                    <TableCell>{formatarData(linha.createdAt)}</TableCell>
                    <TableCell>{ROTULO_TIPO[linha.type] || linha.type}</TableCell>
                    <TableCell align="right">
                      {linha.type === "debit" ? "-" : "+"}
                      {linha.segments}
                    </TableCell>
                    <TableCell align="right">{linha.balanceAfter}</TableCell>
                    <TableCell>{linha.description}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        </div>
        )}

        {/* Descadastros --------------------------------------------------- */}
        {user?.profile === "admin" && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Não receber SMS</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              Estes números são pulados em toda campanha. Quem pede para sair
              precisa parar de receber — é exigência da Anatel e da LGPD.
            </Typography>

            <div className={classes.linhaForm}>
              <TextField
                size="small"
                variant="outlined"
                label="Número"
                placeholder="5511999999999"
                value={novoNumero}
                onChange={e => setNovoNumero(e.target.value)}
              />
              <Button
                variant="outlined"
                color="primary"
                onClick={handleDescadastrar}
              >
                Descadastrar
              </Button>
            </div>

            <Paper variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Número</TableCell>
                    <TableCell>Origem</TableCell>
                    <TableCell>Desde</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {!carregando && descadastros.length === 0 && (
                    <EmptyState
                      colSpan={4}
                      title="Nenhum número descadastrado"
                      description="Quem pedir para sair da lista aparece aqui."
                    />
                  )}
                  {descadastros.map(d => (
                    <TableRow key={d.id}>
                      <TableCell>{d.number}</TableCell>
                      <TableCell>{d.source}</TableCell>
                      <TableCell>{formatarData(d.createdAt)}</TableCell>
                      <TableCell align="right">
                        <Tooltip title="Voltar a permitir SMS para este número">
                          <IconButton
                            size="small"
                            aria-label="Reativar número"
                            onClick={() => handleReativar(d.number)}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </div>
        )}

        {/* O que saiu, com o status de entrega ---------------------------- */}
        {entregas?.suportado && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Entregas</strong>
            </Typography>

            {/*
              São DUAS fontes, e dizer qual é muda o que a ausência de uma
              linha significa. No relatório do provedor aparece TAMBÉM o que
              foi mandado fora do CRM; na nossa tabela, só o que saiu daqui —
              e concluir "o provedor não registrou" de um envio feito pelo
              painel dele mandaria a investigação para o lugar errado.
            */}
            <Typography variant="body2" color="textSecondary" gutterBottom>
              {entregas.fonte === "crm"
                ? `O que o CRM enviou nos últimos 7 dias. O status chega por webhook do provedor, e vem da operadora — enquanto o endereço não estiver configurado no painel dele, as linhas ficam sem status.`
                : `O que a sua conta no provedor registrou nos últimos 7 dias. O status vem da operadora — o CRM não tem como saber se a mensagem chegou ao aparelho.`}
            </Typography>

            <Paper variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Quando</TableCell>
                    <TableCell>Para</TableCell>
                    <TableCell>Mensagem</TableCell>
                    {/* A coluna muda de pergunta com a fonte: o relatório do
                        provedor sabe a rota, a nossa tabela sabe o que no CRM
                        causou o envio. */}
                    <TableCell>
                      {entregas.fonte === "crm" ? "Origem" : "Rota"}
                    </TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {!entregas.ok && (
                    <EmptyState
                      colSpan={5}
                      title="Não foi possível consultar"
                      description={entregas.erro || "O provedor não respondeu."}
                    />
                  )}
                  {entregas.ok && (entregas.mensagens || []).length === 0 && (
                    <EmptyState
                      colSpan={5}
                      title="Nenhum envio nos últimos 7 dias"
                      description="Mensagens enviadas pela sua conta aparecem aqui."
                    />
                  )}
                  {(entregas.mensagens || []).map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        {m.enviadaEm || m.criadaEm
                          ? formatarData(m.enviadaEm || m.criadaEm)
                          : "—"}
                      </TableCell>
                      <TableCell>{m.para}</TableCell>
                      <TableCell>
                        {String(m.texto || "").slice(0, 40)}
                        {/* A resposta do destinatário (webhook tipo 3000).
                            Ela não vira mensagem de ticket: SMS não é canal
                            do CRM, e responder exigiria outro SMS, sem
                            histórico. Guardá-la é o que a impede de sumir. */}
                        {m.resposta && (
                          <div className={classes.resposta}>
                            respondeu: {String(m.resposta).slice(0, 60)}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>{m.rota || m.origem || "—"}</TableCell>
                      <TableCell>
                        {/* O status cru do provedor, com o detalhe na dica:
                            traduzir "Delivered" para uma palavra nossa criaria
                            um segundo vocabulário para a mesma coisa, e o
                            painel deles diria outra.

                            Quem decide a COR é o servidor (`resultado`), e não
                            uma regex aqui: "Não entregue" contém "entregue" e
                            "Undelivered" contém "deliver" — a régua que morava
                            nesta tela pintava as duas de verde. */}
                        <Tooltip title={m.statusDetalhe || ""}>
                          <span
                            className={
                              m.resultado === "entregue"
                                ? classes.entregue
                                : m.resultado === "falhou"
                                ? classes.recusado
                                : undefined
                            }
                          >
                            {m.status || "—"}
                          </span>
                        </Tooltip>

                        {/* Sem isto, "Aceito pelo provedor" se lê como um
                            status que parou de avançar — quando o que houve
                            foi o webhook nunca ter sido configurado. */}
                        {entregas.fonte === "crm" && m.temStatus === false && (
                          <div className={classes.semStatus}>
                            aguardando o provedor
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </div>
        )}

        {/* Painel da Destaque-se ------------------------------------------ */}
        {isSuper && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Empresas</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              Cada empresa conecta a própria conta no provedor e paga direto a
              ele — a Destaque-se não libera crédito nem intermedia pagamento.
              Os números abaixo são do caminho antigo de revenda, que não tem
              mais como ser abastecido.
            </Typography>

            <Paper variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Empresa</TableCell>
                    <TableCell align="right">Saldo</TableCell>
                    <TableCell align="right">Hoje</TableCell>
                    <TableCell align="right">Teto/dia</TableCell>
                    <TableCell align="center">Ativo</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {!carregando && empresas.length === 0 && (
                    <EmptyState
                      colSpan={5}
                      title="Nenhuma empresa com SMS"
                      description="A empresa aparece aqui quando conecta a própria conta no provedor."
                    />
                  )}
                  {empresas.map(e => (
                    <TableRow key={e.companyId}>
                      <TableCell>
                        {e.companyName || `Empresa ${e.companyId}`}
                      </TableCell>
                      <TableCell align="right">{e.balance}</TableCell>
                      <TableCell align="right">{e.usedToday}</TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          type="number"
                          defaultValue={e.dailyLimit}
                          style={{ width: 90 }}
                          onBlur={ev =>
                            Number(ev.target.value) !== e.dailyLimit &&
                            handleAlternarEmpresa(
                              e,
                              "dailyLimit",
                              Number(ev.target.value)
                            )
                          }
                        />
                      </TableCell>
                      <TableCell align="center">
                        <Switch
                          size="small"
                          checked={Boolean(e.enabled)}
                          onChange={ev =>
                            handleAlternarEmpresa(e, "enabled", ev.target.checked)
                          }
                          inputProps={{ "aria-label": "Ativar SMS da empresa" }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Paper>
          </div>
        )}
      </div>

    </MainContainer>
  );
};

export default Sms;
