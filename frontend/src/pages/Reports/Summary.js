import React from "react";

import Grid from "@material-ui/core/Grid";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import HourglassEmptyOutlined from "@material-ui/icons/HourglassEmptyOutlined";
import CallOutlinedIcon from "@material-ui/icons/CallOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import PeopleOutlineIcon from "@material-ui/icons/PeopleOutline";
import TimerOutlinedIcon from "@material-ui/icons/TimerOutlined";
import AccessAlarmOutlined from "@material-ui/icons/AccessAlarmOutlined";

import { formatDuration } from "../../helpers/reports";

const ACCENT = "#682EE3";

const useStyles = makeStyles((theme) => ({
  // Mesmo cartão do Dashboard: as duas telas mostram o mesmo tipo de número e
  // precisam ler como um sistema só.
  paper: {
    padding: theme.spacing(2),
    display: "flex",
    alignItems: "center",
    height: "100%",
    borderRadius: 14,
    border:
      theme.palette.type === "dark" ? "1px solid #333" : "1px solid #E5E2DA",
    backgroundColor: theme.palette.type === "dark" ? "#2A2A3A" : "#FFFFFF",
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginRight: theme.spacing(1.5),
    backgroundColor: `${ACCENT}1A`,
  },
  label: {
    fontSize: 12,
    fontWeight: 600,
    color: theme.palette.type === "dark" ? "#BBB" : "#6B6B72",
    marginBottom: 2,
  },
  value: {
    fontSize: 24,
    fontWeight: 700,
    lineHeight: 1.1,
    color: theme.palette.type === "dark" ? "#FFF" : "#1A1A1A",
  },
}));

const Card = ({ label, value, icon, md }) => {
  const classes = useStyles();

  return (
    <Grid item xs={12} sm={6} md={md}>
      <Paper className={classes.paper} elevation={0}>
        <span className={classes.iconBadge} aria-hidden="true">
          {React.cloneElement(icon, {
            style: { fontSize: 24, color: ACCENT },
          })}
        </span>
        <div>
          <Typography className={classes.label}>{label}</Typography>
          <Typography className={classes.value}>{value}</Typography>
        </div>
      </Paper>
    </Grid>
  );
};

const Summary = ({ summary }) => {
  const data = summary || {};

  return (
    <Grid container spacing={2} style={{ marginBottom: 16 }}>
      <Card
        md={3}
        label="Atendimentos"
        value={data.total ?? 0}
        icon={<ForumOutlinedIcon />}
      />
      <Card
        md={3}
        label="Aguardando"
        value={data.pending ?? 0}
        icon={<HourglassEmptyOutlined />}
      />
      <Card
        md={3}
        label="Em atendimento"
        value={data.open ?? 0}
        icon={<CallOutlinedIcon />}
      />
      <Card
        md={3}
        label="Finalizados"
        value={data.closed ?? 0}
        icon={<CheckCircleOutlineIcon />}
      />
      <Card
        md={4}
        label="Contatos atendidos"
        value={data.contacts ?? 0}
        icon={<PeopleOutlineIcon />}
      />
      <Card
        md={4}
        label="Tempo médio de espera"
        value={formatDuration(data.avgWaitTime)}
        icon={<TimerOutlinedIcon />}
      />
      <Card
        md={4}
        label="Tempo médio de atendimento"
        value={formatDuration(data.avgSupportTime)}
        icon={<AccessAlarmOutlined />}
      />
    </Grid>
  );
};

export default Summary;
