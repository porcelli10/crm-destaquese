import React, { useEffect, useState } from "react";

import Grid from "@material-ui/core/Grid";
import MenuItem from "@material-ui/core/MenuItem";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import FormHelperText from "@material-ui/core/FormHelperText";
import TextField from "@material-ui/core/TextField";
import api from "../../services/api";
import useSettings from "../../hooks/useSettings";
import { CHAVE_TIPO_DO_VALOR, atualizarCacheDoTipoDoValor } from "../../hooks/useTipoDoValor";
import { toast } from 'react-toastify';
import { makeStyles } from "@material-ui/core/styles";
import { grey, blue } from "@material-ui/core/colors";
import { Tabs, Tab } from "@material-ui/core";
import { i18n } from "../../translate/i18n";
import AutomationWebhooks from "./AutomationWebhooks";
import DistribuicaoAutomatica from "./DistribuicaoAutomatica";
import PesquisaDeSatisfacao from "./PesquisaDeSatisfacao";
import NtfyIntegrationCard from "./NtfyIntegrationCard";
import VoipIntegrationCard from "./VoipIntegrationCard";
import { esquecerEscolhaDeAtendente } from "../../hooks/useEscolhaDeAtendente";

//import 'react-toastify/dist/ReactToastify.css';

/*
 * O mesmo número de `backend/helpers/saudacaoAoAceitar`. Os dois lados não
 * podem se importar (builds separados) e o limite é de PRODUTO, não da Meta —
 * que só recusa acima de 4.096. Quem grava de verdade é o servidor; aqui ele
 * existe para a pessoa ver o motivo antes de salvar.
 */
const LIMITE_DA_SAUDACAO = 500;

/*
 * Os dias do lembrete do Kanban. O VALOR é o nome em inglês — o mesmo
 * vocabulário do horário de expediente e do gatilho "Execução recorrente" —,
 * para o backend falar uma língua só. O rótulo é o que a pessoa lê.
 */
const DIAS_DO_LEMBRETE = [
  { valor: "monday", rotulo: "Segunda" },
  { valor: "tuesday", rotulo: "Terça" },
  { valor: "wednesday", rotulo: "Quarta" },
  { valor: "thursday", rotulo: "Quinta" },
  { valor: "friday", rotulo: "Sexta" },
  { valor: "saturday", rotulo: "Sábado" },
  { valor: "sunday", rotulo: "Domingo" },
];

const useStyles = makeStyles((theme) => ({
  container: {
    paddingTop: theme.spacing(4),
    paddingBottom: theme.spacing(4),
  },
  fixedHeightPaper: {
    padding: theme.spacing(2),
    display: "flex",
    overflow: "auto",
    flexDirection: "column",
    height: 240,
  },
  tab: {
    backgroundColor: theme.palette.options,  //DARK MODE PLW DESIGN//
    borderRadius: 4,
    width: "100%",
    "& .MuiTab-wrapper": {
      color: theme.palette.fontecor,
    },   //DARK MODE PLW DESIGN//
    "& .MuiTabs-flexContainer": {
      justifyContent: "center"
    }


  },
  paper: {
    padding: theme.spacing(2),
    display: "flex",
    alignItems: "center",
    marginBottom: 12,
    width: "100%",
  },
  cardAvatar: {
    fontSize: "55px",
    color: grey[500],
    backgroundColor: theme.palette.superficie2,
    width: theme.spacing(7),
    height: theme.spacing(7),
  },
  cardTitle: {
    fontSize: "18px",
    color: blue[700],
  },
  cardSubtitle: {
    color: grey[600],
    fontSize: "14px",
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
}));

export default function Options(props) {
  /*
   * `scheduleTypeChanged` saiu junto com o seletor "Gerenciamento de
   * Expediente" (2026-09-03): ele existia para o SettingsCustom reexibir a aba
   * Horários no mesmo instante em que o valor mudava aqui. Sem o seletor não há
   * o que avisar.
   */
  const { settings } = props;
  const classes = useStyles();
  /*
   * Aviso de atribuição. **Ausente = ligado**: o popup só existe para quem
   * RECEBEU o atendimento, então o padrão útil é avisar. O `useEffect`
   * abaixo só sobrescreve quando a empresa gravou um valor.
   */
  const [assignmentAlert, setAssignmentAlert] = useState("enabled");
  const [supportAlert, setSupportAlert] = useState("enabled");

  /*
   * Despausar o agente de IA no atendimento que esfriou. **Ausente =
   * DESLIGADO**, ao contrário dos avisos acima: ligar isto devolve para a fila
   * todos os atendimentos parados da empresa de uma vez — medido em
   * 2026-08-28, 2.708 dos 2.956 abertos já estavam parados há mais de 3h.
   * Mudança desse tamanho é decisão de quem opera, não efeito de um deploy.
   */
  const [despausarAgente, setDespausarAgente] = useState("disabled");
  const [comandoEncerrar, setComandoEncerrar] = useState("disabled");
  const [loadingComandoEncerrar, setLoadingComandoEncerrar] = useState(false);
  const [loadingDespausarAgente, setLoadingDespausarAgente] = useState(false);
  const [despausarHoras, setDespausarHoras] = useState("3");
  const [loadingDespausarHoras, setLoadingDespausarHoras] = useState(false);
  const [erroDespausarHoras, setErroDespausarHoras] = useState("");
  // 2026-11-18 (Mac Fix): o prazo pode ser em minutos, e a devolução pode
  // valer só quando o CLIENTE falou por último.
  const [despausarUnidade, setDespausarUnidade] = useState("horas");
  const [despausarSoCliente, setDespausarSoCliente] = useState("disabled");
  const [loadingDespausarSoCliente, setLoadingDespausarSoCliente] = useState(false);

  /*
   * Lembrete diário de "atualize o Kanban". **Ausente = DESLIGADO**: ele manda
   * um popup central para TODO mundo com o painel aberto, e ligar isso em toda
   * empresa por efeito de um deploy é a surpresa que o projeto evita.
   */
  const [lembreteKanban, setLembreteKanban] = useState("disabled");
  const [loadingLembreteKanban, setLoadingLembreteKanban] = useState(false);
  // 2026-11-20: o aviso em CARDS, por pessoa. Ausente = o resumo por coluna.
  const [lembreteCards, setLembreteCards] = useState("disabled");
  const [loadingLembreteCards, setLoadingLembreteCards] = useState(false);
  const [lembreteHorario, setLembreteHorario] = useState("17:00");
  const [loadingLembreteHorario, setLoadingLembreteHorario] = useState(false);
  const [erroLembreteHorario, setErroLembreteHorario] = useState("");
  const [lembreteDias, setLembreteDias] = useState([
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
  ]);
  const [loadingLembreteDias, setLoadingLembreteDias] = useState(false);
  const [lembreteTexto, setLembreteTexto] = useState("");
  const [loadingLembreteTexto, setLoadingLembreteTexto] = useState(false);
  const [lembreteDiasParado, setLembreteDiasParado] = useState("7");
  const [loadingLembreteDiasParado, setLoadingLembreteDiasParado] =
    useState(false);
  const [erroLembreteDiasParado, setErroLembreteDiasParado] = useState("");
  const [lembreteIgnoradas, setLembreteIgnoradas] = useState([]);
  const [loadingLembreteIgnoradas, setLoadingLembreteIgnoradas] =
    useState(false);
  const [colunasDoKanban, setColunasDoKanban] = useState([]);

  /*
   * As colunas do Kanban (de todos os funis) para o seletor de "fora do
   * aviso". O nome do funil vai junto porque dois funis podem ter a mesma
   * coluna. Falhar só esconde as opções; não derruba a tela.
   */
  useEffect(() => {
    (async () => {
      try {
        const [{ data: tags }, funis] = await Promise.all([
          api.get("/tags/list"),
          api.get("/pipelines").then((r) => r.data || []).catch(() => []),
        ]);
        const nomeDoFunil = new Map(funis.map((f) => [f.id, f.name]));
        const multiplosFunis = funis.length > 1;
        setColunasDoKanban(
          (tags || [])
            .filter((t) => t.kanban === 1)
            .map((t) => ({
              id: t.id,
              rotulo:
                multiplosFunis && nomeDoFunil.get(t.pipelineId)
                  ? `${t.name} (${nomeDoFunil.get(t.pipelineId)})`
                  : t.name,
            }))
            .sort((a, b) => a.rotulo.localeCompare(b.rotulo))
        );
      } catch (e) {
        setColunasDoKanban([]);
      }
    })();
  }, []);
  // % padrão de comissão sobre vendas — vale para quem não tem % próprio no
  // cadastro. Em branco = sem comissão (o relatório conta essas vendas à parte).
  const [comissaoPadrao, setComissaoPadrao] = useState("");
  // Criar a O.S. sozinho quando o card é agendado (campo "Data de agendamento"
  // ou coluna "Agendado"). Nasce desligado: ligado por padrão abriria O.S. em
  // toda empresa em que o agente agenda, inclusive as que não usam O.S.
  const [osAoAgendar, setOsAoAgendar] = useState("disabled");
  const [loadingOsAoAgendar, setLoadingOsAoAgendar] = useState(false);
  // Perguntar "mensalidade ou pagamento único?" ao lançar o valor do negócio.
  // Nasce desligado: loja de conserto não tem mensalidade; a agência liga.
  const [tipoDoValor, setTipoDoValor] = useState("disabled");
  const [loadingTipoDoValor, setLoadingTipoDoValor] = useState(false);
  const [loadingComissaoPadrao, setLoadingComissaoPadrao] = useState(false);
  const [erroComissaoPadrao, setErroComissaoPadrao] = useState("");
  /*
   * As tarifas da Meta por mensagem (R$), por categoria de template. Alimentam
   * o popup de custo antes de um disparo de campanha. Em branco = sem estimativa
   * (o popup mostra só a contagem). O admin preenche com o rate card da conta
   * dele no WhatsApp Manager; o próprio popup avisa se a Meta reajustar.
   */
  const [tarifaMarketing, setTarifaMarketing] = useState("");
  const [tarifaUtility, setTarifaUtility] = useState("");
  const [tarifaAuth, setTarifaAuth] = useState("");
  const [loadingTarifa, setLoadingTarifa] = useState(false);
  const [erroTarifa, setErroTarifa] = useState("");
  // A tarifa é da plataforma: vem da Empresa 1 e só ela edita.
  const [tarifaEditavel, setTarifaEditavel] = useState(false);

  useEffect(() => {
    let vivo = true;
    api
      .get("/campaigns/cost-rates")
      .then(({ data }) => {
        if (!vivo) return;
        const txt = (v) => (v == null ? "" : String(v));
        setTarifaMarketing(txt(data.marketing));
        setTarifaUtility(txt(data.utility));
        setTarifaAuth(txt(data.authentication));
        setTarifaEditavel(!!data.editavel);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  /*
   * A saudação que sai quando uma pessoa clica em Aceitar.
   *
   * Nasce DESLIGADA, e é o valor que as 57 empresas já têm gravado: isto manda
   * mensagem para o cliente da loja, e ligar em toda parte por efeito de um
   * deploy é a surpresa cara que este projeto evita. O texto é o padrão da
   * empresa — quem quiser o próprio escreve no cadastro em Usuários.
   */
  const [saudacaoAceitar, setSaudacaoAceitar] = useState("disabled");
  const [loadingSaudacaoAceitar, setLoadingSaudacaoAceitar] = useState(false);
  const [saudacaoTexto, setSaudacaoTexto] = useState("");
  const [loadingSaudacaoTexto, setLoadingSaudacaoTexto] = useState(false);
  const [erroSaudacaoTexto, setErroSaudacaoTexto] = useState("");
  /*
   * Atendimento com VENDEDOR atribuído fica como está, com o agente pausado.
   * Ausente = desligado, senão um deploy mudaria o que o job já faz nas
   * empresas que o ligaram.
   */
  const [despausarPreserva, setDespausarPreserva] = useState("disabled");
  const [loadingDespausarPreserva, setLoadingDespausarPreserva] =
    useState(false);
  const [loadingSupportAlert, setLoadingSupportAlert] = useState(false);
  const [loadingAssignmentAlert, setLoadingAssignmentAlert] = useState(false);
  /*
   * Loja com UM computador: o Aceitar pergunta quem vai atender, e as
   * respostas daquela conversa saem com o nome dessa pessoa. Nasce desligado —
   * numa loja com um computador por atendente, é um clique a mais em todo
   * aceite para nada.
   */
  const [escolherAtendente, setEscolherAtendente] = useState("disabled");
  // Finalizar com o card na raia "Em aberto" do Kanban. Nasce desligado.
  const [travaRaia, setTravaRaia] = useState("disabled");
  const [loadingTravaRaia, setLoadingTravaRaia] = useState(false);
  const [loadingEscolherAtendente, setLoadingEscolherAtendente] =
    useState(false);
  // Caixa "mover o card para a coluna de fechamento" no modal Finalizar.
  // Nasce desligada; desligada, finalizar com Ganho ainda move o card sozinho.
  // Presença no agendamento (02/12/2026): nasce desligado; tolerância 60 min.
  const [presenca, setPresenca] = useState("disabled");
  const [presencaMinutos, setPresencaMinutos] = useState("60");
  const [loadingPresenca, setLoadingPresenca] = useState(false);
  const [caixaFechamento, setCaixaFechamento] = useState("disabled");
  const [loadingCaixaFechamento, setLoadingCaixaFechamento] = useState(false);

  /*
   * Quem responde pelo painel assume o atendimento (FixIA -> Equipe). Nasce
   * desligado: onde o dono responde pelo celular, o eco da Coexistência conta
   * como resposta de pessoa e isto moveria a operação toda de uma vez.
   */
  // "Visualizou e não respondeu": minutos até o badge de não lida voltar.
  // Sem chave gravada = 10 (espelha o backend); "0" = desligado.
  const [naoLidaMinutos, setNaoLidaMinutos] = useState("10");
  const [loadingNaoLidaMinutos, setLoadingNaoLidaMinutos] = useState(false);
  const [assumirAoResponder, setAssumirAoResponder] = useState("enabled"); // 2026-10-17: ligado por padrão
  const [lidaSoPeloVendedor, setLidaSoPeloVendedor] = useState("disabled");
  const [loadingLidaSoPeloVendedor, setLoadingLidaSoPeloVendedor] = useState(false);
  const [loadingAssumirAoResponder, setLoadingAssumirAoResponder] =
    useState(false);

  /*
   * Rateio dos atendimentos novos. Os três nascem no lado conservador, e o do
   * meio é o caro: atribuir despacha `ticket.accepted`/`ticket.assigned`, que
   * mandam o agente de IA PAUSAR naquele contato. Em 14 das 16 empresas com
   * agente é o robô que atende primeiro — ligado por padrão, isto silenciaria
   * a IA em todo lead novo no dia do deploy.
   */
  const [distribuicao, setDistribuicao] = useState("disabled");
  const [loadingDistribuicao, setLoadingDistribuicao] = useState(false);
  const [distribuicaoPausa, setDistribuicaoPausa] = useState("disabled");
  const [loadingDistribuicaoPausa, setLoadingDistribuicaoPausa] =
    useState(false);
  const [distribuicaoStatus, setDistribuicaoStatus] = useState("pending");
  const [loadingDistribuicaoStatus, setLoadingDistribuicaoStatus] =
    useState(false);

  const [assinarAgente, setAssinarAgente] = useState("disabled");
  const [nomeAgente, setNomeAgente] = useState("");
  const [loadingAssinarAgente, setLoadingAssinarAgente] = useState(false);

  const { update } = useSettings();

  useEffect(() => {
    if (Array.isArray(settings) && settings.length) {
      const assignmentAlert = settings.find((s) => s.key === "assignmentAlert");
      if (assignmentAlert) {
        setAssignmentAlert(assignmentAlert.value);
      }

      const escolher = settings.find(
        (s) => s.key === "escolherAtendenteAoAceitar"
      );
      if (escolher) {
        setEscolherAtendente(escolher.value);
      }

      const travaDaRaia = settings.find(
        (s) => s.key === "bloquearFinalizarEmAberto"
      );
      if (travaDaRaia) setTravaRaia(travaDaRaia.value);

      const presencaSet = settings.find((s) => s.key === "presencaAgendamento");
      setPresenca(presencaSet?.value === "enabled" ? "enabled" : "disabled");
      const presencaMin = settings.find((s) => s.key === "presencaAgendamentoMinutos");
      if (presencaMin && /^[0-9]{2,4}$/.test(String(presencaMin.value))) {
        setPresencaMinutos(String(Number(presencaMin.value)));
      }

      const caixaFech = settings.find(
        (s) => s.key === "caixaMoverFechamentoAoFinalizar"
      );
      if (caixaFech) setCaixaFechamento(caixaFech.value);

      const assinar = settings.find((s) => s.key === "assinarMensagensDoAgente");
      if (assinar) setAssinarAgente(assinar.value);
      const nomeDoAgente = settings.find((s) => s.key === "nomeDoAgente");
      if (nomeDoAgente) setNomeAgente(nomeDoAgente.value || "");

      const naoLida = settings.find((s) => s.key === "unreadAfterViewMinutes");
      if (naoLida && /^[0-9]{1,4}$/.test(String(naoLida.value))) {
        setNaoLidaMinutos(String(Number(naoLida.value)));
      }

      const lidaVendedor = settings.find((s) => s.key === "lidaSoPeloVendedor");
      setLidaSoPeloVendedor(lidaVendedor?.value === "enabled" ? "enabled" : "disabled");
      const assumir = settings.find((s) => s.key === "assumirAoResponder");
      // Sem chave gravada = ligado (padrão desde 2026-10-17, espelha o backend).
      if (assumir) {
        setAssumirAoResponder(assumir.value === "disabled" ? "disabled" : "enabled");
      }

      const supportAlert = settings.find((s) => s.key === "supportAlert");
      if (supportAlert) {
        setSupportAlert(supportAlert.value);
      }

      const despausarAgente = settings.find(
        (s) => s.key === "despausarAgenteInativo"
      );
      if (despausarAgente) {
        setDespausarAgente(despausarAgente.value);
      }

      const encerrar = settings.find(
        (s) => s.key === "comandoEncerrarDevolveAgente"
      );
      if (encerrar) {
        setComandoEncerrar(encerrar.value);
      }

      const despausarHoras = settings.find(
        (s) => s.key === "despausarAgenteHoras"
      );
      if (despausarHoras && despausarHoras.value) {
        setDespausarHoras(despausarHoras.value);
      }
      const despausarMinutos = settings.find(
        (s) => s.key === "despausarAgenteMinutos"
      );
      if (despausarMinutos && String(despausarMinutos.value || "").trim()) {
        setDespausarHoras(String(despausarMinutos.value).trim());
        setDespausarUnidade("minutos");
      }
      const soCliente = settings.find(
        (s) => s.key === "despausarAgenteSoClienteEsperando"
      );
      if (soCliente) {
        setDespausarSoCliente(soCliente.value);
      }

      const osAgendar = settings.find((s) => s.key === "serviceOrderOnSchedule");
      if (osAgendar) {
        setOsAoAgendar(osAgendar.value);
      }

      const lembAtivo = settings.find((s) => s.key === "lembreteKanbanAtivo");
      if (lembAtivo) {
        setLembreteKanban(lembAtivo.value);
      }
      const lembCards = settings.find((s) => s.key === "lembreteKanbanCards");
      if (lembCards) {
        setLembreteCards(lembCards.value);
      }

      const lembHorario = settings.find(
        (s) => s.key === "lembreteKanbanHorario"
      );
      if (lembHorario && lembHorario.value) {
        setLembreteHorario(lembHorario.value);
      }

      const lembDias = settings.find((s) => s.key === "lembreteKanbanDias");
      if (lembDias && lembDias.value) {
        try {
          const arr = JSON.parse(lembDias.value);
          if (Array.isArray(arr) && arr.length) {
            setLembreteDias(arr.map(String));
          }
        } catch (e) {
          /* valor velho inválido: fica o padrão seg–sex */
        }
      }

      const lembParado = settings.find(
        (s) => s.key === "lembreteKanbanDiasParado"
      );
      if (lembParado && lembParado.value) {
        setLembreteDiasParado(lembParado.value);
      }

      const lembIgnoradas = settings.find(
        (s) => s.key === "lembreteKanbanColunasIgnoradas"
      );
      if (lembIgnoradas && lembIgnoradas.value) {
        try {
          const arr = JSON.parse(lembIgnoradas.value);
          if (Array.isArray(arr)) setLembreteIgnoradas(arr.map(Number));
        } catch (e) {
          /* valor inválido: nenhuma ignorada */
        }
      }

      const lembTexto = settings.find((s) => s.key === "lembreteKanbanTexto");
      if (lembTexto && lembTexto.value) {
        setLembreteTexto(lembTexto.value);
      }

      const tipoValor = settings.find((s) => s.key === CHAVE_TIPO_DO_VALOR);
      if (tipoValor) {
        setTipoDoValor(tipoValor.value);
      }

      const saudacao = settings.find((s) => s.key === "sendGreetingAccepted");
      if (saudacao) {
        setSaudacaoAceitar(saudacao.value);
      }

      const saudacaoMsg = settings.find(
        (s) => s.key === "greetingAcceptedMessage"
      );
      if (saudacaoMsg && saudacaoMsg.value) {
        setSaudacaoTexto(saudacaoMsg.value);
      }

      const comissao = settings.find((s) => s.key === "salesCommissionRate");
      if (comissao && comissao.value !== undefined && comissao.value !== null) {
        setComissaoPadrao(String(comissao.value));
      }


      const despausarPreserva = settings.find(
        (s) => s.key === "despausarAgentePreservaAtendente"
      );
      if (despausarPreserva) {
        setDespausarPreserva(despausarPreserva.value);
      }

      const distribuicao = settings.find(
        (s) => s.key === "distribuicaoAutomatica"
      );
      if (distribuicao) {
        setDistribuicao(distribuicao.value);
      }

      const distribuicaoPausa = settings.find(
        (s) => s.key === "distribuicaoPausaAgente"
      );
      if (distribuicaoPausa) {
        setDistribuicaoPausa(distribuicaoPausa.value);
      }

      const distribuicaoStatus = settings.find(
        (s) => s.key === "distribuicaoStatus"
      );
      if (distribuicaoStatus && distribuicaoStatus.value) {
        setDistribuicaoStatus(distribuicaoStatus.value);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  async function handleChangeAssignmentAlert(value) {
    setAssignmentAlert(value);
    setLoadingAssignmentAlert(true);
    await update({
      key: "assignmentAlert",
      value,
    });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingAssignmentAlert(false);
  }

  async function handleChangeTravaRaia(value) {
    setTravaRaia(value);
    setLoadingTravaRaia(true);
    await update({ key: "bloquearFinalizarEmAberto", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingTravaRaia(false);
  }

  async function handleChangePresenca(value) {
    setPresenca(value);
    setLoadingPresenca(true);
    await update({ key: "presencaAgendamento", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingPresenca(false);
  }

  async function handleChangePresencaMinutos(value) {
    setPresencaMinutos(value);
    setLoadingPresenca(true);
    await update({ key: "presencaAgendamentoMinutos", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingPresenca(false);
  }

  async function handleChangeCaixaFechamento(value) {
    setCaixaFechamento(value);
    setLoadingCaixaFechamento(true);
    await update({ key: "caixaMoverFechamentoAoFinalizar", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingCaixaFechamento(false);
  }

  async function handleChangeEscolherAtendente(value) {
    setEscolherAtendente(value);
    setLoadingEscolherAtendente(true);
    await update({ key: "escolherAtendenteAoAceitar", value });
    // Os botões Aceitar guardam o interruptor por 60 s; sem esquecer, quem
    // acabou de ligar clicaria em Aceitar e não veria o seletor.
    esquecerEscolhaDeAtendente();
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingEscolherAtendente(false);
  }

  async function handleChangeNaoLidaMinutos(value) {
    setNaoLidaMinutos(value);
    setLoadingNaoLidaMinutos(true);
    await update({ key: "unreadAfterViewMinutes", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingNaoLidaMinutos(false);
  }

  async function handleChangeLidaSoPeloVendedor(value) {
    setLidaSoPeloVendedor(value);
    setLoadingLidaSoPeloVendedor(true);
    await update({ key: "lidaSoPeloVendedor", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLidaSoPeloVendedor(false);
  }

  async function handleChangeAssumirAoResponder(value) {
    setAssumirAoResponder(value);
    setLoadingAssumirAoResponder(true);
    await update({ key: "assumirAoResponder", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingAssumirAoResponder(false);
  }

  async function handleChangeAssinarAgente(value) {
    setAssinarAgente(value);
    setLoadingAssinarAgente(true);
    await update({ key: "assinarMensagensDoAgente", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingAssinarAgente(false);
  }

  async function salvarNomeDoAgente() {
    setLoadingAssinarAgente(true);
    await update({ key: "nomeDoAgente", value: nomeAgente.trim() });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingAssinarAgente(false);
  }

  async function handleChangeSupportAlert(value) {
    setSupportAlert(value);
    setLoadingSupportAlert(true);
    await update({
      key: "supportAlert",
      value,
    });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingSupportAlert(false);
  }

  async function handleChangeDespausarAgente(value) {
    setDespausarAgente(value);
    setLoadingDespausarAgente(true);
    await update({
      key: "despausarAgenteInativo",
      value,
    });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDespausarAgente(false);
  }

  async function handleChangeComandoEncerrar(value) {
    setComandoEncerrar(value);
    setLoadingComandoEncerrar(true);
    await update({ key: "comandoEncerrarDevolveAgente", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingComandoEncerrar(false);
  }

  async function handleChangeDespausarPreserva(value) {
    setDespausarPreserva(value);
    setLoadingDespausarPreserva(true);
    await update({ key: "despausarAgentePreservaAtendente", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDespausarPreserva(false);
  }

  async function handleChangeDistribuicao(value) {
    setDistribuicao(value);
    setLoadingDistribuicao(true);
    await update({ key: "distribuicaoAutomatica", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDistribuicao(false);
  }

  async function handleChangeDistribuicaoPausa(value) {
    setDistribuicaoPausa(value);
    setLoadingDistribuicaoPausa(true);
    await update({ key: "distribuicaoPausaAgente", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDistribuicaoPausa(false);
  }

  async function handleChangeDistribuicaoStatus(value) {
    setDistribuicaoStatus(value);
    setLoadingDistribuicaoStatus(true);
    await update({ key: "distribuicaoStatus", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDistribuicaoStatus(false);
  }

  /*
   * O prazo é gravado ao SAIR do campo, não a cada tecla: digitar "12" passa
   * por "1", e salvar no caminho faria a empresa operar por um instante com um
   * prazo de uma hora.
   *
   * Valor fora da faixa é recusado com o motivo na tela e NÃO é gravado. O
   * servidor também recusa (e aí simplesmente não processa a empresa), mas
   * descobrir isso só pelo log do container seria caro — a pessoa acharia que
   * o interruptor está ligado e nada acontece.
   */
  async function handleChangeDespausarHoras(unidade = despausarUnidade) {
    const bruto = String(despausarHoras).trim();
    const n = Number(bruto);

    if (unidade === "minutos") {
      if (!Number.isInteger(n) || n < 5 || n > 10080) {
        setErroDespausarHoras("Informe um número inteiro de minutos, entre 5 e 10080.");
        return;
      }
    } else if (!Number.isInteger(n) || n < 1 || n > 168) {
      setErroDespausarHoras("Informe um número inteiro de horas, entre 1 e 168.");
      return;
    }

    setErroDespausarHoras("");
    setLoadingDespausarHoras(true);
    // Os minutos vencem as horas no servidor; voltar para horas LIMPA os
    // minutos, senão o valor antigo continuaria valendo.
    if (unidade === "minutos") {
      await update({ key: "despausarAgenteMinutos", value: String(n) });
    } else {
      await update({ key: "despausarAgenteHoras", value: String(n) });
      await update({ key: "despausarAgenteMinutos", value: "" });
    }
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDespausarHoras(false);
  }

  async function handleChangeDespausarSoCliente(value) {
    setDespausarSoCliente(value);
    setLoadingDespausarSoCliente(true);
    await update({ key: "despausarAgenteSoClienteEsperando", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDespausarSoCliente(false);
  }

  async function handleChangeLembreteKanban(value) {
    setLembreteKanban(value);
    setLoadingLembreteKanban(true);
    await update({ key: "lembreteKanbanAtivo", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteKanban(false);
  }

  async function handleChangeLembreteCards(value) {
    setLembreteCards(value);
    setLoadingLembreteCards(true);
    await update({ key: "lembreteKanbanCards", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteCards(false);
  }

  /*
   * O horário é gravado ao SAIR do campo. Formato "HH:MM"; fora disso o servidor
   * nunca dispara (o `estaNaHora` recusa horário ilegível), então recusamos aqui
   * com o motivo na tela — senão a pessoa ligaria e nada aconteceria.
   */
  async function handleChangeLembreteHorario() {
    const bruto = String(lembreteHorario).trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(bruto)) {
      setErroLembreteHorario("Informe um horário no formato HH:MM, ex.: 17:00.");
      return;
    }
    setErroLembreteHorario("");
    setLoadingLembreteHorario(true);
    await update({ key: "lembreteKanbanHorario", value: bruto });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteHorario(false);
  }

  async function handleChangeLembreteDias(dias) {
    setLembreteDias(dias);
    setLoadingLembreteDias(true);
    await update({ key: "lembreteKanbanDias", value: JSON.stringify(dias) });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteDias(false);
  }

  /*
   * Inteiro de 1 a 365. Fora disso o servidor cai no padrão 7 calado, então
   * recusamos aqui com o motivo.
   */
  async function handleChangeLembreteDiasParado() {
    const bruto = String(lembreteDiasParado).trim();
    const n = Number(bruto);
    if (!/^\d+$/.test(bruto) || n < 1 || n > 365) {
      setErroLembreteDiasParado("Informe um número inteiro de 1 a 365.");
      return;
    }
    setErroLembreteDiasParado("");
    setLoadingLembreteDiasParado(true);
    await update({ key: "lembreteKanbanDiasParado", value: String(n) });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteDiasParado(false);
  }

  async function handleChangeLembreteIgnoradas(ids) {
    setLembreteIgnoradas(ids);
    setLoadingLembreteIgnoradas(true);
    await update({
      key: "lembreteKanbanColunasIgnoradas",
      value: JSON.stringify(ids),
    });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteIgnoradas(false);
  }

  async function handleChangeLembreteTexto() {
    setLoadingLembreteTexto(true);
    await update({ key: "lembreteKanbanTexto", value: lembreteTexto.trim() });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingLembreteTexto(false);
  }

  /*
   * O % vai como texto e o servidor não o valida na gravação (o PUT de
   * Settings é genérico): quem valida ao LER é o helper comissaoDaVenda, que
   * trata lixo como "não configurado". Recusar aqui evita gravar um valor que
   * o servidor vai ignorar em silêncio.
   */
  async function handleChangeOsAoAgendar(value) {
    setOsAoAgendar(value);
    setLoadingOsAoAgendar(true);
    await update({ key: "serviceOrderOnSchedule", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingOsAoAgendar(false);
  }

  async function handleChangeTipoDoValor(value) {
    setTipoDoValor(value);
    setLoadingTipoDoValor(true);
    await update({ key: CHAVE_TIPO_DO_VALOR, value });
    atualizarCacheDoTipoDoValor(value === "enabled");
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingTipoDoValor(false);
  }

  async function handleChangeSaudacaoAceitar(value) {
    setSaudacaoAceitar(value);
    setLoadingSaudacaoAceitar(true);
    await update({ key: "sendGreetingAccepted", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingSaudacaoAceitar(false);
  }

  /*
   * O PUT de Settings é genérico e não valida nada — quem recusa o texto
   * grande demais é esta tela, e quem trata lixo ao LER é
   * `helpers/saudacaoAoAceitar` no servidor. Mesma divisão do % de comissão
   * logo abaixo.
   */
  async function handleChangeSaudacaoTexto() {
    const texto = String(saudacaoTexto || "");

    if (texto.trim().length > LIMITE_DA_SAUDACAO) {
      setErroSaudacaoTexto(
        `A saudação deve ter no máximo ${LIMITE_DA_SAUDACAO} caracteres.`
      );
      return;
    }

    setErroSaudacaoTexto("");
    setLoadingSaudacaoTexto(true);
    await update({ key: "greetingAcceptedMessage", value: texto.trim() });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingSaudacaoTexto(false);
  }

  async function handleChangeComissaoPadrao() {
    const bruto = String(comissaoPadrao).trim().replace(",", ".");
    const pct = bruto === "" ? null : Number(bruto);

    if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) {
      setErroComissaoPadrao("Informe um percentual entre 0 e 100, ou deixe em branco.");
      return;
    }

    setErroComissaoPadrao("");
    setLoadingComissaoPadrao(true);
    await update({
      key: "salesCommissionRate",
      value: pct === null ? "" : String(Math.round(pct * 100) / 100),
    });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingComissaoPadrao(false);
  }

  async function handleChangeTarifa(key, bruto) {
    const texto = String(bruto).trim().replace(",", ".");
    const valor = texto === "" ? null : Number(texto);

    // Em branco é "não configurado" (o popup mostra só a contagem). Um valor
    // tem de ser positivo — tarifa zero ou negativa não existe.
    if (valor !== null && (!Number.isFinite(valor) || valor <= 0)) {
      setErroTarifa("Informe um valor em R$ maior que zero, ou deixe em branco.");
      return;
    }

    setErroTarifa("");
    setLoadingTarifa(true);
    await update({ key, value: valor === null ? "" : texto });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingTarifa(false);
  }

  return (
    <>
      {/*-----------------ORDEM DE SERVIÇO-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="ORDEM DE SERVIÇO" />
        </Tabs>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={osAoAgendar === "enabled"}
                    onChange={(e) =>
                      handleChangeOsAoAgendar(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Criar a O.S. ao agendar"
              />
            <FormHelperText>
              {loadingOsAoAgendar
                ? i18n.t("settings.options.updating")
                : "Quando o cliente agenda — o agente preenche a Data de agendamento ou o card entra na coluna Agendado — a O.S. nasce sozinha, amarrada ao atendimento e ao contato, com aparelho e interesse da ficha e a data agendada como previsão. Uma por atendimento em andamento."}
            </FormHelperText>
          </FormControl>
        </Grid>
      </Grid>

      {/*-----------------COMISSÃO SOBRE VENDAS-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="COMISSÃO SOBRE VENDAS" />
        </Tabs>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="comissao-padrao"
              label="Comissão padrão sobre vendas (%)"
              type="number"
              value={comissaoPadrao}
              error={!!erroComissaoPadrao}
              inputProps={{ min: 0, max: 100, step: "0.01" }}
              onChange={(e) => {
                setComissaoPadrao(e.target.value);
                setErroComissaoPadrao("");
              }}
              onBlur={handleChangeComissaoPadrao}
            />
            <FormHelperText error={!!erroComissaoPadrao}>
              {erroComissaoPadrao ||
                (loadingComissaoPadrao
                  ? i18n.t("settings.options.updating")
                  : "Vale para o atendente sem % próprio no cadastro (Usuários). A venda fecha quando o card entra na coluna de fechamento com valor; o % é congelado nesse instante.")}
            </FormHelperText>
          </FormControl>
        </Grid>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={tipoDoValor === "enabled"}
                  onChange={(e) =>
                    handleChangeTipoDoValor(e.target.checked ? "enabled" : "disabled")
                  }
                />
              }
              label="Separar mensalidade de pagamento único"
            />
            <FormHelperText>
              {loadingTipoDoValor
                ? i18n.t("settings.options.updating")
                : "Ao lançar o valor do negócio, pergunta se é mensalidade ou pagamento único. O relatório de Fechamentos soma os dois separados. Deixe desligado se a empresa não vende assinatura."}
            </FormHelperText>
          </FormControl>
        </Grid>
      </Grid>

      {/*-----------------CUSTO DE CAMPANHA (META)-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="CUSTO DE CAMPANHA (META)" />
        </Tabs>
        <Grid xs={12} item>
          <FormHelperText>
            {tarifaEditavel
              ? "Tarifa por mensagem (R$) usada no custo das campanhas de TODAS as empresas. Só a Empresa 1 altera."
              : "Tarifa por mensagem (R$) definida pela plataforma. É a que aparece no custo estimado das campanhas e não pode ser alterada aqui."}
          </FormHelperText>
        </Grid>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="tarifa-marketing"
              label="Marketing (R$/msg)"
              type="number"
              value={tarifaMarketing}
              error={!!erroTarifa}
              disabled={!tarifaEditavel}
              inputProps={{ min: 0, step: "0.0001" }}
              onChange={(e) => {
                setTarifaMarketing(e.target.value);
                setErroTarifa("");
              }}
              onBlur={() =>
                tarifaEditavel &&
                handleChangeTarifa("campaignRateMarketing", tarifaMarketing)
              }
            />
          </FormControl>
        </Grid>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="tarifa-utility"
              label="Utilidade (R$/msg)"
              type="number"
              value={tarifaUtility}
              error={!!erroTarifa}
              disabled={!tarifaEditavel}
              inputProps={{ min: 0, step: "0.0001" }}
              onChange={(e) => {
                setTarifaUtility(e.target.value);
                setErroTarifa("");
              }}
              onBlur={() =>
                tarifaEditavel &&
                handleChangeTarifa("campaignRateUtility", tarifaUtility)
              }
            />
          </FormControl>
        </Grid>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="tarifa-auth"
              label="Autenticação (R$/msg)"
              type="number"
              value={tarifaAuth}
              error={!!erroTarifa}
              disabled={!tarifaEditavel}
              inputProps={{ min: 0, step: "0.0001" }}
              onChange={(e) => {
                setTarifaAuth(e.target.value);
                setErroTarifa("");
              }}
              onBlur={() =>
                tarifaEditavel &&
                handleChangeTarifa("campaignRateAuthentication", tarifaAuth)
              }
            />
          </FormControl>
        </Grid>
        <Grid xs={12} item>
          <FormHelperText error={!!erroTarifa}>
            {erroTarifa ||
              (loadingTarifa ? i18n.t("settings.options.updating") : "")}
          </FormHelperText>
        </Grid>
      </Grid>

      {/*-----------------SAUDAÇÃO AO ACEITAR-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="SAUDAÇÃO AO ACEITAR" />
        </Tabs>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={saudacaoAceitar === "enabled"}
                    onChange={(e) =>
                      handleChangeSaudacaoAceitar(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Enviar saudação ao aceitar"
              />
            <FormHelperText>
              {loadingSaudacaoAceitar
                ? i18n.t("settings.options.updating")
                : "Quando o atendente clica em Aceitar, o cliente recebe a apresentação dele. Não vale para o aceite pelo celular nem para a distribuição automática — ali ninguém clicou. Fora da janela de 24h a mensagem não sai, e o aceite acontece do mesmo jeito."}
            </FormHelperText>
          </FormControl>
        </Grid>
        <Grid xs={12} sm={12} md={8} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="saudacao-texto"
              label="Texto padrão da saudação"
              multiline
              minRows={3}
              value={saudacaoTexto}
              error={!!erroSaudacaoTexto}
              onChange={(e) => {
                setSaudacaoTexto(e.target.value);
                setErroSaudacaoTexto("");
              }}
              onBlur={handleChangeSaudacaoTexto}
              placeholder="{{ms}} {{firstName}}! Meu nome é {{atendente}} e vou prosseguir com seu atendimento."
            />
            <FormHelperText error={!!erroSaudacaoTexto}>
              {erroSaudacaoTexto ||
                (loadingSaudacaoTexto
                  ? i18n.t("settings.options.updating")
                  : "Variáveis: {{ms}} (Bom dia/Boa tarde/Boa noite), {{firstName}} e {{name}} (o cliente), {{atendente}} e {{primeiroNomeAtendente}} (quem aceitou). Quem quiser um texto próprio escreve no cadastro dele, em Usuários — o do atendente vence este.")}
            </FormHelperText>
            {/* Ligado e em branco é um estado que NÃO dá erro e não manda
                nada. Ele é legítimo — a empresa pode ter posto a saudação no
                cadastro de cada atendente —, e por isso a tela avisa em vez de
                recusar. Sem esta linha, o admin ligaria o interruptor, não
                veria mensagem nenhuma sair e procuraria defeito no envio. */}
            {saudacaoAceitar === "enabled" && !String(saudacaoTexto).trim() && (
              <FormHelperText style={{ color: "#B26A00" }}>
                Sem texto padrão, só os atendentes que tiverem saudação própria
                no cadastro (Usuários) vão mandar alguma coisa.
              </FormHelperText>
            )}
          </FormControl>
        </Grid>
      </Grid>

      {/*-----------------PESQUISA DE SATISFAÇÃO-----------------*/}
      <PesquisaDeSatisfacao
        settings={settings}
        tabClassName={classes.tab}
        selectClassName={classes.selectContainer}
      />

      {/*-----------------ATRIBUIÇÃO DE ATENDIMENTO-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="ATRIBUIÇÃO DE ATENDIMENTO" />
        </Tabs>
        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={assignmentAlert === "enabled"}
                    onChange={(e) =>
                      handleChangeAssignmentAlert(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Avisar quem recebe o atendimento"
              />
            <FormHelperText>
              {loadingAssignmentAlert
                ? i18n.t("settings.options.updating")
                : "Popup no painel do atendente quando um atendimento passa a ser dele — por transferência ou por automação do Kanban. Nunca avisa quem fez a ação."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={escolherAtendente === "enabled"}
                    onChange={(e) =>
                      handleChangeEscolherAtendente(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Escolher o atendente ao aceitar"
              />
            <FormHelperText>
              {loadingEscolherAtendente
                ? i18n.t("settings.options.updating")
                : "Para a loja com um computador só. Ao clicar em Aceitar, abre a lista de usuários para escolher quem vai atender; o atendimento fica no nome dessa pessoa e as respostas daquela conversa saem assinadas por ela. Ligado, a aba Equipe passa a mostrar os atendimentos de todos — o computador do balcão responde por qualquer pessoa."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={presenca === "enabled"}
                    onChange={(e) =>
                      handleChangePresenca(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Registrar presença no agendamento"
              />
            <FormHelperText>
              {loadingPresenca
                ? i18n.t("settings.options.updating")
                : "O card na coluna Agendado ganha o botão Registrar presença. Se a hora marcada passa, mais a tolerância, sem presença registrada (nem O.S. aberta para o cliente), o card vai sozinho para Não compareceu — e a automação dessa coluna roda. 30 minutos antes, quem cuida do atendimento recebe um aviso. 'De manhã' vence às 12:00 e 'à tarde' às 18:00; card sem horário não é movido. Vale só para horários que vencem depois de ligar."}
            </FormHelperText>
          </FormControl>
        </Grid>

        {presenca === "enabled" && (
          <Grid xs={12} sm={6} md={4} item>
            <FormControl className={classes.selectContainer}>
              <InputLabel id="presenca-minutos-label">
                Tolerância para registrar presença
              </InputLabel>
              <Select
                labelId="presenca-minutos-label"
                value={presencaMinutos}
                onChange={(e) => handleChangePresencaMinutos(e.target.value)}
              >
                <MenuItem value={"30"}>30 minutos depois do horário</MenuItem>
                <MenuItem value={"60"}>1 hora depois do horário</MenuItem>
                <MenuItem value={"90"}>1 hora e meia depois do horário</MenuItem>
                <MenuItem value={"120"}>2 horas depois do horário</MenuItem>
                <MenuItem value={"180"}>3 horas depois do horário</MenuItem>
                <MenuItem value={"240"}>4 horas depois do horário</MenuItem>
              </Select>
              <FormHelperText>
                Quanto tempo depois da hora marcada o card ainda espera a presença antes de ir para Não compareceu.
              </FormHelperText>
            </FormControl>
          </Grid>
        )}

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={caixaFechamento === "enabled"}
                    onChange={(e) =>
                      handleChangeCaixaFechamento(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Caixa 'mover o card para a coluna de fechamento' ao finalizar"
              />
            <FormHelperText>
              {loadingCaixaFechamento
                ? i18n.t("settings.options.updating")
                : "No modal de Finalizar, mostra uma caixa para mandar o card à coluna de fechamento do funil. DESLIGADO (padrão): a caixa não aparece e finalizar com o motivo 'Ganho' já move o card sozinho. Ligue só onde a equipe quer decidir isso na hora de finalizar."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={travaRaia === "enabled"}
                    onChange={(e) =>
                      handleChangeTravaRaia(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Não finalizar com o card em Em aberto"
              />
            <FormHelperText>
              {loadingTravaRaia
                ? i18n.t("settings.options.updating")
                : "A coluna Em aberto do Kanban conta como uma etapa. Ligado, quem tenta finalizar um atendimento cujo card ainda está nela vê um aviso pedindo para mover o card para outra coluna antes — e pode mover ali mesmo. O fechamento automático e as automações não são afetados."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={assumirAoResponder === "enabled"}
                    onChange={(e) =>
                      handleChangeAssumirAoResponder(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Responder assume o atendimento"
              />
            <FormHelperText>
              {loadingAssumirAoResponder
                ? i18n.t("settings.options.updating")
                : "Ligado por padrão. Quem responde pelo painel um atendimento sem dono (na FixIA ou com o agente de IA atendendo) passa a ser o atendente dele: vai para a aba Equipe, com a foto no card, e o agente de IA é pausado naquele contato. Resposta pelo celular marca o card como Assumido no WA. Desligue só se não quiser que responder assuma."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={lidaSoPeloVendedor === "enabled"}
                  onChange={(e) =>
                    handleChangeLidaSoPeloVendedor(e.target.checked ? "enabled" : "disabled")
                  }
                />
              }
              label="Só marcar como lida quando o vendedor responder"
            />
            <FormHelperText>
              {loadingLidaSoPeloVendedor
                ? i18n.t("settings.options.updating")
                : "Ligado, abrir, aceitar ou transferir a conversa não tira o contador de não lidas: ele só some quando uma pessoa responde (pelo painel ou pelo celular) ou alguém clica em Marcar como lida (no card ou no menu da conversa). Resposta do agente de IA nunca marca como lida."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <InputLabel id="nao-lida-minutos-label">
              Visualizou e não respondeu
            </InputLabel>
            <Select
              labelId="nao-lida-minutos-label"
              value={naoLidaMinutos}
              onChange={(e) => handleChangeNaoLidaMinutos(e.target.value)}
            >
              <MenuItem value={"0"}>Desligado</MenuItem>
              <MenuItem value={"5"}>Volta a não lida em 5 minutos</MenuItem>
              <MenuItem value={"10"}>Volta a não lida em 10 minutos</MenuItem>
              <MenuItem value={"15"}>Volta a não lida em 15 minutos</MenuItem>
              <MenuItem value={"30"}>Volta a não lida em 30 minutos</MenuItem>
              <MenuItem value={"60"}>Volta a não lida em 1 hora</MenuItem>
            </Select>
            <FormHelperText>
              {loadingNaoLidaMinutos
                ? i18n.t("settings.options.updating")
                : "Quem abre uma conversa em que o cliente falou por último e não responde (nem a pessoa nem o agente de IA) vê o atendimento voltar a não lido depois desse tempo. Para não voltar, use Marcar como lida no menu da conversa."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={assinarAgente === "enabled"}
                  onChange={(e) =>
                    handleChangeAssinarAgente(e.target.checked ? "enabled" : "disabled")
                  }
                />
              }
              label="Assinar as mensagens do agente de IA"
            />
            <TextField
              size="small"
              variant="outlined"
              margin="dense"
              label="Nome do agente"
              placeholder="Ex.: Lia"
              value={nomeAgente}
              onChange={(e) => setNomeAgente(e.target.value)}
              onBlur={salvarNomeDoAgente}
              disabled={assinarAgente !== "enabled"}
              inputProps={{ maxLength: 40 }}
            />
            <FormHelperText>
              {loadingAssinarAgente
                ? i18n.t("settings.options.updating")
                : "Ligado, o que o agente responde sai com o nome dele em negrito na primeira linha, como a assinatura do atendente. Sem nome preenchido, não assina."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={supportAlert === "enabled"}
                    onChange={(e) =>
                      handleChangeSupportAlert(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Avisar a equipe quando um atendimento vai para o Suporte"
              />
            <FormHelperText>
              {loadingSupportAlert
                ? i18n.t("settings.options.updating")
                : "Popup para TODOS os usuários da empresa quando um card entra na coluna Suporte — a fila de handoff do agente de IA. Ninguém é dono ainda, por isso o aviso é para todos; quem pegar clica em Aceitar. Não avisa quem moveu o card."}
            </FormHelperText>
          </FormControl>
        </Grid>
      </Grid>

      {/*-----------------DISTRIBUIÇÃO AUTOMÁTICA-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="DISTRIBUIÇÃO AUTOMÁTICA" />
        </Tabs>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={distribuicao === "enabled"}
                    onChange={(e) =>
                      handleChangeDistribuicao(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Distribuir os atendimentos novos"
              />
            <FormHelperText>
              {loadingDistribuicao
                ? i18n.t("settings.options.updating")
                : "Na PRIMEIRA mensagem de um contato novo, o atendimento já nasce com dono, na proporção configurada abaixo. Conversa reaberta não é redistribuída — quem volta a escrever continua com quem já o atendia."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={distribuicaoPausa === "enabled"}
                  disabled={distribuicao !== "enabled"}
                    onChange={(e) =>
                      handleChangeDistribuicaoPausa(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Ao distribuir, pausar o agente de IA"
              />
            <FormHelperText>
              {loadingDistribuicaoPausa
                ? i18n.t("settings.options.updating")
                : "Pausando, a IA não responde nenhum lead novo — a pessoa atende desde a primeira mensagem. Só ligue se a equipe atende de verdade; onde o agente atende primeiro, isso o cala em todas as conversas."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <InputLabel id="distribuicao-status-label">
              Em que aba o atendimento nasce
            </InputLabel>
            <Select
              labelId="distribuicao-status-label"
              value={distribuicaoStatus}
              disabled={distribuicao !== "enabled"}
              onChange={async (e) => {
                handleChangeDistribuicaoStatus(e.target.value);
              }}
            >
              <MenuItem value={"pending"}>FixIA, já com dono</MenuItem>
              <MenuItem value={"open"}>Equipe, do atendente</MenuItem>
            </Select>
            <FormHelperText>
              {loadingDistribuicaoStatus
                ? i18n.t("settings.options.updating")
                : "Em FixIA o card fica na fila de todos, com o nome de quem vai pegar. Em Equipe ele vai direto para o atendente — e a aba Equipe mostra a cada um só o que é dele, então um lead que a pessoa não olhar fica invisível para o resto."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={12} md={12} item>
          <DistribuicaoAutomatica />
        </Grid>
      </Grid>

      {/*-----------------WEBHOOK DE AUTOMAÇÃO (IA)-----------------*/}
      <Grid spacing={3} container
        style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="AUTOMAÇÃO (IA)" />
        </Tabs>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={despausarAgente === "enabled"}
                    onChange={(e) =>
                      handleChangeDespausarAgente(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Devolver para a fila e despausar a IA"
              />
            <FormHelperText>
              {loadingDespausarAgente
                ? i18n.t("settings.options.updating")
                : "Atendimento em Equipe sem nenhuma mensagem pelo prazo abaixo volta para FixIA, e o agente de IA é retomado naquele contato: se o cliente estava esperando resposta, o agente responde na hora. Nada é enviado ao cliente. Ao ligar, os atendimentos já parados voltam aos poucos, 50 a cada 2 minutos."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <div style={{ display: "flex", gap: 8 }}>
              <TextField
                id="despausar-agente-horas"
                label="Tempo sem interação"
                type="number"
                value={despausarHoras}
                disabled={despausarAgente !== "enabled"}
                error={!!erroDespausarHoras}
                inputProps={
                  despausarUnidade === "minutos"
                    ? { min: 5, max: 10080 }
                    : { min: 1, max: 168 }
                }
                onChange={(e) => {
                  setDespausarHoras(e.target.value);
                  setErroDespausarHoras("");
                }}
                onBlur={() => handleChangeDespausarHoras()}
                style={{ flex: 1 }}
              />
              <TextField
                select
                label="Unidade"
                value={despausarUnidade}
                disabled={despausarAgente !== "enabled"}
                onChange={(e) => {
                  setDespausarUnidade(e.target.value);
                  setErroDespausarHoras("");
                  handleChangeDespausarHoras(e.target.value);
                }}
                style={{ width: 110 }}
              >
                <MenuItem value="minutos">minutos</MenuItem>
                <MenuItem value="horas">horas</MenuItem>
              </TextField>
            </div>
            <FormHelperText error={!!erroDespausarHoras}>
              {erroDespausarHoras ||
                (loadingDespausarHoras
                  ? i18n.t("settings.options.updating")
                  : "Conta a partir da última mensagem da conversa. Padrão 3 horas; de 5 minutos a uma semana. A conferência roda a cada 2 minutos.")}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={despausarSoCliente === "enabled"}
                    disabled={despausarAgente !== "enabled"}
                    onChange={(e) =>
                      handleChangeDespausarSoCliente(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Só quando o cliente está esperando resposta"
              />
            <FormHelperText>
              {loadingDespausarSoCliente
                ? i18n.t("settings.options.updating")
                : "Ligado: só volta para a IA o atendimento em que o CLIENTE mandou a última mensagem e ninguém da equipe respondeu no prazo. Se foi a equipe que falou por último (o cliente é que está demorando), o atendimento fica com ela. Recomendado para prazos curtos, de minutos."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={despausarPreserva === "enabled"}
                  disabled={despausarAgente !== "enabled"}
                    onChange={(e) =>
                      handleChangeDespausarPreserva(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Manter com o vendedor atribuído (a IA continua pausada)"
              />
            <FormHelperText>
              {loadingDespausarPreserva
                ? i18n.t("settings.options.updating")
                : "Vale para o atendimento que tem alguém da equipe como responsável. Com \"Manter\", ele fica em Equipe no nome dessa pessoa e o agente não é retomado; só os atendimentos sem responsável voltam para a fila. Atendimento aceito pelo celular não tem responsável e continua voltando."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={comandoEncerrar === "enabled"}
                    onChange={(e) =>
                      handleChangeComandoEncerrar(e.target.checked ? "enabled" : "disabled")
                    }
                  />
                }
                label="Comando /encerrar devolve para a IA"
              />
            <FormHelperText>
              {loadingComandoEncerrar
                ? i18n.t("settings.options.updating")
                : "Ativado: quem digitar só /encerrar na conversa devolve o atendimento para a aba FixIA (como o botão Devolver para a fila) e o agente de IA volta a responder aquele contato. A mensagem NÃO é enviada ao cliente e o atendimento não é finalizado. Desativado: /encerrar é enviado ao cliente como texto comum."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={12} md={12} item>
          {/* Era um campo de texto único. Virou lista com "Adicionar" porque
              cada conexão pode ter o webhook dela — ver o componente. */}
          <AutomationWebhooks />
        </Grid>
      </Grid>

      {/*-----------------LEMBRETE DO KANBAN-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="LEMBRETE DO KANBAN" />
        </Tabs>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={lembreteKanban === "enabled"}
                  onChange={(e) =>
                    handleChangeLembreteKanban(
                      e.target.checked ? "enabled" : "disabled"
                    )
                  }
                />
              }
              label="Lembrar de atualizar o Kanban"
            />
            <FormHelperText>
              {loadingLembreteKanban
                ? i18n.t("settings.options.updating")
                : "Nos dias e no horário abaixo, todo mundo com o painel aberto recebe um aviso no meio da tela com as colunas que têm cards parados (quantos, há quanto tempo o mais antigo está lá, e se já apareciam no aviso anterior). Colunas de fechamento e de perda ficam de fora. O aviso exige ser fechado. Nasce desligado."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={lembreteCards === "enabled"}
                  disabled={lembreteKanban !== "enabled"}
                  onChange={(e) =>
                    handleChangeLembreteCards(
                      e.target.checked ? "enabled" : "disabled"
                    )
                  }
                />
              }
              label="Mostrar os cards de cada atendente, com botões"
            />
            <FormHelperText>
              {loadingLembreteCards
                ? i18n.t("settings.options.updating")
                : "Em vez do resumo por coluna, cada pessoa recebe até 5 cards parados DELA, com botões para dizer o que aconteceu (agendou, fechou, não fechou, ainda negociando) sem ir ao quadro. Mover pelo aviso vale como arrastar o card: conversões, O.S. e automações da coluna rodam igual. Card sem atendente vai para os administradores, que também veem a contagem por atendente. Quem não tem card parado não recebe aviso."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="lembrete-kanban-horario"
              label="Horário"
              type="time"
              value={lembreteHorario}
              disabled={lembreteKanban !== "enabled"}
              error={!!erroLembreteHorario}
              inputProps={{ step: 60 }}
              InputLabelProps={{ shrink: true }}
              onChange={(e) => {
                setLembreteHorario(e.target.value);
                setErroLembreteHorario("");
              }}
              onBlur={handleChangeLembreteHorario}
            />
            <FormHelperText error={!!erroLembreteHorario}>
              {erroLembreteHorario ||
                (loadingLembreteHorario
                  ? i18n.t("settings.options.updating")
                  : "No fuso de Brasília. Ex.: 17:00, um pouco antes do fim do expediente.")}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <InputLabel id="lembrete-kanban-dias">Dias</InputLabel>
            <Select
              labelId="lembrete-kanban-dias"
              multiple
              value={lembreteDias}
              disabled={lembreteKanban !== "enabled"}
              onChange={(e) => handleChangeLembreteDias(e.target.value)}
              renderValue={(sel) =>
                DIAS_DO_LEMBRETE.filter((d) => sel.includes(d.valor))
                  .map((d) => d.rotulo)
                  .join(", ")
              }
            >
              {DIAS_DO_LEMBRETE.map((d) => (
                <MenuItem key={d.valor} value={d.valor}>
                  {d.rotulo}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {loadingLembreteDias
                ? i18n.t("settings.options.updating")
                : "Padrão: de segunda a sexta."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={6} md={4} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="lembrete-kanban-dias-parado"
              label="Card parado há mais de (dias)"
              type="number"
              value={lembreteDiasParado}
              disabled={lembreteKanban !== "enabled"}
              error={!!erroLembreteDiasParado}
              inputProps={{ min: 1, max: 365, step: 1 }}
              onChange={(e) => {
                setLembreteDiasParado(e.target.value);
                setErroLembreteDiasParado("");
              }}
              onBlur={handleChangeLembreteDiasParado}
            />
            <FormHelperText error={!!erroLembreteDiasParado}>
              {erroLembreteDiasParado ||
                (loadingLembreteDiasParado
                  ? i18n.t("settings.options.updating")
                  : "Conta o tempo na coluna. Padrão: 7 dias.")}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={12} md={8} item>
          <FormControl className={classes.selectContainer}>
            <InputLabel id="lembrete-kanban-ignoradas">
              Colunas fora do aviso
            </InputLabel>
            <Select
              labelId="lembrete-kanban-ignoradas"
              multiple
              value={lembreteIgnoradas}
              disabled={lembreteKanban !== "enabled"}
              onChange={(e) => handleChangeLembreteIgnoradas(e.target.value)}
              renderValue={(sel) =>
                colunasDoKanban
                  .filter((c) => sel.includes(c.id))
                  .map((c) => c.rotulo)
                  .join(", ")
              }
            >
              {colunasDoKanban.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.rotulo}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {loadingLembreteIgnoradas
                ? i18n.t("settings.options.updating")
                : "Colunas em que o card fica parado de propósito (ex.: Ativo, Inativo). Fechamento e perda já ficam de fora."}
            </FormHelperText>
          </FormControl>
        </Grid>

        <Grid xs={12} sm={12} md={12} item>
          <FormControl className={classes.selectContainer}>
            <TextField
              id="lembrete-kanban-texto"
              label="Texto do aviso (opcional)"
              multiline
              rows={2}
              value={lembreteTexto}
              disabled={lembreteKanban !== "enabled"}
              placeholder="O Kanban precisa ser atualizado antes do fim do expediente. Mova os cards para a etapa em que cada atendimento realmente está."
              onChange={(e) => setLembreteTexto(e.target.value)}
              onBlur={handleChangeLembreteTexto}
            />
            <FormHelperText>
              {loadingLembreteTexto
                ? i18n.t("settings.options.updating")
                : "Vai quando não há nenhum card parado. Em branco, usa o texto padrão."}
            </FormHelperText>
          </FormControl>
        </Grid>
      </Grid>

      {/*-----------------LIGAR PELO CELULAR (ntfy)-----------------*/}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Tabs
          indicatorColor="primary"
          textColor="primary"
          scrollButtons="on"
          variant="scrollable"
          className={classes.tab}
        >
          <Tab label="LIGAR PELO CELULAR (ntfy)" />
        </Tabs>

        <Grid xs={12} sm={12} md={12} item>
          <NtfyIntegrationCard />
        </Grid>
      </Grid>

      {/*-----------------TELEFONIA-----------------
          O cartão desenha o próprio título e some inteiro enquanto não houver
          provedor de telefonia disponível no servidor. */}
      <Grid spacing={3} container style={{ marginBottom: 10 }}>
        <Grid xs={12} sm={12} md={12} item>
          <VoipIntegrationCard />
        </Grid>
      </Grid>
    </>
  );
}
