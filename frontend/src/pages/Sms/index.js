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

/**
 * A conta de SMS da empresa, o envio avulso, os descadastros e as entregas.
 *
 * A conta é sempre do PRÓPRIO cliente: ele contrata, ele paga direto ao
 * provedor, e o CRM só envia.
 *
 * Esta tela já teve duas plateias — a empresa via o próprio saldo em segmentos
 * e o super admin tinha, embaixo, a tabela de todas as empresas para liberar
 * crédito e ligar o SMS de quem contratou. Era a revenda, e ela saiu em
 * 2026-09-02 junto do saldo, do extrato e do painel.
 */
const Sms = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [situacao, setSituacao] = useState(null);
  const [descadastros, setDescadastros] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [entregas, setEntregas] = useState(null);

  const [novoNumero, setNovoNumero] = useState("");
  const [envioNumero, setEnvioNumero] = useState("");
  const [envioTexto, setEnvioTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const s = await api.get("/sms/status");
      setSituacao(s.data);

      // Descadastro é de admin: pedir para um usuário comum daria 403 e um
      // toast de erro numa tela que, para ele, funcionou.
      if (user?.profile === "admin") {
        const o = await api.get("/sms/opt-outs");
        setDescadastros(o.data.optOuts || []);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [user]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  /*
   * Quem responde "esta empresa consegue enviar?" é o SERVIDOR.
   *
   * Calcular na tela faria a regra existir em dois lugares, e no dia em que
   * discordassem o usuário veria o botão travado sem saber por quê.
   */
  const podeEnviar = Boolean(situacao?.podeEnviar);

  /**
   * O backend responde 200 mesmo recusando, com o motivo no corpo — "sem conta
   * conectada", "descadastrado" e "o provedor recusou" precisam virar
   * mensagens diferentes. Um erro genérico faria o usuário tentar de novo sem
   * saber o que corrigir.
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
          }).`
        );
        setEnvioNumero("");
        setEnvioTexto("");
        carregar();
      } else {
        const motivos = {
          numero_invalido: "Número inválido.",
          descadastrado:
            "Este número pediu para não receber SMS. Reative-o na lista abaixo se foi engano.",
          sem_conta:
            "Esta empresa ainda não conectou uma conta de SMS. Configure no cartão acima.",
          // Recusa NOSSA, antes da chamada: o texto passou do teto do
          // provedor. A frase vem pronta do servidor, com o tamanho e o limite
          // dentro — dizer só "muito longo" deixaria a pessoa adivinhando
          // quanto cortar.
          texto_longo: data.detalhe || "A mensagem é longa demais para o provedor.",
          recusado_pelo_provedor: `O provedor recusou: ${data.detalhe || "sem detalhe"}.`,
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

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="A conta da empresa no provedor, envio avulso, entregas e números que pediram para não receber.">
          SMS
        </Title>
        <MainHeaderButtonsWrapper />
      </MainHeader>

      <div className={classes.area}>
        {/* A conta do proprio cliente e o comeco de tudo: sem ela, nada
            sai — o envio avulso e a campanha ficam travados com o motivo
            na tela. */}
        <SmsIntegrationCard />

        {/* Estado do envio ------------------------------------------------ */}
        <Grid container spacing={2}>
          <Grid item xs={12}>
            <Paper className={classes.cartao} variant="outlined">
              <div className={classes.rotulo}>Situação</div>
              <div style={{ marginTop: 8 }}>
                {podeEnviar && (
                  <Chip size="small" label="Pronto para enviar" color="primary" />
                )}
                {!podeEnviar && situacao?.motivoSms === "provedor_de_teste" && (
                  <Chip
                    size="small"
                    label="Provedor de teste — nada é enviado"
                    color="secondary"
                  />
                )}
                {!podeEnviar && situacao?.motivoSms !== "provedor_de_teste" && (
                  <Chip size="small" label="Sem conta conectada" />
                )}
              </div>
              <Typography variant="caption" color="textSecondary">
                {podeEnviar
                  ? `Provedor: ${situacao?.providerName}`
                  : "Conecte a conta da empresa no cartão acima."}
              </Typography>
            </Paper>
          </Grid>
        </Grid>

        {/* Envio avulso ---------------------------------------------------- */}
        {user?.profile === "admin" && (
          <div className={classes.bloco}>
            <Typography variant="subtitle1" gutterBottom>
              <strong>Enviar um SMS</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              Para mandar um SMS único, sem montar campanha. Sai pela conta da
              empresa no provedor e aparece em Entregas.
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
                      {situacao?.motivoSms === "provedor_de_teste"
                        ? "A conta aponta para um provedor que não envia."
                        : "Conecte a conta de SMS da empresa para enviar."}
                    </Typography>
                  )}
                </div>
              </Grid>
            </Grid>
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

      </div>

    </MainContainer>
  );
};

export default Sms;
