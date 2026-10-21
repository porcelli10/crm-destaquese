import React, { useState } from "react";

import Grid from "@material-ui/core/Grid";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import ButtonBase from "@material-ui/core/ButtonBase";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import Chip from "@material-ui/core/Chip";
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
import { ANSWER_CHANNELS, formatDuration } from "../../helpers/reports";
import { rotuloDaPlataforma } from "../../helpers/origemDoLead";
import {
  corDoResultado,
  formatarTaxa,
  rotuloDoResultado,
} from "../../helpers/resultadoDoMotivo";

// Cinza neutro para a série humana: é a minoria e não deve competir com o
// acento. Nada de inventar um segundo matiz que a marca não tem.
const HUMAN = "#8A8A8A";

const TAG_LIMIT = 10;

// Como a tabela de agendamentos agrupa: o par, só o produto ou só a marca.
const AGRUPAR_AGENDAMENTO = [
  { id: "ambos", rotulo: "Produto e marca" },
  { id: "produto", rotulo: "Só produto" },
  { id: "marca", rotulo: "Só marca" },
];

const useStyles = makeStyles((theme) => ({
  paper: {
    padding: theme.spacing(2),
    height: "100%",
    borderRadius: 14,
    border:
      `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
  },
  title: {
    fontSize: "0.9375rem",
    fontWeight: 700,
    letterSpacing: "-0.01em",
    color: theme.palette.tinta,
  },
  subtitle: {
    fontSize: "0.75rem",
    lineHeight: 1.4,
    marginTop: 2,
    marginBottom: theme.spacing(1.5),
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
  },
  empty: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    height: 240,
    fontSize: "0.8125rem",
    color: theme.palette.type === "light" ? "#8A8A8A" : theme.palette.tintaFraca,
  },
}));

const shortDate = (value) => {
  if (!value) return "";
  const [, month, day] = String(value).split("-");
  return `${day}/${month}`;
};

const MESES = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez"
];

/** "2026-08" -> "ago/26". Sem `moment`, como o `shortDate` logo acima. */
const mesCurto = (value) => {
  const [ano, mes] = String(value || "").split("-");
  const i = Number(mes) - 1;
  if (!ano || !MESES[i]) return value || "";
  return `${MESES[i]}/${ano.slice(2)}`;
};

/** "2026-07-21" -> "21/07/2026". */
const dataLonga = (value) => {
  const [ano, mes, dia] = String(value || "").split("-");
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : "";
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

/**
 * Um número que também é botão. `ButtonBase` e não uma `div` com onClick:
 * a tabela é navegável por teclado e um `div` clicável não é alcançável por
 * Tab nem anunciado pelo leitor de tela — a mesma razão do card do Painel.
 */
const NumeroAtalho = ({ valor, cor, titulo, onClick }) => (
  <ButtonBase
    onClick={onClick}
    title={titulo}
    aria-label={titulo}
    style={{
      font: "inherit",
      fontWeight: cor ? 700 : 400,
      color: cor,
      textDecoration: "underline dotted",
      textUnderlineOffset: 3,
      padding: "0 2px",
      borderRadius: 4,
    }}
  >
    {valor}
  </ButtonBase>
);

const Charts = ({ charts, summary, onFiltrarCampanha, onFiltrarPagina }) => {
  /*
   * "Só com fechamento": a tabela de campanhas responde "quais anúncios
   * trouxeram lead que virou cliente?" só quando dá para esconder as que não
   * fecharam nenhum — numa empresa com trinta criativos, a resposta se perde
   * no meio das linhas de taxa 0%. Escolha de tela, não gravada.
   */
  const [soComFechamento, setSoComFechamento] = useState(false);
  // O mesmo `useStyles` do Panel: a tabela de campanhas reusa o tom do
  // subtítulo para o id do anúncio, e uma segunda paleta em mão envelheceria
  // separado do resto da tela.
  const [agruparAgendamento, setAgruparAgendamento] = useState("ambos");
  const classes = useStyles();
  const theme = useTheme();
  const dark = theme.palette.type === "dark";
  // O recharts é SVG solto, fora do makeStyles: as cores têm de vir em mão.
  const axis = dark ? theme.palette.tintaSuave : "#6B6B6B";
  const grid = dark ? theme.palette.bordaForte : "#EDEAE3";
  // No escuro o roxo da marca some contra o painel (2,5:1); o acento passa a
  // ser o mesmo roxo clareado que o tema usa como primária.
  const acento = dark ? theme.palette.primary.main : "#682EE3";

  const monthlyScheduled = charts?.monthlyScheduled || [];
  // A data em que os dois sinais passaram a existir na base. Vem do SERVIDOR
  // para não haver duas versões da mesma verdade — a régua está em
  // `ReportService/agendamento.ts`.
  const dataDeInicio = dataLonga(summary?.scheduledSince) || "o início da coleta";

  /*
   * O QUE foi agendado. O servidor entrega uma linha por (produto, marca);
   * "só produto" e "só marca" são a mesma lista somada de novo aqui — a chave
   * ignora maiúscula e acento, como o agrupamento do servidor.
   *
   * A cobertura vai colada: produto e marca são anotados pelo agente de IA a
   * partir da conversa, e nem todo agendamento tem os dois.
   */
  const agendados = summary?.scheduled ?? 0;
  const agendadosComProduto = summary?.scheduledWithProduct ?? 0;
  const agendadosComMarca = summary?.scheduledWithBrand ?? 0;
  const agendamentosPorEquipamento = (() => {
    const linhas = charts?.scheduledByEquipment || [];
    if (agruparAgendamento === "ambos") return linhas;
    const campo = agruparAgendamento === "produto" ? "product" : "brand";
    const porChave = new Map();
    linhas.forEach((l) => {
      if (!l[campo]) return;
      const chave = String(l[campo])
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      const atual = porChave.get(chave) || { [campo]: l[campo], total: 0 };
      atual.total += l.total;
      porChave.set(chave, atual);
    });
    return [...porChave.values()].sort((a, b) => b.total - a.total);
  })();

  const daily = charts?.daily || [];
  const dailyOrigin = charts?.dailyOrigin || [];
  // Google em tinta e "sem origem" num tom quase do fundo: o que importa ler
  // é a origem, e o volume sem origem só dá a escala do dia.
  const corGoogle = dark ? theme.palette.tinta : "#3A3A42";
  const corSemOrigem = dark ? theme.palette.bordaForte : "#DDD8CE";
  const dailyResponse = (charts?.dailyResponse || []).filter(
    (item) => item.median !== null && item.median !== undefined
  );
  const byTag = charts?.byTag || [];
  const topTags = byTag.slice(0, TAG_LIMIT);
  /*
   * De onde vieram os leads — anúncio da Meta E marcador de texto (Google,
   * site, TikTok) no mesmo gráfico. Quem resolve a precedência é o servidor,
   * que já entrega uma linha por atendimento; aqui é só desenho.
   *
   * O RÓTULO PODE REPETIR na Meta: vários anúncios usam o mesmo texto de
   * criativo, e o agrupamento é pelo id do anúncio (que é o certo — são
   * anúncios diferentes, com verba diferente). Sem desempatar, o gráfico
   * mostraria quatro barras escritas igual e ninguém saberia qual é qual.
   * O sufixo só aparece quando há repetição.
   */
  const byOrigin = (() => {
    const linhas = (charts?.byOrigin || []).slice(0, TAG_LIMIT);
    const vezes = {};
    linhas.forEach((l) => {
      vezes[l.title] = (vezes[l.title] || 0) + 1;
    });
    return linhas.map((l) => ({
      ...l,
      title:
        vezes[l.title] > 1 && l.id
          ? `${l.title} ·${String(l.id).slice(-5)}`
          : l.title,
    }));
  })();
  const byCloseReason = charts?.byCloseReason || [];

  /*
   * Motivo x plataforma, pivotado para o gráfico: uma linha por motivo, uma
   * série por plataforma.
   *
   * O servidor entrega uma linha por (plataforma, motivo) — que é o formato
   * certo para somar e o errado para desenhar. O pivô é feito aqui, e não lá,
   * porque a lista de plataformas é dinâmica: pivotar no SQL exigiria colunas
   * fixas, e o dia em que o TikTok aparecesse ele sumiria do gráfico calado.
   *
   * A ORDEM é pelo total do motivo, decrescente. Ordenar por nome deixaria
   * "Cliente não respondeu" — que é 54% dos casos da Meta — no meio da lista.
   */
  const plataformasComOrigem = (summary?.originOutcome || []).map(
    (o) => o.platform
  );

  const motivoPorOrigem = (() => {
    const linhas = charts?.originCloseReason || [];
    if (!linhas.length) return [];

    const porMotivo = new Map();
    linhas.forEach((l) => {
      // A chave é o VÍNCULO quando existe: dois motivos podem ter o mesmo nome
      // copiado no histórico depois de uma renomeação, e agrupar pelo texto os
      // fundiria numa linha só.
      const chave = l.id ?? `texto:${l.name}`;
      const atual = porMotivo.get(chave) || {
        name: l.name,
        outcome: l.outcome,
        total: 0,
      };
      atual[l.platform] = (atual[l.platform] || 0) + l.total;
      atual.total += l.total;
      porMotivo.set(chave, atual);
    });

    return [...porMotivo.values()]
      .sort((a, b) => b.total - a.total)
      .slice(0, TAG_LIMIT);
  })();

  /*
   * A mesma conta descendo ao anúncio. É TABELA e não gráfico de propósito: são
   * quatro números por linha (leads, classificados, fecharam, taxa) e o que se
   * compara é a TAXA, não o tamanho da barra — num gráfico, a campanha com
   * muito volume e pouca conversão desenharia a maior barra, que é exatamente a
   * leitura errada.
   *
   * Só entra campanha com algum atendimento classificado: uma linha com taxa
   * "—" ocupa espaço sem responder nada, e são elas a maioria enquanto a
   * cobertura de motivo estiver baixa.
   */
  const campanhas = (charts?.campaignOutcome || [])
    .filter((c) => c.classified > 0)
    .filter((c) => !soComFechamento || c.won > 0)
    // Com o interruptor ligado a pergunta é "quem fechou MAIS", então a ordem
    // passa a ser por fechamentos; desligado continua por volume de lead.
    .sort((a, b) => (soComFechamento ? b.won - a.won : 0))
    .slice(0, TAG_LIMIT);
  const campanhasComFechamento = (charts?.campaignOutcome || []).filter(
    (c) => c.won > 0
  ).length;
  /*
   * Leads por PÁGINA do site (2026-10-21, pedido da IBTECH). Diferente da
   * tabela de campanhas, aqui entra toda página com lead, classificado ou não:
   * a pergunta primeira é "quantos vieram de /iphones", e só depois "quantos
   * fecharam". `originsWithoutPage` é o resto das origens — a frase do wa.me
   * não diz de qual página o lead saiu —, e vai escrito para a tabela não ser
   * lida como o total de leads.
   */
  const paginas = charts?.pageOutcome || [];
  const semPagina = charts?.originsWithoutPage ?? 0;
  const dailyChannel = charts?.dailyChannel || [];
  const byAgent = charts?.byAgent || [];
  const respostasPeloCelular = summary?.messagesByOrigin?.phone ?? 0;
  // A cobertura vai colada ao gráfico, como no de motivos: sem ela, uma barra
  // baixa se lê como "quase ninguém respondeu" quando pode ser só o pedaço
  // anterior a 07/08/2026, que não tem autoria gravada.
  const semAutoria = summary?.messagesByOrigin?.unknown ?? 0;

  /*
   * A cor de cada canal, pela mesma regra do gráfico de etiquetas: `text` é a
   * versão escura do matiz, feita para escrever sobre fundo claro, e como
   * barra ela só funciona no modo claro. No escuro vale a versão clara.
   */
  const tomDoCanal = (canal) => {
    const tones = tagTones(ANSWER_CHANNELS[canal].color);
    return dark ? tones.background : tones.text;
  };

  // A cobertura vai colada ao gráfico. Sem ela, a maior barra se lê como "o
  // que mais acontece" quando pode ser só o pedaço que alguém preencheu — foi
  // por isso que o relatório de margem também mostra a dele.
  const finalizados = summary?.closed ?? 0;
  const comMotivo = summary?.closedWithReason ?? 0;

  const tooltipStyle = {
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${grid}`,
    borderRadius: 10,
    fontSize: "0.8125rem",
    color: theme.palette.tinta,
  };

  // O funil de COORTE (09/10/2026): quem chegou no período → agendou →
  // fechou, qualquer data. Barras em HTML e não em recharts: são 3 linhas
  // fixas com rótulo longo, e o que importa é o número ao lado, não o eixo.
  const fu = summary?.funnel || null;
  const deAntesFecharam = summary?.activityFromBeforeWon || 0;
  const pp = (v) => (v === null || v === undefined ? "" : ` (${v > 0 ? "+" : ""}${String(v).replace(".", ",")} p.p. vs. anterior)`);
  const etapasDoFunil = fu && fu.arrived
    ? [
        { nome: "Chegaram no período", n: fu.arrived, pct: null, detalhe: "" },
        { nome: "Agendaram", n: fu.scheduled, pct: fu.scheduledRate, detalhe: `dos que chegaram${pp(summary?.funnelChange?.scheduledRate)}` },
        { nome: "Fecharam", n: fu.won, pct: fu.wonRate, detalhe: `dos que chegaram${pp(summary?.funnelChange?.wonRate)} · ${fu.wonScheduled} dos agendados (${formatarTaxa(fu.wonOfScheduledRate)})${fu.won > fu.wonScheduled ? ` · ${fu.won - fu.wonScheduled} sem agendar` : ""}` },
      ]
    : [];

  return (
    <Grid container spacing={2} style={{ marginBottom: 16 }}>
      <Grid item xs={12}>
        <Panel
          title="Funil do período"
          subtitle={
            "Só quem CHEGOU no período: quantos agendaram e quantos fecharam, em qualquer data (até hoje). " +
            "Fechou = card na coluna de fechamento ou motivo Ganho; motivo Perda nunca conta; valor do ticket não entra. " +
            "O período recente ainda está em maturação: quem chegou agora pode fechar nas próximas semanas, e o número cresce — " +
            "por isso o comparativo com o período anterior (que teve mais tempo) tende a ser pessimista."
          }
          empty={!etapasDoFunil.length}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {etapasDoFunil.map((e, i) => {
              const largura = fu.arrived ? Math.max(4, Math.round((e.n / fu.arrived) * 100)) : 0;
              return (
                <div key={e.nome} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 160, fontSize: "0.8125rem", color: axis, flexShrink: 0 }}>{e.nome}</div>
                  <div style={{ flex: 1, background: grid, borderRadius: 8, height: 28, overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${largura}%`, height: "100%", borderRadius: 8,
                        background: acento, opacity: 1 - i * 0.22,
                        transition: "width .3s",
                      }}
                    />
                  </div>
                  <div style={{ width: 320, fontSize: "0.8125rem", color: theme.palette.tinta, flexShrink: 0 }}>
                    <b>{e.n}</b>{e.pct !== null ? ` · ${formatarTaxa(e.pct)}` : ""}
                    {e.detalhe ? <span style={{ color: axis }}> {e.detalhe}</span> : null}
                  </div>
                </div>
              );
            })}
            {fu && fu.arrived ? (
              <Typography style={{ fontSize: "0.75rem", color: axis, marginTop: 4 }}>
                {fu.lost} perdidos com motivo · {Math.max(0, fu.arrived - fu.won - fu.lost)} ainda sem desfecho
                {fu.wonInPeriod !== undefined ? ` · fechamentos realizados dentro do período: ${fu.wonInPeriod + deAntesFecharam} (${fu.wonInPeriod} de leads novos + ${deAntesFecharam} que vinham de antes)` : ""}
              </Typography>
            ) : null}
          </div>
        </Panel>
      </Grid>
      <Grid item xs={12} md={7}>
        <Panel
          title="Agendamentos por mês"
          subtitle={
            `Quantos atendimentos viraram agendamento em cada mês, e a taxa sobre o total do mês. ` +
            `Conta quem tem a data de agendamento gravada pelo agente OU está na coluna "Agendado" do Kanban. ` +
            `A métrica só existe a partir de ${dataDeInicio}: antes disso o zero é ausência de coleta, não ausência de agendamento.`
          }
          empty={!monthlyScheduled.length}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={monthlyScheduled}
              margin={{ top: 4, right: 8, bottom: 0 }}
            >
              <CartesianGrid stroke={grid} vertical={false} />
              <XAxis
                dataKey="month"
                tickFormatter={mesCurto}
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
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
                labelFormatter={mesCurto}
                formatter={(valor, nome, item) =>
                  nome === "Agendamentos"
                    ? [
                        `${valor} de ${item?.payload?.tickets ?? 0} (${
                          item?.payload?.rate === null ||
                          item?.payload?.rate === undefined
                            ? "—"
                            : `${String(item.payload.rate).replace(".", ",")}%`
                        })`,
                        nome
                      ]
                    : [valor, nome]
                }
              />
              <Bar
                dataKey="scheduled"
                name="Agendamentos"
                fill={acento}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>
      <Grid item xs={12} md={5}>
        <Panel
          title="Agendamentos por produto e marca"
          subtitle={
            `O que foi agendado no período: tipo de equipamento e marca anotados no card pelo agente de IA (campos "Tipo de equipamento" e "Marca"). ` +
            `Dos ${agendados} agendamento${agendados === 1 ? "" : "s"}, ${agendadosComProduto} ${agendadosComProduto === 1 ? "tem" : "têm"} produto e ${agendadosComMarca} ${agendadosComMarca === 1 ? "tem" : "têm"} marca — o restante fica fora desta tabela.`
          }
          empty={!(charts?.scheduledByEquipment || []).length}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
            {AGRUPAR_AGENDAMENTO.map((opcao) => (
              <Chip
                key={opcao.id}
                size="small"
                label={opcao.rotulo}
                clickable
                color={agruparAgendamento === opcao.id ? "primary" : "default"}
                variant={agruparAgendamento === opcao.id ? "default" : "outlined"}
                onClick={() => setAgruparAgendamento(opcao.id)}
              />
            ))}
          </div>
          <div style={{ maxHeight: 232, overflowY: "auto" }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  {agruparAgendamento !== "marca" && <TableCell>Produto</TableCell>}
                  {agruparAgendamento !== "produto" && <TableCell>Marca</TableCell>}
                  <TableCell align="right">Agendamentos</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {agendamentosPorEquipamento.map((l) => (
                  <TableRow key={`${l.product || ""}|${l.brand || ""}`}>
                    {agruparAgendamento !== "marca" && (
                      <TableCell>{l.product || "—"}</TableCell>
                    )}
                    {agruparAgendamento !== "produto" && (
                      <TableCell>{l.brand || "—"}</TableCell>
                    )}
                    <TableCell align="right" style={{ fontWeight: 700 }}>
                      {l.total}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Panel>
      </Grid>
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
                fill={acento}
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
                {/* `text` é a versão ESCURA do matiz, feita para escrever
                    sobre o fundo claro da etiqueta. Como barra ela só serve no
                    modo claro — sobre o painel escuro é tinta escura em fundo
                    escuro. Lá vale a versão clara. */}
                {topTags.map((tag) => (
                  <Cell
                    key={tag.id}
                    fill={dark ? tagTones(tag.color).background : tagTones(tag.color).text}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      {/*
        Onde a equipe respondeu.

        Só as duas séries HUMANAS. A IA responde em quase todo atendimento
        (11.405 mensagens contra 1.014 do CRM na base inteira em 19/08/2026);
        empilhada aqui, ela achataria as duas séries que este painel existe
        para comparar. Quem separa IA de humano é o gráfico lá em cima.
      */}
      <Grid item xs={12} md={7}>
        <Panel
          title="Respostas de pessoas por dia"
          subtitle={
            semAutoria
              ? `Pelo app do celular contra pelo painel. O eixo é o dia da resposta, não o da abertura do atendimento. ${semAutoria} resposta${
                  semAutoria === 1 ? "" : "s"
                } do período ${
                  semAutoria === 1 ? "não tem" : "não têm"
                } autoria registrada e ${
                  semAutoria === 1 ? "fica" : "ficam"
                } de fora — o sistema só passou a gravar isso em 07/08/2026.`
              : "Pelo app do celular contra pelo painel. O eixo é o dia da resposta, não o da abertura do atendimento."
          }
          empty={!dailyChannel.length}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={dailyChannel} margin={{ top: 4, right: 8, bottom: 0 }}>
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
                dataKey="phone"
                name={ANSWER_CHANNELS.phone.label}
                stackId="c"
                fill={tomDoCanal("phone")}
              />
              <Bar
                dataKey="crm"
                name={ANSWER_CHANNELS.crm.label}
                stackId="c"
                fill={tomDoCanal("crm")}
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      {/*
        A quebra por pessoa existe só deste lado, e o rodapé diz por quê.

        O eco da Coexistência não traz identidade: das 41.210 respostas de
        celular medidas em 19/08/2026, zero têm usuário. Creditar o celular ao
        dono do atendimento cobriria 13% dos casos e apontaria o nome errado
        nos outros — um relatório que aponta a pessoa errada é pior do que um
        que não aponta nome nenhum.
      */}
      <Grid item xs={12} md={5}>
        <Panel
          title="Respostas pelo CRM, por atendente"
          /*
            A ressalva do celular vai no SUBTÍTULO, e não embaixo do gráfico.
            O painel fica vazio exatamente nas empresas onde ninguém usou o
            painel — quatro delas mandaram 9.020 respostas pelo celular e zero
            pelo CRM em 30 dias —, e ali um "sem dados" sozinho leria como
            defeito da tela em vez de retrato da operação.
          */
          subtitle={
            respostasPeloCelular
              ? `Quem respondeu pelo painel no período. Outras ${respostasPeloCelular} respostas saíram pelo app do celular e não aparecem aqui: a Meta entrega o eco do aparelho sem dizer quem escreveu.`
              : "Quem respondeu pelo painel no período. Nenhuma resposta saiu pelo app do celular."
          }
          empty={!byAgent.length}
        >
          <ResponsiveContainer
            width="100%"
            height={Math.max(160, byAgent.length * 42)}
          >
            <BarChart
              data={byAgent}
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
                width={130}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
                formatter={(value, name, item) => [
                  `${value} resposta${value === 1 ? "" : "s"} em ${
                    item?.payload?.tickets
                  } atendimento${item?.payload?.tickets === 1 ? "" : "s"}`,
                  "Pelo CRM",
                ]}
              />
              <Bar
                dataKey="replies"
                name="Pelo CRM"
                fill={tomDoCanal("crm")}
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel
          title="Motivos de finalização"
          subtitle={
            finalizados
              ? `${comMotivo} de ${finalizados} atendimentos finalizados no período têm motivo registrado. O que foi fechado sem motivo (ou antes desta tela existir) fica de fora do gráfico.`
              : "Por que os atendimentos terminaram. O motivo é escolhido por quem finaliza, na lista cadastrada em Configurações."
          }
          empty={!byCloseReason.length}
        >
          <ResponsiveContainer
            width="100%"
            height={Math.max(160, byCloseReason.length * 42)}
          >
            <BarChart
              data={byCloseReason}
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
                width={220}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
                formatter={(value) => [
                  `${value} atendimento${value === 1 ? "" : "s"}`,
                  "Finalizados"
                ]}
              />
              <Bar
                dataKey="total"
                name="Finalizados"
                fill={acento}
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      {/* A origem no TEMPO (20/10/2026). O total do período escondia a parada:
          na IBTECH, "89 vieram da Meta" de 01 a 20/10 com 95 dos 100 leads
          entrando até o dia 6. Por dia, a parada aparece sozinha. */}
      <Grid item xs={12}>
        <Panel
          title="Leads por origem, por dia"
          subtitle="Atendimentos abertos em cada dia, pela origem reconhecida. Uma origem que some do gráfico parou de trazer lead: confira se a campanha está rodando. Clientes antigos que voltaram por anúncio não aparecem aqui, porque o atendimento deles foi aberto antes."
          empty={!dailyOrigin.some((d) => d.meta || d.google || d.other)}
        >
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={dailyOrigin} margin={{ top: 4, right: 8, bottom: 0 }}>
              <CartesianGrid stroke={grid} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <YAxis allowDecimals={false} tick={{ fill: axis, fontSize: 12 }} stroke={grid} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={shortDate}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: axis }} />
              <Bar dataKey="meta" name="Meta" stackId="o" fill={acento} />
              <Bar dataKey="google" name="Google" stackId="o" fill={corGoogle} />
              <Bar dataKey="other" name="Outras origens" stackId="o" fill={HUMAN} />
              <Bar dataKey="none" name="Sem origem" stackId="o" fill={corSemOrigem} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel
          title="Atendimentos por origem"
          subtitle="De qual campanha veio cada conversa. A Meta entrega isso no próprio webhook; Google, site e as demais são reconhecidos pela frase que a landing coloca na primeira mensagem — e por isso dependem das origens confirmadas na tela Origem dos leads. Conversas anteriores a 30/07/2026 não têm origem registrada."
          empty={!byOrigin.length}
        >
          <ResponsiveContainer width="100%" height={Math.max(160, byOrigin.length * 42)}>
            <BarChart
              data={byOrigin}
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
                  rotuloDaPlataforma(item?.payload?.platform)
                ]}
              />
              <Bar
                dataKey="total"
                name="Atendimentos"
                fill={acento}
                radius={[0, 4, 4, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      {/* O CRUZAMENTO, em duas peças: por que o lead de cada canal terminou
          como terminou, e qual anúncio fecha mais. Os dois gráficos acima
          contam volume; nenhum deles diz se o lead virou cliente. */}
      <Grid item xs={12}>
        <Panel
          title="Motivo do fechamento, por origem"
          subtitle={
            motivoPorOrigem.length
              ? "Por que terminaram os atendimentos que vieram de campanha, separados por plataforma. Cada barra é um motivo; as cores dizem se ele conta como ganho, perda ou nenhum dos dois. Só entram os atendimentos finalizados COM motivo registrado — os demais ficam de fora, e o cartão do resumo diz quantos são."
              : "Nenhum atendimento vindo de campanha foi finalizado com motivo no período. O motivo é escolhido por quem finaliza, na lista cadastrada em Configurações."
          }
          empty={!motivoPorOrigem.length}
        >
          <ResponsiveContainer
            width="100%"
            height={Math.max(180, motivoPorOrigem.length * 48)}
          >
            <BarChart
              data={motivoPorOrigem}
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
                width={220}
                tick={{ fill: axis, fontSize: 12 }}
                stroke={grid}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: dark ? "#ffffff10" : "#682EE30D" }}
                formatter={(value, name) => [
                  `${value} atendimento${value === 1 ? "" : "s"}`,
                  rotuloDaPlataforma(name),
                ]}
                labelFormatter={(rotulo) => {
                  const linha = motivoPorOrigem.find((m) => m.name === rotulo);
                  // O desfecho vai no rótulo do tooltip e não numa legenda à
                  // parte: é ele que diz se aquela barra alta é boa ou ruim, e
                  // essa é a única pergunta que importa aqui.
                  return linha
                    ? `${rotulo} — ${rotuloDoResultado(linha.outcome)}`
                    : rotulo;
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: 12, color: axis }}
                formatter={(value) => rotuloDaPlataforma(value)}
              />
              {plataformasComOrigem.map((plataforma, i) => (
                <Bar
                  key={plataforma}
                  dataKey={plataforma}
                  name={plataforma}
                  stackId="motivo"
                  radius={
                    i === plataformasComOrigem.length - 1
                      ? [0, 4, 4, 0]
                      : [0, 0, 0, 0]
                  }
                >
                  {/* A cor é do DESFECHO, não da plataforma: verde para ganho,
                      vermelho para perda. As plataformas se separam pela pilha
                      e pelo tooltip. Colorir por plataforma faria as duas
                      perguntas competirem, e a que interessa aqui é "isso é bom
                      ou ruim?". A opacidade separa a segunda pilha da primeira. */}
                  {motivoPorOrigem.map((linha, idx) => (
                    <Cell
                      key={`${plataforma}-${idx}`}
                      fill={corDoResultado(linha.outcome, dark)}
                      fillOpacity={1 - i * 0.35}
                    />
                  ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      </Grid>

      <Grid item xs={12}>
        <Panel
          title="Fechamento por campanha"
          subtitle={
            campanhas.length || soComFechamento
              ? "Qual anúncio traz o lead que vira cliente. A taxa é sobre os atendimentos CLASSIFICADOS (ganho ou perda) — o que ainda não tem motivo registrado não entra em nenhuma das duas colunas. Campanha sem nenhum atendimento classificado fica de fora: uma linha com taxa vazia ocupa espaço sem responder nada. Clique num número para ver, na lista embaixo, exatamente os atendimentos que ele conta."
              : "Nenhuma campanha teve atendimento finalizado com motivo de ganho ou perda no período."
          }
          empty={!campanhas.length && !soComFechamento}
        >
          {/* O interruptor responde "quais campanhas TIVERAM fechamento?"
              sem obrigar a ler a coluna inteira. O número ao lado é o total
              de campanhas com pelo menos um ganho no período — contado ANTES
              do corte de 10 linhas, para o interruptor não esconder que
              existem mais. */}
          <FormControlLabel
            control={
              <Switch
                size="small"
                color="primary"
                checked={soComFechamento}
                onChange={(e) => setSoComFechamento(e.target.checked)}
              />
            }
            label={
              <Typography variant="body2">
                Só campanhas com fechamento
                {campanhasComFechamento > 0 && ` (${campanhasComFechamento})`}
              </Typography>
            }
            style={{ marginBottom: 8 }}
          />
          {soComFechamento && !campanhas.length && (
            <Typography className={classes.subtitle}>
              Nenhuma campanha fechou negócio no período — ou nenhum motivo de
              finalização está marcado como ganho em Configurações › Motivos.
            </Typography>
          )}
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Campanha</TableCell>
                <TableCell>Origem</TableCell>
                <TableCell align="right">Leads</TableCell>
                <TableCell align="right">Classificados</TableCell>
                <TableCell align="right">Fecharam</TableCell>
                <TableCell align="right">Perderam</TableCell>
                <TableCell align="right">Taxa</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {campanhas.map((c) => (
                <TableRow key={`${c.platform}-${c.id || c.title}`}>
                  <TableCell>
                    {c.title}
                    {/* O texto do anúncio NÃO identifica a campanha 1-para-1:
                        na IBTECH, cinco anúncios com verba própria compartilham
                        a mesma primeira linha de criativo. O id resolve, e é
                        por ele que se cruza com o Gerenciador de Anúncios. */}
                    {c.id && (
                      <Typography className={classes.subtitle} component="span"
                        style={{ display: "block", margin: 0 }}>
                        id {c.id}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>{rotuloDaPlataforma(c.platform)}</TableCell>
                  {/* Os números são ATALHOS: cada um aplica o filtro da
                      campanha (e do resultado) na lista de atendimentos. É o
                      que transforma "12 fecharam" em "estes 12". */}
                  <TableCell align="right">
                    <NumeroAtalho
                      valor={c.leads}
                      titulo="Ver todos os atendimentos desta campanha"
                      onClick={() => onFiltrarCampanha?.(c, "")}
                    />
                  </TableCell>
                  <TableCell align="right">{c.classified}</TableCell>
                  <TableCell align="right">
                    <NumeroAtalho
                      valor={c.won}
                      cor={c.won > 0 ? corDoResultado("ganho", dark) : undefined}
                      titulo="Ver os atendimentos desta campanha que fecharam (ganho)"
                      onClick={() => onFiltrarCampanha?.(c, "ganho")}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <NumeroAtalho
                      valor={c.classified - c.won}
                      cor={
                        c.classified - c.won > 0
                          ? corDoResultado("perda", dark)
                          : undefined
                      }
                      titulo="Ver os atendimentos desta campanha que se perderam"
                      onClick={() => onFiltrarCampanha?.(c, "perda")}
                    />
                  </TableCell>
                  <TableCell
                    align="right"
                    style={{
                      fontWeight: 700,
                      color: corDoResultado(
                        c.rate === null ? "neutro" : "ganho",
                        dark
                      ),
                    }}
                  >
                    {formatarTaxa(c.rate)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Panel>
      </Grid>

      {/* Só aparece onde a landing registra o clique: nas outras empresas
          seria um painel permanentemente vazio. */}
      {paginas.length > 0 && (
        <Grid item xs={12}>
          <Panel
            title="Leads por página do site"
            subtitle={`De qual página da landing o lead clicou para o WhatsApp. Conta só quem veio pelo clique registrado (desde 14/10/2026)${
              semPagina > 0
                ? ` — outros ${semPagina} lead${semPagina === 1 ? "" : "s"} com origem no período chegaram pela frase da mensagem ou por anúncio, sem dizer a página`
                : ""
            }. A taxa é sobre os atendimentos classificados (ganho ou perda). Clique num número para ver os atendimentos.`}
          >
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Página</TableCell>
                  <TableCell>Origem</TableCell>
                  <TableCell align="right">Leads</TableCell>
                  <TableCell align="right">Agendaram</TableCell>
                  <TableCell align="right">Fecharam</TableCell>
                  <TableCell align="right">Perderam</TableCell>
                  <TableCell align="right">Taxa</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {paginas.map((p) => (
                  <TableRow key={`${p.page}-${p.platform}`}>
                    <TableCell>{p.page}</TableCell>
                    <TableCell>{rotuloDaPlataforma(p.platform)}</TableCell>
                    <TableCell align="right">
                      <NumeroAtalho
                        valor={p.leads}
                        titulo="Ver todos os atendimentos desta página"
                        onClick={() => onFiltrarPagina?.(p, "")}
                      />
                    </TableCell>
                    <TableCell align="right">
                      {p.scheduled}
                      {p.scheduledRate !== null && (
                        <Typography
                          className={classes.subtitle}
                          component="span"
                          style={{ margin: 0 }}
                        >
                          {" "}
                          ({formatarTaxa(p.scheduledRate)})
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <NumeroAtalho
                        valor={p.won}
                        cor={p.won > 0 ? corDoResultado("ganho", dark) : undefined}
                        titulo="Ver os atendimentos desta página que fecharam (ganho)"
                        onClick={() => onFiltrarPagina?.(p, "ganho")}
                      />
                    </TableCell>
                    <TableCell align="right">
                      <NumeroAtalho
                        valor={p.lost}
                        cor={p.lost > 0 ? corDoResultado("perda", dark) : undefined}
                        titulo="Ver os atendimentos desta página que se perderam"
                        onClick={() => onFiltrarPagina?.(p, "perda")}
                      />
                    </TableCell>
                    <TableCell
                      align="right"
                      style={{
                        fontWeight: 700,
                        color: corDoResultado(
                          p.rate === null ? "neutro" : "ganho",
                          dark
                        ),
                      }}
                    >
                      {formatarTaxa(p.rate)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        </Grid>
      )}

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
                stroke={acento}
                strokeWidth={2}
                dot={{ r: 3, fill: acento }}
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
