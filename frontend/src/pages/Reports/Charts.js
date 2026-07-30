import React from "react";

import Grid from "@material-ui/core/Grid";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import { makeStyles, useTheme } from "@material-ui/core/styles";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  Cell,
} from "recharts";

import tagTones from "../../helpers/tagTones";
import { formatDuration } from "../../helpers/reports";

const ACCENT = "#682EE3";
// Cinza neutro para a série humana: é a minoria e não deve competir com o
// acento. Nada de inventar um segundo matiz que a marca não tem.
const HUMAN = "#8A8A8A";

const TAG_LIMIT = 10;

const useStyles = makeStyles((theme) => ({
  paper: {
    padding: theme.spacing(2),
    height: "100%",
    borderRadius: 14,
    border:
      theme.palette.type === "dark" ? "1px solid #333" : "1px solid #E5E2DA",
    backgroundColor: theme.palette.type === "dark" ? "#2A2A3A" : "#FFFFFF",
  },
  title: {
    fontSize: "0.9375rem",
    fontWeight: 700,
    letterSpacing: "-0.01em",
    color: theme.palette.type === "light" ? "#1A1A1A" : "#F3F3F3",
  },
  subtitle: {
    fontSize: "0.75rem",
    lineHeight: 1.4,
    marginTop: 2,
    marginBottom: theme.spacing(1.5),
    color: theme.palette.type === "light" ? "#6B6B6B" : "#A5A5A5",
  },
  empty: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    height: 240,
    fontSize: "0.8125rem",
    color: theme.palette.type === "light" ? "#8A8A8A" : "#7A7A85",
  },
}));

const shortDate = (value) => {
  if (!value) return "";
  const [, month, day] = String(value).split("-");
  return `${day}/${month}`;
};

const Panel = ({ title, subtitle, empty, children }) => {
  const classes = useStyles();

  return (
    <Paper className={classes.paper} elevation={0}>
      <Typography className={classes.title}>{title}</Typography>
      {subtitle && (
        <Typography className={classes.subtitle}>{subtitle}</Typography>
      )}
      {empty ? (
        <div className={classes.empty}>Sem dados no período filtrado.</div>
      ) : (
        children
      )}
    </Paper>
  );
};

const Charts = ({ charts }) => {
  const theme = useTheme();
  const dark = theme.palette.type === "dark";
  const axis = dark ? "#A5A5A5" : "#6B6B6B";
  const grid = dark ? "#3A3A48" : "#EDEAE3";

  const daily = charts?.daily || [];
  const dailyResponse = (charts?.dailyResponse || []).filter(
    (item) => item.median !== null && item.median !== undefined
  );
  const byTag = charts?.byTag || [];
  const topTags = byTag.slice(0, TAG_LIMIT);
  const byAd = (charts?.byAd || []).slice(0, TAG_LIMIT);

  const tooltipStyle = {
    backgroundColor: dark ? "#2A2A3A" : "#FFFFFF",
    border: `1px solid ${grid}`,
    borderRadius: 10,
    fontSize: "0.8125rem",
  };

  return (
    <Grid container spacing={2} style={{ marginBottom: 16 }}>
      <Grid item xs={12} md={7}>
        <Panel
          title="Atendimentos por dia"
          subtitle="Quem a IA atendeu sozinha e quem chegou a ter um atendente. O critério é o atendente do ticket: sem atendente, contamos como IA."
          empty={!daily.length}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={daily} margin={{ top: 4, right: 8, bottom: 0 }}>
              <CartesianGrid stroke={grid} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={shortDate}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: axis }} />
              <Bar
                dataKey="ai"
                name="IA"
                stackId="a"
                fill={ACCENT}
                radius={[0, 0, 0, 0]}
              />
              <Bar
                dataKey="human"
                name="Humano"
                stackId="a"
                fill={HUMAN}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      <Grid item xs={12} md={5}>
        <Panel
          title="Atendimentos por etiqueta"
          subtitle={
            byTag.length > TAG_LIMIT
              ? `As ${TAG_LIMIT} maiores de ${byTag.length} etiquetas no período.`
              : "Total por etiqueta no período. Um atendimento com duas etiquetas conta nas duas."
          }
          empty={!topTags.length}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={topTags}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
            >
              <CartesianGrid stroke={grid} horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={110}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
              />
              <Bar dataKey="total" name="Atendimentos" radius={[0, 4, 4, 0]}>
                {topTags.map((tag) => (
                  <Cell key={tag.id} fill={tagTones(tag.color).text} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel
          title="Atendimentos por anúncio"
          subtitle="De qual anúncio Click-to-WhatsApp veio cada conversa. A Meta manda essa informação uma única vez, junto da primeira mensagem — conversas anteriores a 30/07/2026 não têm origem registrada."
          empty={!byAd.length}
        >
          <ResponsiveContainer width="100%" height={Math.max(160, byAd.length * 42)}>
            <BarChart
              data={byAd}
              layout="vertical"
              margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
            >
              <CartesianGrid stroke={grid} horizontal={false} />
              <XAxis
                type="number"
                allowDecimals={false}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <YAxis
                type="category"
                dataKey="title"
                width={220}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
                formatter={(value, name, item) => [
                  `${value} atendimento${value === 1 ? "" : "s"}`,
                  item?.payload?.type === "post" ? "Publicação" : "Anúncio"
                ]}
              />
              <Bar
                dataKey="total"
                name="Atendimentos"
                fill={ACCENT}
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel
          title="Tempo até a 1ª resposta, por dia"
          subtitle="Mediana do tempo entre a mensagem do cliente e a primeira resposta enviada. Escala logarítmica — os valores vão de segundos a horas, e numa escala linear um dia ruim achataria todo o resto. Passe o mouse para ver quantos atendimentos entraram em cada ponto."
          empty={!dailyResponse.length}
        >
          <ResponsiveContainer width="100%" height={240}>
            <LineChart
              data={dailyResponse}
              margin={{ top: 4, right: 16, bottom: 0 }}
            >
              <CartesianGrid stroke={grid} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <YAxis
                scale="log"
                domain={["auto", "auto"]}
                allowDataOverflow={false}
                tickFormatter={(value) => formatDuration(value)}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
                width={70}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={shortDate}
                formatter={(value, name, item) => [
                  `${formatDuration(value)} (${item?.payload?.sample} atendimento${
                    item?.payload?.sample === 1 ? "" : "s"
                  })`,
                  "Mediana",
                ]}
              />
              <Line
                type="monotone"
                dataKey="median"
                name="Mediana"
                stroke={ACCENT}
                strokeWidth={2}
                dot={{ r: 3, fill: ACCENT }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>
    </Grid>
  );
};

export default Charts;
