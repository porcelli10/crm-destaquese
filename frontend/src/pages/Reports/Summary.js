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
import PhoneAndroidOutlinedIcon from "@material-ui/icons/PhoneAndroidOutlined";
import DesktopWindowsOutlinedIcon from "@material-ui/icons/DesktopWindowsOutlined";
import EventAvailableOutlinedIcon from "@material-ui/icons/EventAvailableOutlined";
import ContactSupportOutlinedIcon from "@material-ui/icons/ContactSupportOutlined";
import MonetizationOnOutlinedIcon from "@material-ui/icons/MonetizationOnOutlined";
import QuestionAnswerOutlinedIcon from "@material-ui/icons/QuestionAnswerOutlined";
import ShoppingCartOutlinedIcon from "@material-ui/icons/ShoppingCartOutlined";
import SwapVertOutlinedIcon from "@material-ui/icons/SwapVertOutlined";
import ReceiptOutlinedIcon from "@material-ui/icons/ReceiptOutlined";
import AttachMoneyOutlinedIcon from "@material-ui/icons/AttachMoneyOutlined";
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

/**
 * "1.651 atendimentos · 47% das respostas de pessoas".
 *
 * O denominador é o total de respostas HUMANAS (celular + CRM), não o de todas
 * as mensagens: a IA responde em quase todo atendimento, e incluí-la faria o
 * lado humano parecer um detalhe nos dois cartões ao mesmo tempo.
 *
 * As respostas sem autoria ficam FORA da conta e são anunciadas à parte — se
 * entrassem no denominador, os dois percentuais somariam menos de 100% sem a
 * tela explicar por quê.
 */
const parteHumana = (parte, msgs) => {
  const humanas = (msgs?.phone || 0) + (msgs?.crm || 0);
  if (!humanas) return "nenhuma resposta de pessoa no período";
  return `${Math.round((parte / humanas) * 100)}% das respostas de pessoas`;
};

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

  return `${share(data.withOrigin || 0, total)} — ${detalhe}`;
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
  const partes = [
    `${sip.total} agendaram de ${data.withActivity ?? "—"} com conversa`,
    `FixIA ${sip.byAgent} · equipe ${sip.byTeam}`,
  ];
  const variacao = data.scheduledRateActiveChange;
  if (variacao !== null && variacao !== undefined) {
    partes.push(`${variacao > 0 ? "+" : ""}${variacao.toString().replace(".", ",")} p.p. vs. período anterior`);
  } else if (data.previous && data.previous.reliable === false) {
    partes.push("período anterior sem coleta completa — sem comparação");
  }
  if (data.scheduledRate !== null && data.scheduledRate !== undefined) {
    partes.push(`iniciados no período: ${data.scheduled ?? 0} de ${total} (${String(data.scheduledRate).replace(".", ",")}%)`);
  }
  return partes.join(" · ");
};
const dicaDeFechamentoGeral = (co) => {
  if (!co) return "escolha um período";
  if (!co.closed) return "nenhum atendimento finalizado no período";
  const semMotivo = co.closed - co.withReason;
  const pelaColuna = co.wonByColumn || 0;
  // Mesma régua do cartão de campanha: card na coluna de fechamento sem motivo
  // conta como ganho — e a dica diz quantos vieram só dali.
  return `ganho ${co.won}${pelaColuna ? ` (${pelaColuna} pela coluna "Serviço finalizado"/"Fechado", sem motivo)` : ""} · perda ${co.lost}${co.neutral ? ` · neutro ${co.neutral}` : ""}${semMotivo ? ` · sem motivo ${semMotivo}` : ""} — de ${co.closed} finalizados no período (finalizado ou movido para a coluna de fechamento)`;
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
    return `mais ${fora} com valor lançado fora da coluna de fechamento`;
  }
  return "valor lançado, na coluna de fechamento do funil";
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

const dicaDeMovimento = (data, total) => {
  const movimento = data.withActivity;
  if (movimento === null || movimento === undefined) {
    return "escolha um período para ver";
  }

  const partes = [`${total} começaram no período`];
  // Pode dar zero (ou, em teoria, negativo: atendimento criado pelo botão Novo
  // e sem mensagem nenhuma). Um "-2 vinham de antes" é pior do que a ausência
  // da frase.
  // O servidor conta direto; a subtração fica só para um backend antigo.
  const antigos =
    data.activityFromBefore !== null && data.activityFromBefore !== undefined
      ? data.activityFromBefore
      : movimento - total;
  if (antigos > 0) {
    partes.push(
      `${antigos} ${antigos === 1 ? "vinha" : "vinham"} de antes`
    );
  }
  return partes.join(" · ");
};

const Summary = ({ summary }) => {
  const data = summary || {};
  const total = data.total || 0;
  const msgs = data.messagesByOrigin || {};
  const canais = data.answerChannel || {};
  const temCanais = Object.keys(canais).length > 0;
  const soIa = temCanais ? canais.ai || 0 : data.aiHandled ?? 0;
  const comEquipe = temCanais
    ? (canais.phone || 0) + (canais.crm || 0) + (canais.both || 0)
    : data.humanHandled ?? 0;
  const vendas = data.sales || {};
  // Sem valor lançado em card nenhum, os 4 cartões de venda só mostram zero e R$ 0 — escondidos (07/10).
  const temVendas = (vendas.count || 0) > 0 || (vendas.valueOutsideClosing || 0) > 0;

  return (
    <Grid container spacing={2} style={{ marginBottom: 16 }}>
      {/*
        Os dois primeiros cartões respondem perguntas diferentes, e é de
        propósito que estejam lado a lado: "Atendimentos" conta quem COMEÇOU no
        período (o corte de toda a tela é `Ticket.createdAt`) e o de baixo
        conta quem teve conversa. Ver `dicaDeMovimento`.
      */}
      <Card
        md={3}
        label="Atendimentos"
        value={total}
        hint={`${data.contacts ?? 0} contatos${
          data.withActivity === null || data.withActivity === undefined
            ? ""
            : " · abertos no período"
        }`}
        icon={<ForumOutlinedIcon />}
      />
      <Card
        md={3}
        label="Com conversa no período"
        value={
          data.withActivity === null || data.withActivity === undefined
            ? "—"
            : data.withActivity
        }
        hint={dicaDeMovimento(data, total)}
        icon={<QuestionAnswerOutlinedIcon />}
      />
      {/* FixIA × equipe num cartão só (07/10): "Só a IA atendeu" e "Com a FixIA"
          (que era pendentes × abertos) diziam números diferentes para a mesma
          pergunta. */}
      {/* Régua por RESPOSTA (answerChannel), não por dono do ticket: `aiHandled`
          era "userId IS NULL" e no Igor (08/10) dava "2 · 502 passaram por
          atendente" com 131 atendimentos em que só a IA falou — a automação
          dá dono a quase todo ticket. `soIa` do agendamento segue a mesma régua. */}
      <Card
        md={3}
        label="Só a FixIA atendeu"
        value={soIa}
        hint={`${share(soIa, total)} · ${comEquipe} passaram por atendente${canais.phone || canais.both ? ` (${(canais.phone || 0) + (canais.both || 0)} pelo celular)` : ""}${data.scheduledInPeriod ? ` · agendaram só com a FixIA: ${data.scheduledInPeriod.aiOnly}` : ""}`}
        icon={<MemoryOutlinedIcon />}
      />
      <Card
        md={3}
        label="Taxa de agendamento"
        value={(() => {
          const r = data.scheduledRateActive ?? data.scheduledRate;
          return r === null || r === undefined ? "—" : `${String(r).replace(".", ",")}%`;
        })()}
        hint={dicaDeAgendamentoAtiva(data, total)}
        icon={<EventAvailableOutlinedIcon />}
      />
      <Card
        md={3}
        label="Espera no Suporte"
        value={formatDuration(data.supportWaitMedian)}
        hint={
          data.supportWaitSample
            ? `mediana de ${data.supportWaitSample} atendimento${
                data.supportWaitSample === 1 ? "" : "s"
              } atendidos`
            : "ninguém foi atendido na fila neste período"
        }
        icon={<ContactSupportOutlinedIcon />}
      />
      <Card
        md={3}
        label="Parados no Suporte"
        value={data.supportWaiting ?? 0}
        hint={
          data.supportWaiting
            ? `esperando há ${esperaLonga(
                data.supportWaitingMedianHours
              )} (mediana) · pior caso ${esperaLonga(
                data.supportWaitingWorstHours
              )}`
            : "ninguém esperando sem resposta"
        }
        icon={<HourglassEmptyOutlined />}
      />
      {/* "Atribuídos", não "passou por": é `userId IS NOT NULL` — quem ACEITOU
          ou recebeu o ticket (automação, roleta), tenha respondido ou não. O
          cartão da FixIA conta quem RESPONDEU de fato; na INFOLAN (01–08/10)
          eram 251 atribuídos × 187 com resposta, dois números com o mesmo
          rótulo na mesma tela. A diferença (aceitou e não falou) vai na dica. */}
      <Card
        md={3}
        label="Atribuídos a atendente"
        value={data.humanHandled ?? 0}
        hint={`${share(data.humanHandled || 0, total)} · aceitos ou atribuídos no CRM${temCanais ? ` · ${comEquipe} com resposta da equipe${(data.humanHandled || 0) > comEquipe ? ` · ${(data.humanHandled || 0) - comEquipe} atribuídos sem ninguém responder` : ""}` : ""}`}
        icon={<PersonOutlineOutlinedIcon />}
      />

      {/*
        Os dois cartões da adoção do CRM.

        O número grande é de RESPOSTAS (mensagens) e não de atendimentos: uma
        conversa resolvida em 40 mensagens pelo celular e outra em 1 pelo
        painel contam igual por atendimento e muito diferente por mensagem —
        e é o trabalho, não a conversa, que se quer ver migrar para o CRM.
        A contagem por atendimento vai na dica, ao lado.

        Não há cartão "quem respondeu pelo celular": o eco da Coexistência não
        traz identidade. Medido em 19/08/2026: das 41.210 respostas de celular
        dos 30 dias anteriores, ZERO têm usuário. A quebra por pessoa existe
        só do lado CRM, no painel logo abaixo.
      */}
      <Card
        md={3}
        label="Respostas pelo celular"
        value={msgs.phone ?? 0}
        hint={`${parteHumana(msgs.phone || 0, msgs)} · ${
          (canais.phone || 0) + (canais.both || 0)
        } atendimentos`}
        icon={<PhoneAndroidOutlinedIcon />}
      />
      <Card
        md={3}
        label="Respostas pelo CRM"
        value={msgs.crm ?? 0}
        hint={`${parteHumana(msgs.crm || 0, msgs)} · ${
          (canais.crm || 0) + (canais.both || 0)
        } atendimentos`}
        icon={<DesktopWindowsOutlinedIcon />}
      />
      {/*
        Conta TODA origem conhecida, não só a Meta.
        
        Este cartão dizia "Vieram de anúncio" e lia apenas `TicketReferrals`.
        No dia em que o Google entrou ele passou a subcontar em silêncio — na
        empresa 9, mostrava 287 quando eram 397. A repartição vai na dica
        porque o número somado esconde justamente o que se quer comparar.
      */}
      <Card
        md={3}
        label="Vieram de campanha"
        value={data.withOrigin ?? data.fromAds ?? 0}
        hint={
          repartirOrigem(data, total)
        }
        icon={<TrendingUpOutlinedIcon />}
      />

      {/* O CRUZAMENTO. O cartão ao lado diz quantos leads o anúncio trouxe;
          este diz quantos viraram cliente — e é a diferença entre os dois que
          decide onde pôr mais dinheiro. Volume alto com fechamento baixo é
          exatamente o caso que o relatório antigo premiava por engano. */}
      <Card
        md={3}
        label="Fecharam, vindos de campanha"
        value={
          data.classifiedReasons || data.originOutcomeTotal?.classified
            ? formatarTaxa(data.originOutcomeTotal?.rate)
            : "—"
        }
        hint={dicaDeFechamento(data)}
        icon={<MonetizationOnOutlinedIcon />}
      />

      <Card
        md={3}
        label="Taxa de fechamento"
        value={formatarTaxa(data.closeOutcome ? data.closeOutcome.rate : null)}
        hint={dicaDeFechamentoGeral(data.closeOutcome)}
        icon={<SwapVertOutlinedIcon />}
      />
      <Card
        md={3}
        label="Fila agora"
        value={data.pending ?? 0}
        hint={`aguardando a FixIA/fila · ${data.open ?? 0} em atendimento com a equipe`}
        icon={<HourglassEmptyOutlined />}
      />
      {temVendas && (<>
      {/*
        Vendas: valor lançado no card que está na coluna de fechamento do funil
        — a MESMA régua que manda a conversão para a Meta. As quatro contas são
        do servidor, sobre os mesmos atendimentos que o cartão "Atendimentos"
        conta: por isso a taxa é uma fração de verdade (vendas ÷ abertos no
        período), e não "vendas do mês sobre atendimentos de outro mês".
      */}
      <Card
        md={3}
        label="Vendas"
        value={vendas.count ?? 0}
        hint={dicaDeVendas(vendas)}
        icon={<ShoppingCartOutlinedIcon />}
      />
      <Card
        md={3}
        label="Conversão de negócios"
        value={formatarTaxa(vendas.conversionRate)}
        hint={
          total
            ? `${vendas.count ?? 0} venda${vendas.count === 1 ? "" : "s"} em ${total} atendimento${total === 1 ? "" : "s"}`
            : "sem atendimento no período"
        }
        icon={<SwapVertOutlinedIcon />}
      />
      <Card
        md={3}
        label="Ticket médio"
        value={
          vendas.averageTicket === null || vendas.averageTicket === undefined
            ? "—"
            : formatMoney(vendas.averageTicket)
        }
        hint={vendas.count ? `sobre ${vendas.count} venda${vendas.count === 1 ? "" : "s"}` : "sem venda no período"}
        icon={<ReceiptOutlinedIcon />}
      />
      <Card
        md={3}
        label="Valor de vendas"
        value={formatMoney(vendas.value || 0)}
        hint="soma do valor dos cards que fecharam"
        icon={<AttachMoneyOutlinedIcon />}
      />
      {/* A comissão é a fotografia gravada em cada venda ao fechar (% do
          atendente, ou o padrão da empresa) — somada aqui, nunca recalculada
          pelo % de hoje. */}
      <Card
        md={3}
        label="Valor de comissões"
        value={formatMoney(vendas.commission || 0)}
        hint={dicaDeComissao(vendas)}
        icon={<PaymentsOutlinedIcon />}
      />
      </>)}
      <Card
        md={3}
        label="Tempo até a 1ª resposta"
        value={formatDuration(data.firstResponseMedian)}
        hint={`mediana, ${sample(data.firstResponseSample)}${data.startedByUs ? ` · ${data.startedByUs} começaram pela loja (sem resposta a medir)` : ""}`}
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
