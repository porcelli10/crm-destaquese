import React from "react";

import Grid from "@material-ui/core/Grid";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import { makeStyles, useTheme } from "@material-ui/core/styles";

import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import HourglassEmptyOutlined from "@material-ui/icons/HourglassEmptyOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import MemoryOutlinedIcon from "@material-ui/icons/MemoryOutlined";
import TrendingUpOutlinedIcon from "@material-ui/icons/TrendingUpOutlined";
import PersonOutlineOutlinedIcon from "@material-ui/icons/PersonOutlineOutlined";
import TimerOutlinedIcon from "@material-ui/icons/TimerOutlined";
import DoneAllOutlinedIcon from "@material-ui/icons/DoneAllOutlined";

import { formatDuration } from "../../helpers/reports";

// O acento do modo escuro é o mesmo roxo clareado da primária do tema: o
// `#682EE3` sobre o painel escuro dá 2,5:1 e o ícone praticamente sumia.
const acento = (theme) =>
  theme.palette.type === "dark" ? theme.palette.primary.main : "#682EE3";

const useStyles = makeStyles((theme) => ({
  paper: {
    padding: theme.spacing(2),
    display: "flex",
    alignItems: "center",
    height: "100%",
    borderRadius: 14,
    border:
      `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 12,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginRight: theme.spacing(1.5),
    backgroundColor: theme.palette.marcaSuave,
  },
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: theme.palette.type === "dark" ? theme.palette.tintaSuave : "#6B6B72",
    marginBottom: 2,
  },
  value: {
    fontSize: 23,
    fontWeight: 700,
    lineHeight: 1.1,
    color: theme.palette.tinta,
  },
  // A amostra fica ao lado do número de propósito: uma mediana sobre 5 casos e
  // uma sobre 254 não valem a mesma coisa, e sem isso as duas parecem iguais.
  hint: {
    fontSize: 11,
    marginTop: 2,
    color: theme.palette.type === "dark" ? theme.palette.tintaFraca : "#8A8A8A",
  },
}));

const Card = ({ label, value, hint, icon, md }) => {
  const classes = useStyles();
  const theme = useTheme();

  return (
    <Grid item xs={12} sm={6} md={md}>
      <Paper className={classes.paper} elevation={0}>
        <span className={classes.iconBadge} aria-hidden="true">
          {React.cloneElement(icon, { style: { fontSize: 23, color: acento(theme) } })}
        </span>
        <div>
          <Typography className={classes.label}>{label}</Typography>
          <Typography className={classes.value}>{value}</Typography>
          {hint && <Typography className={classes.hint}>{hint}</Typography>}
        </div>
      </Paper>
    </Grid>
  );
};

const sample = (n) =>
  n ? `sobre ${n} atendimento${n === 1 ? "" : "s"}` : "sem dado no período";

const share = (part, total) =>
  total ? `${Math.round((part / total) * 100)}% do total` : null;

const Summary = ({ summary }) => {
  const data = summary || {};
  const total = data.total || 0;

  return (
    <Grid container spacing={2} style={{ marginBottom: 16 }}>
      <Card
        md={3}
        label="Atendimentos"
        value={total}
        hint={`${data.contacts ?? 0} contatos`}
        icon={<ForumOutlinedIcon />}
      />
      <Card
        md={3}
        label="Só a IA atendeu"
        value={data.aiHandled ?? 0}
        hint={share(data.aiHandled || 0, total)}
        icon={<MemoryOutlinedIcon />}
      />
      <Card
        md={3}
        label="Passou por atendente"
        value={data.humanHandled ?? 0}
        hint={share(data.humanHandled || 0, total)}
        icon={<PersonOutlineOutlinedIcon />}
      />
      <Card
        md={3}
        label="Vieram de anúncio"
        value={data.fromAds ?? 0}
        hint={
          data.fromAds
            ? share(data.fromAds || 0, total)
            : "nenhum Click-to-WhatsApp no período"
        }
        icon={<TrendingUpOutlinedIcon />}
      />

      <Card
        md={3}
        label="Aguardando"
        value={data.pending ?? 0}
        hint={`${data.open ?? 0} em atendimento`}
        icon={<HourglassEmptyOutlined />}
      />
      <Card
        md={3}
        label="Tempo até a 1ª resposta"
        value={formatDuration(data.firstResponseMedian)}
        hint={`mediana, ${sample(data.firstResponseSample)}`}
        icon={<TimerOutlinedIcon />}
      />
      <Card
        md={3}
        label="Tempo até o encerramento"
        value={formatDuration(data.resolutionMedian)}
        hint={`mediana, ${sample(data.resolutionSample)}`}
        icon={<DoneAllOutlinedIcon />}
      />
      <Card
        md={3}
        label="Finalizados"
        value={data.closed ?? 0}
        hint={share(data.closed || 0, total)}
        icon={<CheckCircleOutlineIcon />}
      />
    </Grid>
  );
};

export default Summary;
