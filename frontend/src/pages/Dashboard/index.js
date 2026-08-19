import React, { useContext, useState, useEffect } from "react";

import Paper from "@material-ui/core/Paper";
import Container from "@material-ui/core/Container";
import Grid from "@material-ui/core/Grid";
import MenuItem from "@material-ui/core/MenuItem";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import TextField from "@material-ui/core/TextField";
import FormHelperText from "@material-ui/core/FormHelperText";
import Typography from "@material-ui/core/Typography";

import CallIcon from "@material-ui/icons/Call";
import GroupAddIcon from "@material-ui/icons/GroupAdd";
import HourglassEmptyIcon from "@material-ui/icons/HourglassEmpty";
import CheckCircleIcon from "@material-ui/icons/CheckCircle";
import AccessAlarmIcon from '@material-ui/icons/AccessAlarm';
import TimerIcon from '@material-ui/icons/Timer';

import { makeStyles, useTheme } from "@material-ui/core/styles";
import { grey, blue } from "@material-ui/core/colors";
import { toast } from "react-toastify";

import ButtonWithSpinner from "../../components/ButtonWithSpinner";

import TableAttendantsStatus from "../../components/Dashboard/TableAttendantsStatus";
import { isArray } from "lodash";

import useDashboard from "../../hooks/useDashboard";
import useContacts from "../../hooks/useContacts";
import { ChatsUser } from "./ChartsUser"

import { isEmpty } from "lodash";
import moment from "moment";
import { ChartsDate } from "./ChartsDate";
import { i18n } from "../../translate/i18n";
import { formatDuration } from "../../helpers/reports";

const useStyles = makeStyles((theme) => ({
  // Removidas 15 classes mortas — card1..card9 (fundo roxo, texto #eee) viviam
  // num bloco comentado, e container/fixedHeightPaper estavam declarados duas
  // vezes, com a primeira definicao silenciosamente descartada pelo objeto.
  container: {
    paddingTop: theme.spacing(4),
    paddingBottom: theme.spacing(4),
  },
  alignRight: {
    textAlign: "right",
  },
  fullWidth: {
    width: "100%",
  },
  selectContainer: {
    width: "100%",
    textAlign: "left",
  },
  fixedHeightPaper2: {
    padding: theme.spacing(2),
    display: "flex",
    overflow: "auto",
    flexDirection: "column",
    borderRadius: 14,
    border: `1px solid ${theme.palette.borda}`,
  },
  metricPaper: {
    padding: theme.spacing(2.5),
    display: "flex",
    alignItems: "center",
    height: "100%",
    borderRadius: 14,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
    boxShadow: theme.palette.type === "dark" ? "none" : "0 1px 4px rgba(0,0,0,0.04)",
    transition: "border-color 0.15s ease",
    "&:hover": {
      borderColor: "#C9BEF2",
    },
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: 14,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
    marginRight: 16,
  },
  metricLabel: {
    fontSize: 13,
    fontWeight: 600,
    color: theme.palette.type === "dark" ? theme.palette.tintaSuave : "#6B6B72",
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 28,
    fontWeight: 700,
    lineHeight: 1.1,
    color: theme.palette.type === "dark" ? theme.palette.tinta : "#2A2A33",
  },
  metricHint: {
    fontSize: 11,
    marginTop: 3,
    color: theme.palette.type === "dark" ? theme.palette.tintaFraca : "#8A8A8A",
  },
}));

const Dashboard = () => {
  const classes = useStyles();
  const theme = useTheme();
  const [counters, setCounters] = useState({});
  const [attendants, setAttendants] = useState([]);
  const [period, setPeriod] = useState(0);
  const [filterType, setFilterType] = useState(1);
  const [dateFrom, setDateFrom] = useState(moment("1", "D").format("YYYY-MM-DD"));
  const [dateTo, setDateTo] = useState(moment().format("YYYY-MM-DD"));
  const [loading, setLoading] = useState(false);
  const { find } = useDashboard();

  useEffect(() => {
    async function firstLoad() {
      await fetchData();
    }
    setTimeout(() => {
      firstLoad();
    }, 1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
    async function handleChangePeriod(value) {
    setPeriod(value);
  }

  async function handleChangeFilterType(value) {
    setFilterType(value);
    if (value === 1) {
      setPeriod(0);
    } else {
      setDateFrom("");
      setDateTo("");
    }
  }

  async function fetchData() {
    setLoading(true);

    let params = {};

    if (period > 0) {
      params = {
        days: period,
      };
    }

    if (!isEmpty(dateFrom) && moment(dateFrom).isValid()) {
      params = {
        ...params,
        date_from: moment(dateFrom).format("YYYY-MM-DD"),
      };
    }

    if (!isEmpty(dateTo) && moment(dateTo).isValid()) {
      params = {
        ...params,
        date_to: moment(dateTo).format("YYYY-MM-DD"),
      };
    }

    if (Object.keys(params).length === 0) {
      toast.error(i18n.t("dashboard.toasts.selectFilterError"));
      setLoading(false);
      return;
    }

    const data = await find(params);

    setCounters(data.counters);
    if (isArray(data.attendants)) {
      setAttendants(data.attendants);
    } else {
      setAttendants([]);
    }

    setLoading(false);
  }

  // `formatTime` saiu daqui: fazia moment().add(minutes) e, com `minutes`
  // nulo, devolvia "00h 00m" — um zero inventado onde não havia dado. Quem
  // formata agora é `helpers/reports.formatDuration`, compartilhado com a tela
  // de Relatórios, que devolve travessão quando não há o que mostrar.

  const MetricCard = ({ label, value, hint, icon, color }) => (
    <Grid item xs={12} sm={6} md={4}>
      <Paper className={classes.metricPaper} elevation={0}>
        <div className={classes.iconBadge} style={{ backgroundColor: `${color}1A` }}>
          {React.cloneElement(icon, { style: { fontSize: 30, color } })}
        </div>
        <div>
          <Typography className={classes.metricLabel}>{label}</Typography>
          <Typography className={classes.metricValue}>{value}</Typography>
          {hint && (
            <Typography className={classes.metricHint}>{hint}</Typography>
          )}
        </div>
      </Paper>
    </Grid>
  );

  // A amostra fica ao lado do número: uma mediana sobre 5 atendimentos e uma
  // sobre 254 não valem a mesma coisa, e sem isso as duas parecem iguais.
  const sampleHint = (count) =>
    count
      ? `${i18n.t("dashboard.counters.median")}, ${i18n.t(
          "dashboard.counters.sample",
          // `n` e não `count`: no i18next, `count` liga a máquina de plural e
          // faz a chave procurar variantes que não existem aqui.
          { n: count }
        )}`
      : i18n.t("dashboard.counters.noSample");

    const GetContacts = (all) => {
    let props = {};
    if (all) {
      props = {};
    }
    const { count } = useContacts(props);
    return count;
  };
  
    function renderFilters() {
    if (filterType === 1) {
      return (
        <>
          <Grid item xs={12} sm={6} md={4}>
            <TextField
              label={i18n.t("dashboard.filters.initialDate")}
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className={classes.fullWidth}
              InputLabelProps={{
                shrink: true,
              }}
            />
          </Grid>
          <Grid item xs={12} sm={6} md={4}>
            <TextField
              label={i18n.t("dashboard.filters.finalDate")}
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className={classes.fullWidth}
              InputLabelProps={{
                shrink: true,
              }}
            />
          </Grid>
        </>
      );
    } else {
      return (
        <Grid item xs={12} sm={6} md={4}>
          <FormControl className={classes.selectContainer}>
            <InputLabel id="period-selector-label">
              {i18n.t("dashboard.periodSelect.title")}
            </InputLabel>
            <Select
              labelId="period-selector-label"
              id="period-selector"
              value={period}
              onChange={(e) => handleChangePeriod(e.target.value)}
            >
              <MenuItem value={0}>{i18n.t("dashboard.periodSelect.options.none")}</MenuItem>
              <MenuItem value={3}>{i18n.t("dashboard.periodSelect.options.last3")}</MenuItem>
              <MenuItem value={7}>{i18n.t("dashboard.periodSelect.options.last7")}</MenuItem>
              <MenuItem value={15}>{i18n.t("dashboard.periodSelect.options.last15")}</MenuItem>
              <MenuItem value={30}>{i18n.t("dashboard.periodSelect.options.last30")}</MenuItem>
              <MenuItem value={60}>{i18n.t("dashboard.periodSelect.options.last60")}</MenuItem>
              <MenuItem value={90}>{i18n.t("dashboard.periodSelect.options.last90")}</MenuItem>
            </Select>
            <FormHelperText>{i18n.t("dashboard.periodSelect.helper")}</FormHelperText>
          </FormControl>
        </Grid>
      );
    }
  }

  return (
    <div>
      <Container maxWidth="lg" className={classes.container}>
        <Grid container spacing={3} justifyContent="flex-end">
		

          {/* EQUIPE — atendimentos que uma pessoa assumiu (status open) */}
          <MetricCard
            label={i18n.t("dashboard.counters.inTalk")}
            value={counters.supportHappening}
            icon={<CallIcon />}
            color={theme.palette.primary.main}
          />

          {/* FIXIA — atendimentos com o agente de IA (status pending) */}
          <MetricCard
            label={i18n.t("dashboard.counters.waiting")}
            value={counters.supportPending}
            icon={<HourglassEmptyIcon />}
            color={theme.palette.primary.main}
          />

          {/* ATENDENTES ATIVOS */}
			  {/*<Grid item xs={12} sm={6} md={4}>
            <Paper
              className={classes.card6}
              style={{ overflow: "hidden" }}
              elevation={6}
            >
              <Grid container spacing={3}>
                <Grid item xs={8}>
                  <Typography
                    component="h3"
                    variant="h6"
                    paragraph
                  >
                    Conversas Ativas
                  </Typography>
                  <Grid item>
                    <Typography
                      component="h1"
                      variant="h4"
                    >
                      {GetUsers()}
                      <span
                        style={{ color: "#805753" }}
                      >
                        /{attendants.length}
                      </span>
                    </Typography>
                  </Grid>
                </Grid>
                <Grid item xs={4}>
                  <RecordVoiceOverIcon
                    style={{
                      fontSize: 100,
                      color: "#805753",
                    }}
                  />
                </Grid>
              </Grid>
            </Paper>
</Grid>*/}

          {/* FINALIZADOS */}
          <MetricCard
            label={i18n.t("dashboard.counters.finished")}
            value={counters.supportFinished}
            icon={<CheckCircleIcon />}
            color={theme.palette.primary.main}
          />

          {/* NOVOS CONTATOS */}
          <MetricCard
            label={i18n.t("dashboard.counters.newContacts")}
            value={GetContacts(true)}
            icon={<GroupAddIcon />}
            color={theme.palette.primary.main}
          />

          
          {/* TEMPO ATE A 1a RESPOSTA
              Substituiu "T.M. de Conversa" e "T.M. de Espera", que vinham do
              TicketTraking. Nesta operação quem atende é um agente de IA: o
              ticket vira "open" sem atendente e quase nunca é fechado, então o
              traking fica vazio e os dois cartões mostravam "00h 00m". Agora a
              conta é feita sobre as mensagens — ver messageTimes.ts no backend. */}
          <MetricCard
            label={i18n.t("dashboard.counters.firstResponse")}
            value={formatDuration(counters.firstResponseMedian)}
            hint={sampleHint(counters.firstResponseSample)}
            icon={<TimerIcon />}
            color={theme.palette.primary.main}
          />

          {/* TEMPO ATE O ENCERRAMENTO */}
          <MetricCard
            label={i18n.t("dashboard.counters.resolution")}
            value={formatDuration(counters.resolutionMedian)}
            hint={sampleHint(counters.resolutionSample)}
            icon={<AccessAlarmIcon />}
            color={theme.palette.primary.main}
          />
		  
		  {/* FILTROS */}
          <Grid item xs={12} sm={6} md={4}>
            <FormControl className={classes.selectContainer}>
              <InputLabel id="period-selector-label">{i18n.t("dashboard.filters.filterType.title")}</InputLabel>
              <Select
                labelId="period-selector-label"
                value={filterType}
                onChange={(e) => handleChangeFilterType(e.target.value)}
              >
                <MenuItem value={1}>{i18n.t("dashboard.filters.filterType.options.perDate")}</MenuItem>
                <MenuItem value={2}>{i18n.t("dashboard.filters.filterType.options.perPeriod")}</MenuItem>
              </Select>
              <FormHelperText>
                {i18n.t("dashboard.filters.filterType.helper")}
              </FormHelperText>
            </FormControl>
          </Grid>

          {renderFilters()}

          {/* BOTAO FILTRAR */}
          <Grid item xs={12} className={classes.alignRight}>
            <ButtonWithSpinner
              loading={loading}
              onClick={() => fetchData()}
              variant="contained"
              color="primary"
            >
              {i18n.t("dashboard.buttons.filter")}
            </ButtonWithSpinner>
          </Grid>

          {/* USUARIOS ONLINE */}
          <Grid item xs={12}>
            {attendants.length ? (
              <TableAttendantsStatus
                attendants={attendants}
                loading={loading}
              />
            ) : null}
          </Grid>

          {/* TOTAL DE ATENDIMENTOS POR USUARIO */}
          <Grid item xs={12}>
            <Paper className={classes.fixedHeightPaper2}>
              <ChatsUser />
            </Paper>
          </Grid>

          {/* TOTAL DE ATENDIMENTOS */}
          <Grid item xs={12}>
            <Paper className={classes.fixedHeightPaper2}>
              <ChartsDate />
            </Paper>
          </Grid>

        </Grid>
      </Container >
    </div >
  );
};

export default Dashboard;
