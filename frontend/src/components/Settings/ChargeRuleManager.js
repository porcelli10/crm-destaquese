import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import Divider from "@material-ui/core/Divider";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import DeleteOutlineOutlinedIcon from "@material-ui/icons/DeleteOutlineOutlined";
import AddOutlinedIcon from "@material-ui/icons/AddOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

const useStyles = makeStyles((theme) => ({
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  /* Fundo claro fixo, então a tinta também é fixa — ver EmailIntegrationCard. */
  aviso: {
    background: "#FFF4E5",
    color: "#1A1A1A",
    border: "1px solid #FFD9A0",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    lineHeight: 1.6,
    marginBottom: theme.spacing(2),
  },
  resultado: {
    background: "#EAE8E3",
    color: "#1A1A1A",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    lineHeight: 1.6,
    marginBottom: theme.spacing(2),
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    flexWrap: "wrap",
  },
  dias: { width: 80 },
  direcao: { minWidth: 180 },
  divisor: { margin: theme.spacing(3, 0, 2) },
  ajustes: {
    display: "flex",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    marginTop: theme.spacing(2),
  },
}));

/**
 * O prazo é UM inteiro com sinal no banco e DOIS controles na tela.
 *
 * ## Por que deixou de ser um campo de número só
 *
 * O campo com sinal é o desenho certo para o banco — `antes` + `3` permitiria
 * gravar "antes, -3", uma contradição que alguém teria de interpretar. Mas na
 * TELA ele não sobreviveu ao primeiro uso real: em 2026-08-31, horas depois do
 * deploy, a primeira etapa criada em produção chamava-se **"Lembrete 3dias
 * antes"** e tinha `offsetDays = 1` — ou seja, um dia DEPOIS do vencimento. O
 * nome e o valor diziam coisas opostas.
 *
 * A dica embaixo do campo já traduzia o número ("1 dia(s) DEPOIS de vencer") e
 * mesmo assim passou: ninguém lê a legenda enquanto digita um número.
 *
 * Agora a direção é uma escolha explícita e o número é sempre positivo, então a
 * contradição não tem como ser digitada. O banco continua recebendo o inteiro
 * com sinal — quem compõe é a tela.
 */
const DIRECOES = [
  { valor: "antes", rotulo: "antes de vencer" },
  { valor: "dia", rotulo: "no dia do vencimento" },
  { valor: "depois", rotulo: "depois de vencer" },
];

/** `-3` → `{ direcao: "antes", dias: 3 }` */
const partesDoPrazo = (offsetDays) => {
  const n = Number(offsetDays) || 0;
  if (n === 0) return { direcao: "dia", dias: 0 };
  return { direcao: n < 0 ? "antes" : "depois", dias: Math.abs(n) };
};

/** `{ direcao: "antes", dias: 3 }` → `-3` */
const prazoComSinal = (direcao, dias) => {
  const n = Math.abs(Number(dias) || 0);
  if (direcao === "dia") return 0;
  return direcao === "antes" ? -n : n;
};

/** A frase de conferência, que continua ao lado — agora concordando sempre. */
const comoSeLe = (dias) => {
  const n = Number(dias);
  if (!Number.isFinite(n)) return "";
  if (n === 0) return "no dia do vencimento";
  if (n < 0) return `${Math.abs(n)} dia(s) ANTES de vencer`;
  return `${n} dia(s) DEPOIS de vencer`;
};

const MOTIVO_PULADO = {
  sem_contato: "sem cliente vinculado",
  ja_pago: "já pago",
  sem_vencimento: "sem vencimento",
  nao_e_receita: "não é conta a receber",
  atraso_demais: "vencido há tempo demais",
  cobrado_ha_pouco: "já cobrado nas últimas 24h",
  nenhuma_etapa: "nenhuma etapa se aplica hoje",
};

const ETAPA_NOVA = {
  name: "",
  offsetDays: 0,
  active: true,
  channels: { email: true, whatsapp: false, sms: false },
  cascade: true,
  message: "",
  templateName: "",
};

/**
 * A régua de cobrança automática.
 *
 * A tela grava a lista INTEIRA de uma vez (o servidor apaga e recria numa
 * transação), então o estado local é a verdade até alguém salvar.
 */
const ChargeRuleManager = () => {
  const classes = useStyles();

  const [etapas, setEtapas] = useState([]);
  const [ligada, setLigada] = useState(false);
  const [teto, setTeto] = useState(50);
  const [maxAtraso, setMaxAtraso] = useState(90);
  const [avisos, setAvisos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [simulando, setSimulando] = useState(false);
  const [simulacao, setSimulacao] = useState(null);

  const aplicar = (data) => {
    setEtapas(
      (data.etapas || []).map((e) => ({
        name: e.name || "",
        offsetDays: e.offsetDays,
        active: e.active !== false,
        channels: e.channels || {},
        cascade: e.cascade !== false,
        message: e.message || "",
        templateName: e.templateName || "",
      }))
    );
    setLigada(Boolean(data.ligada));
    setTeto(data.tetoPorRodada ?? 50);
    setMaxAtraso(data.maxDiasDeAtraso ?? 90);
    setAvisos(data.avisos || []);
  };

  useEffect(() => {
    const buscar = async () => {
      try {
        const { data } = await api.get("/finance/charge-rule");
        aplicar(data);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    };

    buscar();
  }, []);

  const mudarEtapa = (i, campo, valor) => {
    setEtapas((atual) =>
      atual.map((e, idx) => (idx === i ? { ...e, [campo]: valor } : e))
    );
    setSimulacao(null);
  };

  const mudarCanal = (i, canal, valor) => {
    setEtapas((atual) =>
      atual.map((e, idx) =>
        idx === i ? { ...e, channels: { ...e.channels, [canal]: valor } } : e
      )
    );
    setSimulacao(null);
  };

  const gravar = async (lista, aviso) => {
    setSalvando(true);

    try {
      const { data } = await api.put("/finance/charge-rule", { etapas: lista });
      aplicar(data);
      toast.success(aviso);
      return true;
    } catch (err) {
      toastError(err);
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const salvar = () => gravar(etapas, "Régua salva.");

  /**
   * Excluir GRAVA na hora.
   *
   * Até 2026-08-31 a lixeira só tirava a linha do estado local, e a exclusão só
   * valia depois de clicar em "Salvar régua". O Fabio relatou exatamente o
   * sintoma disso — "apago e ela volta" —, e ele estava certo: recarregar a
   * tela trazia a etapa de volta, porque nada tinha sido gravado.
   *
   * Um ícone de lixeira que precisa de um segundo clique em outro lugar não é
   * uma lixeira. As demais edições continuam saindo no "Salvar", porque ali a
   * pessoa está escrevendo e ainda pode desistir; excluir é um ato acabado.
   */
  const excluir = async (i) => {
    const etapa = etapas[i];

    if (
      !window.confirm(
        `Excluir a etapa "${etapa?.name || "sem nome"}"? A régua deixa de ` +
          `disparar nesse prazo.`
      )
    ) {
      return;
    }

    const restante = etapas.filter((_, x) => x !== i);

    await gravar(restante, "Etapa excluída.");
  };

  const usarSugerida = async () => {
    try {
      const { data } = await api.post("/finance/charge-rule/apply-suggested");
      aplicar(data.regua);

      /*
       * O relato diz o que aconteceu de VERDADE. Um "aplicada!" depois de não
       * criar nada — porque tudo já existia — leria como sucesso e deixaria a
       * pessoa procurando o que mudou.
       */
      toast.success(
        data.criadas
          ? `${data.criadas} etapa(s) criada(s)` +
              (data.puladas ? `, ${data.puladas} já existia(m)` : "")
          : "Nenhuma etapa nova: os prazos sugeridos já estão na sua régua."
      );
    } catch (err) {
      toastError(err);
    }
  };

  /*
   * A simulação percorre o contas a receber e decide, sem mandar nada e sem
   * gravar disparo. É o que responde "o que acontece se eu ligar isto?" antes
   * de ligar — a alternativa é descobrir a régua errada pelo WhatsApp do
   * cliente, onde não tem desfazer.
   */
  const simular = async () => {
    setSimulando(true);

    try {
      const { data } = await api.post("/finance/charge-rule/simulate");
      setSimulacao(data);
    } catch (err) {
      toastError(err);
    } finally {
      setSimulando(false);
    }
  };

  const alternarLigada = async (valor) => {
    try {
      const { data } = await api.put("/finance/charge-rule/settings", {
        ligada: valor,
      });
      aplicar(data);
      toast.success(
        valor ? "Cobrança automática LIGADA." : "Cobrança automática desligada."
      );
    } catch (err) {
      toastError(err);
    }
  };

  const salvarAjustes = async () => {
    try {
      const { data } = await api.put("/finance/charge-rule/settings", {
        tetoPorRodada: Number(teto),
        maxDiasDeAtraso: Number(maxAtraso),
      });
      aplicar(data);
      toast.success("Ajustes salvos.");
    } catch (err) {
      toastError(err);
    }
  };

  if (carregando) return null;

  return (
    <Box>
      <Typography className={classes.legenda}>
        A régua cobre sozinha as contas a receber em aberto, seguindo as etapas
        abaixo. Cada etapa dispara uma vez por conta: o prazo é contado a partir
        do <strong>vencimento</strong>, e a régua nunca repete uma etapa que já
        saiu nem cobra o que já foi pago.
      </Typography>

      <FormControlLabel
        control={
          <Switch
            color="primary"
            checked={ligada}
            onChange={(e) => alternarLigada(e.target.checked)}
          />
        }
        label={
          ligada
            ? "Cobrança automática LIGADA"
            : "Cobrança automática desligada (nada é enviado)"
        }
      />

      {avisos.map((a) => (
        <div key={a} className={classes.aviso}>
          {a}
        </div>
      ))}

      <Box mt={2}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Etapa</TableCell>
              <TableCell>Quando dispara</TableCell>
              <TableCell>Canais</TableCell>
              <TableCell>Template (WhatsApp)</TableCell>
              <TableCell align="center">Ativa</TableCell>
              <TableCell align="center">Excluir</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {etapas.map((etapa, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <TableRow key={i}>
                <TableCell>
                  <TextField
                    fullWidth
                    variant="outlined"
                    size="small"
                    placeholder="Lembrete 3 dias antes"
                    value={etapa.name}
                    onChange={(e) => mudarEtapa(i, "name", e.target.value)}
                  />
                </TableCell>

                <TableCell>
                  {/*
                    Dois controles, e o número é sempre positivo: a direção é
                    escolhida, não digitada com sinal. Ver o comentário em
                    DIRECOES — o campo com sinal não sobreviveu ao primeiro
                    uso real.
                  */}
                  {(() => {
                    const { direcao, dias } = partesDoPrazo(etapa.offsetDays);

                    return (
                      <Box display="flex" gap={8} alignItems="flex-start">
                        {direcao !== "dia" && (
                          <TextField
                            variant="outlined"
                            size="small"
                            type="number"
                            className={classes.dias}
                            inputProps={{ min: 1 }}
                            value={dias}
                            onChange={(e) =>
                              mudarEtapa(
                                i,
                                "offsetDays",
                                prazoComSinal(direcao, e.target.value)
                              )
                            }
                          />
                        )}

                        <TextField
                          select
                          variant="outlined"
                          size="small"
                          className={classes.direcao}
                          value={direcao}
                          onChange={(e) =>
                            mudarEtapa(
                              i,
                              "offsetDays",
                              prazoComSinal(
                                e.target.value,
                                // Trocar "no dia" para antes/depois sem número
                                // gravaria 0 e a etapa continuaria no dia.
                                dias || 3
                              )
                            )
                          }
                          helperText={comoSeLe(etapa.offsetDays)}
                        >
                          {DIRECOES.map((d) => (
                            <MenuItem key={d.valor} value={d.valor}>
                              {d.rotulo}
                            </MenuItem>
                          ))}
                        </TextField>
                      </Box>
                    );
                  })()}
                </TableCell>

                <TableCell>
                  {["email", "whatsapp", "sms"].map((canal) => (
                    <FormControlLabel
                      key={canal}
                      control={
                        <Checkbox
                          size="small"
                          color="primary"
                          checked={Boolean(etapa.channels?.[canal])}
                          onChange={(e) =>
                            mudarCanal(i, canal, e.target.checked)
                          }
                        />
                      }
                      label={
                        canal === "email"
                          ? "E-mail"
                          : canal === "whatsapp"
                          ? "WhatsApp"
                          : "SMS"
                      }
                    />
                  ))}

                  <Tooltip title="Para no primeiro canal que entregar. Evita pagar WhatsApp e SMS quando o e-mail já chegou — e evita a mesma cobrança chegando em três lugares.">
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          color="primary"
                          checked={etapa.cascade !== false}
                          onChange={(e) =>
                            mudarEtapa(i, "cascade", e.target.checked)
                          }
                        />
                      }
                      label="Parar no primeiro que entregar"
                    />
                  </Tooltip>
                </TableCell>

                <TableCell>
                  <TextField
                    fullWidth
                    variant="outlined"
                    size="small"
                    placeholder="nome_do_template"
                    value={etapa.templateName}
                    onChange={(e) =>
                      mudarEtapa(i, "templateName", e.target.value)
                    }
                    helperText={
                      etapa.channels?.whatsapp && !etapa.templateName
                        ? "Sem template, alcança só quem escreveu nas últimas 24h"
                        : " "
                    }
                  />
                </TableCell>

                <TableCell align="center">
                  <Switch
                    size="small"
                    color="primary"
                    checked={etapa.active !== false}
                    onChange={(e) => mudarEtapa(i, "active", e.target.checked)}
                  />
                </TableCell>

                <TableCell align="center">
                  <Tooltip title="Excluir etapa">
                    <IconButton
                      size="small"
                      aria-label="Excluir etapa"
                      disabled={salvando}
                      onClick={() => excluir(i)}
                    >
                      <DeleteOutlineOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}

            {!etapas.length && (
              <TableRow>
                <TableCell colSpan={6}>
                  <Typography className={classes.legenda}>
                    Nenhuma etapa ainda. Comece pela régua sugerida e ajuste os
                    prazos ao seu negócio.
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Box>

      <div className={classes.acoes}>
        <Button
          variant="outlined"
          color="primary"
          startIcon={<AddOutlinedIcon />}
          onClick={() => setEtapas((atual) => [...atual, { ...ETAPA_NOVA }])}
        >
          Nova etapa
        </Button>

        <Button variant="outlined" color="primary" onClick={usarSugerida}>
          Usar régua sugerida
        </Button>

        <ButtonWithSpinner
          variant="contained"
          color="primary"
          loading={salvando}
          onClick={salvar}
        >
          Salvar régua
        </ButtonWithSpinner>
      </div>

      <Divider className={classes.divisor} />

      <Typography className={classes.legenda}>
        <strong>Antes de ligar</strong> — a simulação percorre suas contas a
        receber e diz quantas seriam cobradas hoje, sem enviar nada.
      </Typography>

      {simulacao && (
        <div className={classes.resultado}>
          <strong>{simulacao.cobrados}</strong> cobrança(s) sairiam agora, de{" "}
          {simulacao.avaliados} conta(s) olhada(s).
          {Object.keys(simulacao.pulados || {}).length > 0 && (
            <>
              <br />
              Ficaram de fora:{" "}
              {Object.entries(simulacao.pulados)
                .map(
                  ([motivo, quantos]) =>
                    `${quantos} ${MOTIVO_PULADO[motivo] || motivo}`
                )
                .join(" · ")}
              .
            </>
          )}
          {simulacao.atingiuTeto && (
            <>
              <br />O teto por rodada foi atingido; o resto sairia nas rodadas
              seguintes.
            </>
          )}
        </div>
      )}

      <ButtonWithSpinner
        variant="outlined"
        color="primary"
        loading={simulando}
        onClick={simular}
      >
        Simular agora
      </ButtonWithSpinner>

      <div className={classes.ajustes}>
        <Tooltip title="Quantas cobranças a régua manda por rodada. Existe para limitar o estrago de uma primeira configuração errada.">
          <TextField
            variant="outlined"
            size="small"
            type="number"
            label="Máximo por rodada"
            value={teto}
            onChange={(e) => setTeto(e.target.value)}
          />
        </Tooltip>

        <Tooltip title="A régua não cobra contas vencidas há mais tempo que isto. Protege o dia em que você liga a régua com títulos antigos na base.">
          <TextField
            variant="outlined"
            size="small"
            type="number"
            label="Não cobrar vencidas há mais de (dias)"
            value={maxAtraso}
            onChange={(e) => setMaxAtraso(e.target.value)}
          />
        </Tooltip>

        <Button variant="outlined" color="primary" onClick={salvarAjustes}>
          Salvar ajustes
        </Button>
      </div>
    </Box>
  );
};

export default ChargeRuleManager;
