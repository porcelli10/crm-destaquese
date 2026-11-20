import React from "react";

import Grid from "@material-ui/core/Grid";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import Button from "@material-ui/core/Button";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import Checkbox from "@material-ui/core/Checkbox";
import TuneOutlinedIcon from "@material-ui/icons/TuneOutlined";
import { makeStyles, useTheme } from "@material-ui/core/styles";

import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import HourglassEmptyOutlined from "@material-ui/icons/HourglassEmptyOutlined";
import MemoryOutlinedIcon from "@material-ui/icons/MemoryOutlined";
import TrendingUpOutlinedIcon from "@material-ui/icons/TrendingUpOutlined";
import TimerOutlinedIcon from "@material-ui/icons/TimerOutlined";
import DoneAllOutlinedIcon from "@material-ui/icons/DoneAllOutlined";
import EventAvailableOutlinedIcon from "@material-ui/icons/EventAvailableOutlined";
import ContactSupportOutlinedIcon from "@material-ui/icons/ContactSupportOutlined";
import ShoppingCartOutlinedIcon from "@material-ui/icons/ShoppingCartOutlined";
import SwapVertOutlinedIcon from "@material-ui/icons/SwapVertOutlined";
import ReceiptOutlinedIcon from "@material-ui/icons/ReceiptOutlined";
import PaymentsOutlinedIcon from "@material-ui/icons/AccountBalanceWalletOutlined";

import { formatDuration } from "../../helpers/reports";
import { rotuloDaPlataforma } from "../../helpers/origemDoLead";
import { formatarTaxa } from "../../helpers/resultadoDoMotivo";
import { formatMoney } from "../../helpers/finance";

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

/**
 * `**texto**` na dica vira negrito. As dicas são strings montadas por helpers
 * puros (fáceis de testar e de ler no código); este é o único açúcar que elas
 * precisam — a parte "no período", que inclui quem vinha de antes, tem de
 * saltar aos olhos ao lado do número da coorte (Fábio, 09/10/2026).
 */
/** "+2,1 p.p. vs. anterior" — ou nada, quando não há comparação confiável. */
const ppVsAnterior = (v) =>
  v === null || v === undefined ? "" : ` · ${v > 0 ? "+" : ""}${String(v).replace(".", ",")} p.p. vs. anterior`;

const comNegrito = (texto) => {
  if (typeof texto !== "string" || !texto.includes("**")) return texto;
  return texto.split("**").map((parte, i) =>
    i % 2 === 1 ? <b key={i}>{parte}</b> : <React.Fragment key={i}>{parte}</React.Fragment>
  );
};

/**
 * Dois números do MESMO tamanho lado a lado, cada um com o seu rótulo
 * embaixo (Fábio, 09/10/2026): a taxa da coorte ("dos que chegaram") e a do
 * período (com quem vinha de antes). Sem o rótulo ninguém sabe qual é qual.
 */
const ValorDuplo = ({ a, rotuloA, b, rotuloB }) => (
  <span style={{ display: "inline-flex", gap: 18, alignItems: "flex-start" }}>
    {[[a, rotuloA], [b, rotuloB]].map(([v, r]) => (
      <span key={r} style={{ display: "inline-flex", flexDirection: "column", lineHeight: 1.1 }}>
        <span>{v}</span>
        <span style={{ fontSize: 10, fontWeight: 500, opacity: 0.7, whiteSpace: "nowrap" }}>{r}</span>
      </span>
    ))}
  </span>
);

/**
 * Quais cartões o usuário escolheu ESCONDER (Fábio, 09/10/2026). Fica no
 * navegador (`localStorage`), por pessoa: o gestor que só quer funil e
 * campanha não precisa ver comissão. Cartão escondido não some do resumo da
 * API nem do relatório do Rafael — é só a tela.
 */
const CHAVE_DOS_OCULTOS = "relatorioCartoesOcultos";
const OcultosContext = React.createContext([]);

/** Os cartões, na ordem da tela, para o menu "Cartões". */
export const CARTOES = [
  ["atendimentos", "Atendimentos"],
  ["fila", "Fila agora"],
  ["fixia", "Só a FixIA respondeu"],
  ["primeiraResposta", "Tempo até a 1ª resposta"],
  ["encerramento", "Tempo até o encerramento"],
  ["agendamento", "Taxa de agendamento"],
  ["vaiSemAgendar", "Vai sem agendar"],
  ["qualificados", "Leads qualificados"],
  ["fechamento", "Taxa de fechamento"],
  ["agendadosFecharam", "Agendados que fecharam"],
  ["noShow", "No-show"],
  ["perdidos", "Perdidos"],
  ["conversao", "Conversão de negócios"],
  ["vendas", "Vendas"],
  ["comissoes", "Comissões"],
  ["campanha", "Vieram de campanha"],
  ["suporte", "Parados no Suporte"],
];

/**
 * Cartões que nascem ESCONDIDOS (Fábio, 09/10/2026): são recortes do funil
 * para quem quer ir fundo; o resumo padrão continua com 12. Quem quiser liga
 * em "Cartões".
 */
const OCULTOS_PADRAO = ["agendadosFecharam", "noShow", "perdidos"];

const lerOcultos = () => {
  try {
    const salvo = localStorage.getItem(CHAVE_DOS_OCULTOS);
    if (salvo === null) return OCULTOS_PADRAO;
    const v = JSON.parse(salvo);
    return Array.isArray(v) ? v : OCULTOS_PADRAO;
  } catch (e) {
    return OCULTOS_PADRAO;
  }
};

const SeletorDeCartoes = ({ ocultos, onChange }) => {
  const [ancora, setAncora] = React.useState(null);
  const alternar = (chave) =>
    onChange(ocultos.includes(chave) ? ocultos.filter((c) => c !== chave) : [...ocultos, chave]);
  return (
    <>
      <Button size="small" startIcon={<TuneOutlinedIcon />} onClick={(e) => setAncora(e.currentTarget)} style={{ textTransform: "none" }}>
        Cartões{ocultos.length ? ` (${CARTOES.length - ocultos.length} de ${CARTOES.length})` : ""}
      </Button>
      <Menu anchorEl={ancora} open={Boolean(ancora)} onClose={() => setAncora(null)}>
        {CARTOES.map(([chave, nome]) => (
          <MenuItem key={chave} dense onClick={() => alternar(chave)}>
            <Checkbox size="small" color="primary" checked={!ocultos.includes(chave)} style={{ padding: "0 8px 0 0" }} />
            {nome}
          </MenuItem>
        ))}
        {ocultos.length > 0 && (
          <MenuItem dense onClick={() => onChange([])} style={{ fontWeight: 600 }}>Mostrar todos</MenuItem>
        )}
      </Menu>
    </>
  );
};

const Card = ({ chave, label, value, hint, icon, md }) => {
  const classes = useStyles();
  const theme = useTheme();
  const ocultos = React.useContext(OcultosContext);
  if (chave && ocultos.includes(chave)) return null;

  return (
    <Grid item xs={12} sm={6} md={md}>
      <Paper className={classes.paper} elevation={0}>
        <span className={classes.iconBadge} aria-hidden="true">
          {React.cloneElement(icon, { style: { fontSize: 23, color: acento(theme) } })}
        </span>
        <div>
          <Typography className={classes.label}>{label}</Typography>
          <Typography className={classes.value}>{value}</Typography>
          {hint && <Typography className={classes.hint}>{comNegrito(hint)}</Typography>}
        </div>
      </Paper>
    </Grid>
  );
};

const sample = (n) =>
  n ? `sobre ${n} atendimento${n === 1 ? "" : "s"}` : "sem dado no período";

const share = (part, total) =>
  total ? `${Math.round((part / total) * 100)}% do total` : null;


/**
 * "Meta 287 · Google 110" — o número somado esconde justamente o que se quer
 * comparar. A repartição vem do RESUMO e não do gráfico: o gráfico corta nos
 * maiores para caber na tela, e uma dica calculada em cima dele mentiria assim
 * que houvesse mais campanhas do que barras.
 */
const repartirOrigem = (data, total) => {
  const partes = data.originByPlatform || [];
  if (!partes.length) return "nenhuma origem identificada no período";

  const detalhe = partes
    .map((p) => `${rotuloDaPlataforma(p.platform)} ${p.total}`)
    .join(" · ");

  const voltaram = (data.returningByPlatform || []).filter((v) => v.total > 0);
  const extra = voltaram.length
    ? ` · e mais ${voltaram
        .map((v) => `${v.total} ${rotuloDaPlataforma(v.platform)}`)
        .join(" · ")} de clientes antigos que voltaram por anúncio (não entram no número, que conta atendimentos abertos no período)`
    : "";
  return `${share(data.withOrigin || 0, total)} — ${detalhe}${extra}`;
};

/**
 * O aviso de queda (20/10/2026): a última semana trouxe menos de um quarto da
 * média semanal das 4 anteriores. Quem decide é o servidor (`dropped`, em
 * origemNoTempo.ts), e o ritmo é da EMPRESA inteira, não do período da tela:
 * quem está olhando setembro também precisa saber que a Meta parou ontem.
 */
const diaMes = (iso) => {
  const [, m, d] = String(iso || "").slice(0, 10).split("-");
  return d && m ? `${d}/${m}` : "";
};

const virgula = (v) => String(v).replace(".", ",");

/**
 * Os detalhes da queda (17/11/2026), uma frase por linha — o que a pessoa ia
 * investigar e o banco já sabia: quando caiu, quanto deixou de entrar, se parou
 * tudo junto (conta: saldo, pagamento, pausa) ou um anúncio só (criativo), se
 * já aconteceu antes, e o mês contra o mês passado. Cada linha some sozinha
 * quando o servidor não tem como afirmar.
 */
export const detalhesDaQueda = (r) => {
  const linhas = [];
  const anuncios = r.platform === "meta" ? "anúncios" : "campanhas";

  if (r.stoppedOn) {
    const ha = r.daysStopped === 0 ? "hoje" : `há ${r.daysStopped} dia${r.daysStopped === 1 ? "" : "s"}`;
    linhas.push(
      `Caiu a partir de ${diaMes(r.stoppedOn)} (${ha}).` +
        (r.missedLast7d > 0
          ? ` Pelo ritmo de antes, cerca de ${r.missedLast7d} leads a menos nos últimos 7 dias.`
          : "")
    );
  } else if (r.missedLast7d > 0) {
    linhas.push(`Pelo ritmo de antes, cerca de ${r.missedLast7d} leads a menos nos últimos 7 dias.`);
  }

  const c = r.campaigns;
  if (c && c.dropped === c.active) {
    linhas.push(
      `Os ${c.active} ${anuncios} que traziam lead caíram juntos: costuma ser a conta (saldo, pagamento, verba ou pausa), e não um anúncio ruim.`
    );
  } else if (c && c.top) {
    linhas.push(
      `${c.dropped} de ${c.active} ${anuncios} ${c.dropped === 1 ? "caiu" : "caíram"}; ` +
        `o maior foi "${c.top.label}" (de ${virgula(c.top.weeklyAverageBefore)} por semana para ${c.top.last7d}). ` +
        `Os outros seguem trazendo lead.`
    );
  }

  if (r.previousDrops > 0) {
    linhas.push(
      `É a ${r.previousDrops + 1}ª queda nos últimos 3 meses; a anterior começou em ${diaMes(r.previousStoppedOn)}.`
    );
  }

  const m = r.month;
  if (m && (m.current || m.previousFull)) {
    linhas.push(
      `No mês: ${m.current} até hoje, contra ${m.previousSamePeriod} no mesmo período do mês passado (${m.previousFull} no mês inteiro).`
    );
  }
  return linhas;
};

const AvisoDeQueda = ({ ritmo }) => {
  const theme = useTheme();
  const caidas = (ritmo || []).filter((r) => r.dropped);
  if (!caidas.length) return null;
  const laranja = theme.palette.type === "dark" ? "#F5A35C" : "#B45309";
  return (
    <Grid item xs={12}>
      <Paper
        elevation={0}
        role="alert"
        style={{
          padding: "10px 14px",
          borderRadius: 10,
          border: `1px solid ${theme.palette.borda}`,
          borderLeftWidth: 4,
          borderLeftColor: laranja,
          backgroundColor: theme.palette.superficie,
        }}
      >
        {caidas.map((r, i) => (
          <div key={r.platform} style={{ marginTop: i ? 10 : 0 }}>
            <Typography variant="body2" style={{ color: theme.palette.tinta }}>
              <strong>{rotuloDaPlataforma(r.platform)}: os leads caíram.</strong>{" "}
              {r.last7d} nos últimos 7 dias, contra uma média de{" "}
              {virgula(r.weeklyAverageBefore)} por semana nas 4 semanas anteriores.
              {" "}Confira se as campanhas estão rodando e com saldo.
            </Typography>
            {detalhesDaQueda(r).map((linha) => (
              <Typography
                key={linha}
                variant="body2"
                style={{ color: theme.palette.tinta, opacity: 0.85, marginTop: 2 }}
              >
                • {linha}
              </Typography>
            ))}
          </div>
        ))}
      </Paper>
    </Grid>
  );
};

/**
 * "Meta 16,9% · Google 20,8%" — a comparação É o cartão.
 *
 * Um número somado responderia "os anúncios convertem bem?", que ninguém
 * pergunta; a pergunta que traz alguém aqui é "em QUAL anúncio pôr mais
 * dinheiro", e ela só tem resposta com as plataformas lado a lado.
 *
 * As taxas vêm PRONTAS do servidor, uma por plataforma. Calculá-las aqui seria
 * a quarta conta da mesma coisa — o cartão, a linha da plataforma, a tabela de
 * campanhas — e as quatro divergiriam no arredondamento.
 */
const repartirFechamento = (data) => {
  const linhas = (data.originOutcome || []).filter((p) => p.rate !== null);
  if (!linhas.length) return null;

  return linhas
    .map((p) => `${rotuloDaPlataforma(p.platform)} ${formatarTaxa(p.rate)}`)
    .join(" · ");
};

/**
 * A dica do cartão de fechamento, e ela tem TRÊS estados que não se confundem.
 *
 * Sem motivo classificado o percentual não existe — e um 0% ali se leria como
 * "os anúncios não fecham nada", mandando o lojista cortar verba por causa de
 * uma configuração pendente. Por isso o cartão pede a classificação em vez de
 * mostrar número.
 *
 * Havendo taxa, a COBERTURA vai colada: medido em 2026-08-28, só 201 dos 863
 * atendimentos fechados vindos da Meta têm motivo registrado. Sem dizer isso, a
 * taxa se lê como se descrevesse todos eles.
 */
const dicaDeFechamento = (data) => {
  const total = data.originOutcomeTotal || {};

  // Card na coluna de fechamento conta como ganho mesmo sem motivo classificado
  // (2026-10-08): é o que a equipe FAZ ao fechar, e era o sinal que nenhuma
  // taxa lia. Sem motivo E sem card na coluna, aí sim é configuração pendente.
  if (!data.classifiedReasons && !total.classified) {
    return "marque quais motivos são Ganho em Configurações › Motivos de finalização, ou mova o card para \"Serviço finalizado\" / \"Fechado\" (as colunas de fechamento contam como ganho)";
  }

  const reparticao = repartirFechamento(data);
  if (!reparticao) return "nenhum lead de campanha finalizado com motivo no período";

  // "sobre 69 de 62 finalizados com motivo" lia-se como erro (Fábio, 08/10/2026):
  // o classificado pode PASSAR dos finalizados com motivo, porque o card na
  // coluna de fechamento entra sem motivo. Dizer as duas parcelas resolve.
  const classificados = total.classified || 0;
  const pelaColuna = total.wonByColumn || 0;
  const comMotivo = Math.max(classificados - pelaColuna, 0);
  const parcelas = pelaColuna
    ? `${comMotivo} finalizados com motivo Ganho/Perda + ${pelaColuna} na coluna \"Serviço finalizado\" ou \"Fechado\" (sem motivo)`
    : `finalizados com motivo Ganho/Perda`;
  return `${reparticao} — sobre ${classificados} leads de campanha com desfecho: ${parcelas}`;
};

/**
 * "8,0% · 18 de 225 · +1,2 p.p. vs. período anterior".
 *
 * A taxa vem PRONTA do servidor (`summary.scheduledRate`): ela aparece no
 * cartão, na barra do gráfico e na dica, e três contas separadas divergiriam
 * no arredondamento — "8,0%" aqui e "7,9%" ali, sem nada explicando.
 *
 * A variação é em PONTOS percentuais. De 4% para 8% a variação relativa diria
 * "+100%", que num número que já é percentual se lê como se a taxa tivesse
 * virado 100%.
 */
/**
 * Espera longa, em dias.
 *
 * `formatDuration` é o formatador compartilhado (Dashboard e Relatórios) e
 * fala em minutos e horas — perfeito para os tempos de resposta, que vivem
 * entre segundos e horas. Aqui os números são de outra grandeza: o pior caso
 * medido é **702 h**, e "702h" é um número que ninguém converte de cabeça.
 *
 * Não mexi no `formatDuration` para não trocar, de carona, o que os outros
 * cartões e o Dashboard já mostram há meses.
 */
const esperaLonga = (horas) => {
  if (horas === null || horas === undefined) return "—";
  const h = Number(horas);
  if (!Number.isFinite(h)) return "—";
  if (h >= 48) {
    const dias = Math.round(h / 24);
    return `${dias} dias`;
  }
  return formatDuration(h * 60);
};
/**
 * Régua por EVENTO (07/10/2026): "101 agendaram de 431 com conversa · FixIA 95 · equipe 6 · +2,1 p.p. vs. período
 * anterior · iniciados no período: 65 de 339 (19,2%)". A régua antiga (cohort) fica como referência no fim.
 */
const dicaDeAgendamentoAtiva = (data, total) => {
  const sip = data.scheduledInPeriod;
  if (!sip) return dicaDeAgendamento(data, total);
  const partes = [];
  // Coorte primeiro (Fábio, 09/10/2026): a mesma régua do cartão de fechamento
  // e do painel do funil. O "por evento" (agendaram no período ÷ conversaram,
  // misturando quem vinha de antes) vira o detalhe operacional.
  const fu = data.funnel;
  if (fu && fu.arrived) {
    // Os percentuais já estão no número grande — a dica só diz as contagens.
    partes.push(`${fu.scheduled} de ${fu.arrived} que chegaram${ppVsAnterior(data.funnelChange && data.funnelChange.scheduledRate)}`);
    const deAntes = Math.max(0, sip.total - (fu.scheduled || 0));
    partes.push(`**no período: ${sip.total} de ${data.withActivity ?? "—"} com conversa**${deAntes ? ` (${deAntes} de antes)` : ""}`);
  } else {
    partes.push(`${sip.total} agendaram de ${data.withActivity ?? "—"} com conversa`);
  }
  partes.push(`FixIA ${sip.byAgent} · equipe ${sip.byTeam}`);
  const variacao = data.scheduledRateActiveChange;
  if (variacao !== null && variacao !== undefined) {
    partes.push(`${variacao > 0 ? "+" : ""}${variacao.toString().replace(".", ",")} p.p. vs. anterior`);
  } else if (data.previous && data.previous.reliable === false) {
    partes.push("período anterior sem coleta completa — sem comparação");
  }
  // Com `funnel`, "iniciados no período" já é o número grande — não repete.
  if (!(fu && fu.arrived) && data.scheduledRate !== null && data.scheduledRate !== undefined) {
    partes.push(`iniciados no período: ${data.scheduled ?? 0} de ${total} (${String(data.scheduledRate).replace(".", ",")}%)`);
  }
  return partes.join(" · ");
};
/**
 * "71 agendaram (17,7%) · 13 dos agendados fecharam (18,3%) · 118 perdidos com motivo".
 *
 * O cartão "Funil do período" (Fábio, 09/10/2026): dos que CHEGARAM no
 * período, quantos agendaram, quantos fecharam, e quantos dos agendados
 * fecharam — qualquer data. Substitui a "Taxa de fechamento", que olhava quem
 * teve desfecho no período e dividia por ganhos + perdas (INFOLAN: 25,2% ali,
 * 9,2% aqui para a mesma semana).
 */
/** Fechamentos realizados no período ÷ com conversa no período — o mesmo denominador do agendamento "no período". */
const taxaNoPeriodo = (data) => {
  const fu = data.funnel;
  if (!fu || fu.wonInPeriod === undefined || !data.withActivity) return null;
  return Math.round(((fu.wonInPeriod + (data.activityFromBeforeWon || 0)) / data.withActivity) * 1000) / 10;
};
const dicaDoFunil = (fu, deAntesFecharam, withActivity, mudanca, papeis) => {
  if (!fu) return "escolha um período";
  if (!fu.arrived) return "nenhum atendimento começou no período";
  // Sem coluna de fechamento (marcada ou pelo nome) o "fecharam" é zero por
  // CONFIGURAÇÃO — dizer isso antes de qualquer número.
  if (papeis && papeis.closed === 0 && !fu.won) {
    return `nenhuma coluna do Kanban marcada como fechamento: abra a coluna no Kanban › "Esta coluna significa" › Fechamento (ou finalize com motivo Ganho) · ${fu.arrived} chegaram → ${fu.scheduled} agendaram`;
  }
  // O funil em evidência, antes de qualquer detalhe.
  // Os percentuais já estão no número grande — a dica só diz as contagens.
  const partes = [
    `${fu.arrived} chegaram → ${fu.scheduled} agendaram → ${fu.won} fecharam${ppVsAnterior(mudanca && mudanca.wonRate)}`,
    `${fu.wonScheduled} dos agendados (${formatarTaxa(fu.wonOfScheduledRate)})`,
  ];
  if (fu.won > fu.wonScheduled) partes.push(`${fu.won - fu.wonScheduled} sem agendar`);
  if (fu.lost) partes.push(`${fu.lost} perdidos`);
  // Produção da semana, com a data certa: o que fechou DENTRO do período,
  // leads novos + os que vinham de antes. Não soma com o número grande, que
  // conta qualquer data.
  if (fu.wonInPeriod !== undefined) {
    const antes = deAntesFecharam || 0;
    partes.push(`**no período: ${fu.wonInPeriod + antes}${withActivity ? ` de ${withActivity} com conversa` : ""}** (${fu.wonInPeriod} novos + ${antes} de antes)`);
  }
  partes.push("fechou = coluna de fechamento ou Ganho");
  // Coorte: o número de um período cresce com o tempo, conforme os leads dele
  // fecham. Comparar a semana atual com uma antiga não é justo.
  partes.push(mudanca ? "ainda em maturação (o anterior teve mais tempo para fechar)" : "ainda em maturação");
  return partes.join(" · ");
};
/** "6 de 74 agendados faltaram · 2 remarcaram · 1 fechou depois · 3 ainda na coluna". */
const dicaDeNoShow = (fu, mudanca) => {
  if (!fu || !fu.arrived) return "escolha um período";
  if (!fu.scheduled) return "nenhum agendamento na coorte";
  const partes = [`${fu.noShow} de ${fu.scheduled} agendados passaram por "Não compareceu"${ppVsAnterior(mudanca && mudanca.noShowRate)}`];
  if (fu.noShow) {
    partes.push(`${fu.noShowRescheduled} remarcaram`);
    partes.push(`${fu.noShowWon} ${fu.noShowWon === 1 ? "fechou" : "fecharam"} depois`);
  }
  partes.push("quem falta pode ser remarcado pelo follow-up e ainda fechar");
  return partes.join(" · ");
};
const dicaDeFechamentoGeral = (co) => {
  if (!co) return "escolha um período";
  if (!co.closed) return "nenhum atendimento finalizado no período";
  const semMotivo = co.closed - co.withReason;
  const pelaColuna = co.wonByColumn || 0;
  // Mesma régua do cartão de campanha: card na coluna de fechamento sem motivo
  // conta como ganho — e a dica diz quantos vieram só dali.
  return `${co.closed} finalizados no período (finalizado ou movido para a coluna de fechamento) — ganho ${co.won}${pelaColuna ? ` (${pelaColuna} pela coluna "Serviço finalizado"/"Fechado", sem motivo)` : ""} · perda ${co.lost}${co.neutral ? ` · neutro ${co.neutral}` : ""}${semMotivo ? ` · sem motivo ${semMotivo}` : ""}`;
};
const dicaDeAgendamento = (data, total) => {
  const partes = [`${data.scheduled ?? 0} de ${total}`];

  const variacao = data.scheduledRateChange;
  if (variacao !== null && variacao !== undefined) {
    const sinal = variacao > 0 ? "+" : "";
    partes.push(
      `${sinal}${variacao.toString().replace(".", ",")} p.p. vs. período anterior`
    );
  } else if (data.previous && data.previous.reliable === false) {
    // O período anterior começa antes da coleta existir. Mostrar a variação
    // daria um número que só existe porque o mês anterior está pela metade — e
    // que se lê como "os agendamentos caíram".
    partes.push("período anterior sem coleta completa — sem comparação");
  } else if (data.previous) {
    // Houve período anterior, mas sem atendimento nenhum nele. Dizer "0%"
    // afirmaria uma queda que não aconteceu.
    partes.push("sem base de comparação no período anterior");
  }

  return partes.join(" · ");
};
/**
 * "8 começaram no período · 46 vinham de antes".
 *
 * O cartão "Atendimentos" conta quem ABRIU no período, e essa é a pergunta
 * errada nesta operação: o ticket quase nunca é fechado, então o cliente que
 * escreve hoje cai no atendimento que já existia. Medido em 26/08/2026: a
 * IBTECH tinha 8 atendimentos abertos no dia e 54 com conversa; a Tupã, 375
 * mensagens e ZERO abertos — o relatório dela marcava 0 num dia de trabalho
 * normal.
 *
 * A diferença entre os dois números É a informação: sem ela, "8" se lê como
 * "o dia foi fraco" em vez de "8 conversas novas, o resto é continuação".
 */
/**
 * A dica do cartão de Vendas.
 *
 * O número que mais engana aqui é o ZERO: medido em 2026-09-18, só uma empresa
 * tinha a coluna de fechamento configurada no funil, e 4 dos 5 cards com valor
 * na base estavam em empresas sem ela. Para essas, "0 vendas" não é medição —
 * é configuração que falta, e a dica diz isso com o número de cards que
 * ficaram de fora.
 */
const dicaDeVendas = (vendas) => {
  const fora = vendas.valueOutsideClosing || 0;
  if (fora > 0) {
    return `pela data da venda · mais ${fora} com valor lançado fora da coluna de fechamento`;
  }
  // 2026-11-20: o cartão conta a venda pela DATA DA VENDA, e não pela abertura
  // do atendimento — a venda para lead antigo ou cliente que volta sumia.
  // Conta também o card que fechou e já foi levado para outro funil.
  return "pela data da venda · conta o card que fechou, mesmo já em outro funil";
};

/**
 * A dica do cartão de comissões: quem ganhou quanto, ou o que falta
 * configurar. "N vendas sem % configurado" vem PRIMEIRO, porque é o caso em
 * que o número grande está incompleto e a pessoa precisa saber antes de
 * confiar nele.
 */
const dicaDeComissao = (vendas) => {
  const sem = vendas.salesWithoutCommission || 0;
  if (sem > 0) {
    return `${sem} venda${sem === 1 ? "" : "s"} sem % configurado (Usuários ou Configurações)`;
  }
  const porPessoa = (vendas.commissionByUser || []).filter(
    (u) => u.commission !== null && u.commission > 0
  );
  if (porPessoa.length === 0) {
    return vendas.count ? "% congelado no fechamento de cada venda" : "sem venda no período";
  }
  const partes = porPessoa
    .slice(0, 3)
    .map((u) => `${u.name || "sem atendente"} ${formatMoney(u.commission)}`);
  const resto = porPessoa.length - partes.length;
  return partes.join(" · ") + (resto > 0 ? ` · +${resto}` : "");
};


/**
 * "N atendimentos" — o bloco VOLUME.
 *
 * "Atendimentos" (abertos no período) e "Com conversa" eram dois cartões, e a
 * diferença entre eles é que importa (ver `dicaDeMovimento`): agora é um só,
 * com os que vinham de antes na dica.
 */
const dicaDeAtendimentos = (data, total) => {
  const partes = [`${data.contacts ?? 0} contatos`];
  const movimento = data.withActivity;
  if (movimento !== null && movimento !== undefined) {
    partes.push(`${movimento} com conversa no período`);
    const antigos =
      data.activityFromBefore !== null && data.activityFromBefore !== undefined
        ? data.activityFromBefore
        : movimento - total;
    if (antigos > 0) {
      // "98 vinham de antes · 12 fecharam nesta semana (12%)": quanto a
      // reativação rende. Eles já contam no funil do período em que chegaram.
      const fecharam = data.activityFromBeforeWon;
      const taxa = fecharam !== null && fecharam !== undefined ? ` · ${fecharam} ${fecharam === 1 ? "fechou" : "fecharam"} neste período (${Math.round((fecharam / antigos) * 100)}%)` : "";
      partes.push(`${antigos} ${antigos === 1 ? "vinha" : "vinham"} de antes${taxa}`);
    }
  }
  return partes.join(" · ");
};

/**
 * "Quem atendeu" — UM cartão no lugar de quatro (09/10/2026).
 *
 * "Só a FixIA atendeu", "Atribuídos a atendente", "Respostas pelo celular" e
 * "Respostas pelo CRM" cortavam o mesmo bolo por quatro ângulos. O número
 * grande é a parte que a FixIA resolveu SOZINHA (régua por RESPOSTA,
 * `answerChannel`, e não por dono do ticket — `aiHandled` era "userId IS NULL"
 * e no Igor (08/10) dava 2 só-IA com 131 atendimentos em que só ela falou).
 * A dica diz o resto: quantos a equipe respondeu, por onde (celular × CRM —
 * e é o trabalho em MENSAGENS que se quer ver migrar para o CRM, por isso a
 * parcela vai em respostas) e quantos foram aceitos sem ninguém responder
 * (INFOLAN 01–08/10: 251 atribuídos × 187 com resposta).
 */
const dicaDeQuemAtendeu = (data, soIa, comEquipe) => {
  const canais = data.answerChannel || {};
  const msgs = data.messagesByOrigin || {};
  const temCanais = Object.keys(canais).length > 0;
  // "Respondeu", não "resolveu": a régua é de AUTORIA (nenhuma mensagem de
  // pessoa), não de desfecho — inclui quem agendou e quem sumiu depois do
  // "oi". Até onde ela foi, dizem os dois números do funil na dica.
  const partes = [`${soIa} só a FixIA respondeu`, `${comEquipe} com a equipe`];
  if (temCanais) {
    const humanas = (msgs.phone || 0) + (msgs.crm || 0);
    if (humanas) {
      const pct = (n) => `${Math.round((n / humanas) * 100)}%`;
      partes.push(`respostas de pessoas: ${pct(msgs.phone || 0)} pelo celular · ${pct(msgs.crm || 0)} pelo CRM`);
    }
    const atribuidos = data.humanHandled || 0;
    if (atribuidos > comEquipe) partes.push(`${atribuidos - comEquipe} aceitos sem ninguém responder`);
  }
  if (data.scheduledInPeriod) partes.push(`agendaram só com a FixIA: ${data.scheduledInPeriod.aiOnly}`);
  if (data.funnel && data.funnel.wonAiOnly !== undefined) partes.push(`fecharam só com a FixIA: ${data.funnel.wonAiOnly}`);
  return partes.join(" · ");
};

/**
 * "9% do total — Meta 38 · fecharam Meta 13% (sobre 23 com desfecho: 20 com
 * motivo + 3 pela coluna)". Volume e fechamento no mesmo cartão: é a distância
 * entre os dois que decide onde pôr mais dinheiro.
 */
const dicaDeCampanha = (data, total) => {
  const origem = repartirOrigem(data, total);
  const totalFech = data.originOutcomeTotal || {};
  if (!data.classifiedReasons && !totalFech.classified) {
    return `${origem} · fechamento sem medir: ${dicaDeFechamento(data)}`;
  }
  const reparticao = repartirFechamento(data);
  if (!reparticao) return `${origem} · nenhum lead de campanha com desfecho no período`;
  const classificados = totalFech.classified || 0;
  const pelaColuna = totalFech.wonByColumn || 0;
  const parcelas = pelaColuna
    ? `${Math.max(classificados - pelaColuna, 0)} com motivo + ${pelaColuna} pela coluna de fechamento`
    : "com motivo Ganho/Perda";
  return `${origem} · fecharam ${reparticao} (sobre ${classificados} com desfecho: ${parcelas})`;
};

/** "Suporte": parados agora no número, espera de quem foi atendido na dica. */
const dicaDeSuporte = (data) => {
  const partes = [];
  if (data.supportWaiting) {
    partes.push(`esperando há ${esperaLonga(data.supportWaitingMedianHours)} (mediana) · pior caso ${esperaLonga(data.supportWaitingWorstHours)}`);
  } else {
    partes.push("ninguém esperando sem resposta");
  }
  if (data.supportWaitSample) {
    partes.push(`atendidos esperaram ${formatDuration(data.supportWaitMedian)} (mediana de ${data.supportWaitSample})`);
  }
  return partes.join(" · ");
};

/** "Vendas": R$ no número; quantidade, ticket médio e o que ficou fora na dica. */
const dicaDeVendasResumida = (vendas) => {
  const n = vendas.count || 0;
  const partes = [`${n} venda${n === 1 ? "" : "s"}`];
  if (vendas.averageTicket !== null && vendas.averageTicket !== undefined) {
    partes.push(`ticket médio ${formatMoney(vendas.averageTicket)}`);
  }
  partes.push(dicaDeVendas(vendas));
  return partes.join(" · ");
};

const Summary = ({ summary }) => {
  const data = summary || {};
  const total = data.total || 0;
  const canais = data.answerChannel || {};
  const temCanais = Object.keys(canais).length > 0;
  const soIa = temCanais ? canais.ai || 0 : data.aiHandled ?? 0;
  const comEquipe = temCanais
    ? (canais.phone || 0) + (canais.crm || 0) + (canais.both || 0)
    : data.humanHandled ?? 0;
  const vendas = data.sales || {};
  // Sem valor lançado em card nenhum, os cartões de venda só mostram zero e R$ 0 — escondidos (07/10).
  const temVendas =
    (vendas.count || 0) > 0 || (vendas.cohortCount || 0) > 0 || (vendas.valueOutsideClosing || 0) > 0;
  // A TAXA é da coorte: dos atendimentos ABERTOS no período, quantos viraram
  // venda. `cohortCount` chegou em 2026-11-20; resposta em cache de antes só
  // tem `count`, que naquela versão era o mesmo número.
  const vendasDaCoorte = vendas.cohortCount ?? vendas.count ?? 0;
  // Comissão só quando existe (venda com % gravado ou % faltando em alguma venda).
  const temComissao = temVendas && ((vendas.commission || 0) > 0 || (vendas.salesWithoutCommission || 0) > 0);
  // Campanha só quando algum lead do período tem origem conhecida.
  const temCampanha = (data.withOrigin ?? data.fromAds ?? 0) > 0;
  // Suporte só quando a fila existe: alguém parado ou alguém atendido nela.
  const temSuporte = (data.supportWaiting || 0) > 0 || (data.supportWaitSample || 0) > 0;
  const taxaAgendamento = data.scheduledRateActive ?? data.scheduledRate;
  const [ocultos, setOcultos] = React.useState(lerOcultos);
  const mudarOcultos = (lista) => {
    setOcultos(lista);
    try { localStorage.setItem(CHAVE_DOS_OCULTOS, JSON.stringify(lista)); } catch (e) { /* sem storage, vale só nesta aba */ }
  };

  // 22 cartões viraram 12 (09/10/2026): os que repetiam o mesmo dado de outro
  // ângulo foram para a dica do cartão principal, e os que só valem para
  // algumas operações (campanha, suporte, comissão) só aparecem com dado.
  return (
    <OcultosContext.Provider value={ocultos}>
    <Grid container spacing={2} style={{ marginBottom: 16 }}>
      <AvisoDeQueda ritmo={data.lastLeadByPlatform} />
      <Grid item xs={12} style={{ display: "flex", justifyContent: "flex-end", paddingBottom: 0 }}>
        <SeletorDeCartoes ocultos={ocultos} onChange={mudarOcultos} />
      </Grid>
      {/* ---- Volume ---- */}
      <Card
        md={3}
        chave="atendimentos" label="Atendimentos"
        value={total}
        hint={dicaDeAtendimentos(data, total)}
        icon={<ForumOutlinedIcon />}
      />
      <Card
        md={3}
        chave="fila" label="Fila agora"
        value={data.pending ?? 0}
        hint={`aguardando a FixIA/fila · ${data.open ?? 0} em atendimento com a equipe`}
        icon={<HourglassEmptyOutlined />}
      />

      {/* ---- Quem atendeu ---- */}
      <Card
        md={3}
        chave="fixia" label="Só a FixIA respondeu"
        value={share(soIa, total) || soIa}
        hint={dicaDeQuemAtendeu(data, soIa, comEquipe)}
        icon={<MemoryOutlinedIcon />}
      />
      <Card
        md={3}
        chave="primeiraResposta" label="Tempo até a 1ª resposta"
        value={formatDuration(data.firstResponseMedian)}
        hint={`mediana, ${sample(data.firstResponseSample)}${data.startedByUs ? ` · ${data.startedByUs} começaram pela loja (sem resposta a medir)` : ""}`}
        icon={<TimerOutlinedIcon />}
      />
      <Card
        md={3}
        chave="encerramento" label="Tempo até o encerramento"
        value={formatDuration(data.resolutionMedian)}
        hint={`mediana, ${sample(data.resolutionSample)}`}
        icon={<DoneAllOutlinedIcon />}
      />

      {/* ---- Resultado ---- */}
      {/* Número grande = COORTE (agendaram ÷ chegaram no período), a mesma
          régua do cartão ao lado e do painel do funil. Backend antigo (sem
          `funnel`) cai na taxa por evento. */}
      <Card
        md={3}
        chave="agendamento" label="Taxa de agendamento"
        value={data.funnel && data.funnel.arrived
          ? <ValorDuplo a={formatarTaxa(data.scheduledRateActive)} rotuloA="no período" b={formatarTaxa(data.funnel.scheduledRate)} rotuloB="dos que chegaram" />
          : (taxaAgendamento === null || taxaAgendamento === undefined ? "—" : `${String(taxaAgendamento).replace(".", ",")}%`)}
        hint={dicaDeAgendamentoAtiva(data, total)}
        icon={<EventAvailableOutlinedIcon />}
      />
      {/* Vai sem agendar (13/10): passou pela coluna "Vai sem agendar" e não
          agendou — fica FORA da taxa de agendamento, ao lado dela. */}
      {data.funnel && data.funnel.arrived && data.funnel.walkIn !== undefined ? (
        <Card
          md={3}
          chave="vaiSemAgendar" label="Vai sem agendar"
          value={formatarTaxa(data.funnel.walkInRate)}
          hint={`${data.funnel.walkIn} de ${data.funnel.arrived} que chegaram disseram que vão à loja sem agendar${ppVsAnterior(data.funnelChange && data.funnelChange.walkInRate)} · ${data.funnel.walkInWon} ${data.funnel.walkInWon === 1 ? "fechou" : "fecharam"} · fora da taxa de agendamento`}
          icon={<EventAvailableOutlinedIcon />}
        />
      ) : null}
      {/* Intenção de compra (13/10): quem chegou no período e ganhou a etiqueta
          "Venda" (o agente marca quem quer COMPRAR, não consertar). Não confundir
          com "fechou"/ganho: é interesse, não venda concluída. */}
      {data.funnel && data.funnel.arrived && data.funnel.buyIntent !== undefined ? (
        <Card
          md={3}
          chave="intencaoCompra" label="Intenção de compra"
          value={formatarTaxa(data.funnel.buyIntentRate)}
          hint={`${data.funnel.buyIntent} de ${data.funnel.arrived} que chegaram quiseram comprar (acessório ou aparelho)${ppVsAnterior(data.funnelChange && data.funnelChange.buyIntentRate)} · ${data.funnel.buyIntentWon} ${data.funnel.buyIntentWon === 1 ? "fechou" : "fecharam"}`}
          icon={<ShoppingCartOutlinedIcon />}
        />
      ) : null}
      {/* Leads qualificados (14/11): quem chegou no período e tem a etiqueta
          "QUALIFICADO" (o agente põe de madrugada em quem quer serviço ou produto;
          fornecedor, amigo e pós-venda ficam sem). As duas taxas são SÓ sobre eles.
          Só aparece quando há lead etiquetado no período. */}
      {data.funnel && data.funnel.arrived && data.funnel.qualified ? (
        <Card
          md={3}
          chave="qualificados" label="Leads qualificados"
          value={<ValorDuplo a={formatarTaxa(data.funnel.qualifiedScheduledRate)} rotuloA="agendaram" b={formatarTaxa(data.funnel.qualifiedWonRate)} rotuloB="fecharam" />}
          hint={`${data.funnel.qualified} de ${data.funnel.arrived} que chegaram querem serviço ou produto (${formatarTaxa(data.funnel.qualifiedRate)}) · ${data.funnel.qualifiedScheduled} agendaram${ppVsAnterior(data.funnelChange && data.funnelChange.qualifiedScheduledRate)}${data.funnel.qualifiedWalkIn ? ` · ${data.funnel.qualifiedWalkIn} vão sem agendar` : ""} · ${data.funnel.qualifiedWon} ${data.funnel.qualifiedWon === 1 ? "fechou" : "fecharam"}${ppVsAnterior(data.funnelChange && data.funnelChange.qualifiedWonRate)} · etiqueta QUALIFICADO, posta pelo agente desde 28/10`}
          icon={<DoneAllOutlinedIcon />}
        />
      ) : null}
      {/* Funil de coorte (09/10): número = fecharam ÷ chegaram no período.
          Backend antigo (sem `funnel`) cai na taxa de fechamento antiga. */}
      {data.funnel ? (
        <Card
          md={3}
          chave="fechamento" label="Taxa de fechamento"
          value={<ValorDuplo a={formatarTaxa(taxaNoPeriodo(data))} rotuloA="no período" b={formatarTaxa(data.funnel.wonRate)} rotuloB="dos que chegaram" />}
          hint={dicaDoFunil(data.funnel, data.activityFromBeforeWon, data.withActivity, data.funnelChange, data.kanbanRoles)}
          icon={<SwapVertOutlinedIcon />}
        />
      ) : (
        <Card
          md={3}
          chave="fechamento" label="Taxa de fechamento"
          value={formatarTaxa(data.closeOutcome ? data.closeOutcome.rate : null)}
          hint={dicaDeFechamentoGeral(data.closeOutcome)}
          icon={<SwapVertOutlinedIcon />}
        />
      )}
      {/* Recortes do funil (escondidos por padrão — ligar em "Cartões"). */}
      {data.funnel && data.funnel.arrived ? (
        <>
          <Card
            md={3}
            chave="agendadosFecharam"
            label="Agendados que fecharam"
            value={formatarTaxa(data.funnel.wonOfScheduledRate)}
            hint={`${data.funnel.wonScheduled} de ${data.funnel.scheduled} que agendaram (dos que chegaram no período) fecharam${ppVsAnterior(data.funnelChange && data.funnelChange.wonOfScheduledRate)} · fechou = coluna de fechamento ou Ganho`}
            icon={<EventAvailableOutlinedIcon />}
          />
          <Card
            md={3}
            chave="noShow"
            label="No-show"
            value={formatarTaxa(data.funnel.noShowRate)}
            hint={dicaDeNoShow(data.funnel, data.funnelChange)}
            icon={<HourglassEmptyOutlined />}
          />
          <Card
            md={3}
            chave="perdidos"
            label="Perdidos"
            value={formatarTaxa(data.funnel.lostRate)}
            hint={`${data.funnel.lost} de ${data.funnel.arrived} que chegaram finalizados com motivo Perda${ppVsAnterior(data.funnelChange && data.funnelChange.lostRate)} · ${Math.max(0, data.funnel.arrived - data.funnel.won - data.funnel.lost)} ainda sem desfecho`}
            icon={<SwapVertOutlinedIcon />}
          />
        </>
      ) : null}
      {/* Fica SEPARADO da taxa de fechamento de propósito: mede cards com VALOR
          lançado, e a distância entre os dois (INFOLAN: 0,3% × 23%) é o sinal
          de que a equipe não preenche o valor. */}
      {temVendas && (
        <Card
          md={3}
          chave="conversao" label="Conversão de negócios"
          value={formatarTaxa(vendas.conversionRate)}
          hint={
            total
              ? `dos ${total} atendimento${total === 1 ? "" : "s"} aberto${total === 1 ? "" : "s"} no período, ${vendasDaCoorte} ${vendasDaCoorte === 1 ? "virou" : "viraram"} venda com valor`
              : "sem atendimento no período"
          }
          icon={<ReceiptOutlinedIcon />}
        />
      )}

      {/* ---- Dinheiro / origem (só com dado) ---- */}
      {temVendas && (
        <Card
          md={3}
          chave="vendas" label="Vendas"
          value={formatMoney(vendas.value || 0)}
          hint={dicaDeVendasResumida(vendas)}
          icon={<ShoppingCartOutlinedIcon />}
        />
      )}
      {temComissao && (
        <Card
          md={3}
          chave="comissoes" label="Comissões"
          value={formatMoney(vendas.commission || 0)}
          hint={dicaDeComissao(vendas)}
          icon={<PaymentsOutlinedIcon />}
        />
      )}
      {/* O CRUZAMENTO num cartão só: quantos leads o anúncio trouxe no número,
          quantos viraram cliente (por plataforma) na dica — é a diferença entre
          os dois que decide onde pôr mais dinheiro. */}
      {temCampanha && (
        <Card
          md={3}
          chave="campanha" label="Vieram de campanha"
          value={data.withOrigin ?? data.fromAds ?? 0}
          hint={dicaDeCampanha(data, total)}
          icon={<TrendingUpOutlinedIcon />}
        />
      )}
      {temSuporte && (
        <Card
          md={3}
          chave="suporte" label="Parados no Suporte"
          value={data.supportWaiting ?? 0}
          hint={dicaDeSuporte(data)}
          icon={<ContactSupportOutlinedIcon />}
        />
      )}
    </Grid>
    </OcultosContext.Provider>
  );
};

export default Summary;
