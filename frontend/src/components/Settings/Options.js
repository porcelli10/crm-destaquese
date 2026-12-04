import React, { useEffect, useState } from "react";

import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import api from "../../services/api";
import useSettings from "../../hooks/useSettings";
import { CHAVE_TIPO_DO_VALOR, atualizarCacheDoTipoDoValor } from "../../hooks/useTipoDoValor";
import { toast } from 'react-toastify';
import { i18n } from "../../translate/i18n";
import AutomationWebhooks from "./AutomationWebhooks";
import DistribuicaoAutomatica from "./DistribuicaoAutomatica";
import PesquisaDeSatisfacao from "./PesquisaDeSatisfacao";
import { PainelDeOpcoes, Secao, Opcao, Bloco } from "./LayoutDeOpcoes";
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

export default function Options(props) {
  /*
   * `scheduleTypeChanged` saiu junto com o seletor "Gerenciamento de
   * Expediente" (2026-09-03): ele existia para o SettingsCustom reexibir a aba
   * Horários no mesmo instante em que o valor mudava aqui. Sem o seletor não há
   * o que avisar.
   */
  const { settings } = props;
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
  const [despausarIaResponde, setDespausarIaResponde] = useState("disabled");
  const [loadingDespausarIaResponde, setLoadingDespausarIaResponde] = useState(false);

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
  // Só o dono puxa e responde o atendimento. Ausente = desligado (2026-12-03).
  const [travaDoDono, setTravaDoDono] = useState("disabled");
  const [loadingTravaDoDono, setLoadingTravaDoDono] = useState(false);
  // Participantes e nota interna (2026-12-04). Os dois nascem desligados.
  const [participantes, setParticipantes] = useState("disabled");
  const [loadingParticipantes, setLoadingParticipantes] = useState(false);
  const [notaInterna, setNotaInterna] = useState("disabled");
  const [loadingNotaInterna, setLoadingNotaInterna] = useState(false);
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
  /*
   * Colunas escolhidas para a presença: [{origem, destino}] (ids de coluna).
   * Linha pela metade fica só na tela; grava-se só o que está completo.
   * Vazio = a regra automática (Agendado → Não compareceu do mesmo funil).
   */
  const [presencaRegras, setPresencaRegras] = useState([]);
  // Opções do popup do botão (2026-12-03): [{ nome, destino }].
  const [presencaOpcoes, setPresencaOpcoes] = useState([]);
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
  // Aviso de conversa sem resposta (sem o agente): nasce desligado; prazo 5 min, som repete a cada 5.
  const [avisoSemResposta, setAvisoSemResposta] = useState("disabled");
  const [avisoSemRespostaMinutos, setAvisoSemRespostaMinutos] = useState("5");
  const [avisoSemRespostaRepetir, setAvisoSemRespostaRepetir] = useState("5");
  const [loadingAvisoSemResposta, setLoadingAvisoSemResposta] = useState(false);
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

      const participantesSetting = settings.find(
        (s) => s.key === "participantesNoAtendimento"
      );
      if (participantesSetting) setParticipantes(participantesSetting.value);
      const notaSetting = settings.find((s) => s.key === "notaInternaNaConversa");
      if (notaSetting) setNotaInterna(notaSetting.value);

      const escolher = settings.find(
        (s) => s.key === "escolherAtendenteAoAceitar"
      );
      if (escolher) {
        setEscolherAtendente(escolher.value);
      }

      const travaDono = settings.find(
        (s) => s.key === "travarAtendimentoDeOutro"
      );
      setTravaDoDono(travaDono?.value === "enabled" ? "enabled" : "disabled");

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
      const presencaOpc = settings.find((s) => s.key === "presencaAgendamentoOpcoes");
      try {
        const lista = JSON.parse(presencaOpc?.value || "[]");
        setPresencaOpcoes(
          Array.isArray(lista)
            ? lista.map((o) => ({ nome: String(o?.nome || ""), destino: Number(o?.destino) || "" }))
            : []
        );
      } catch (e) {
        setPresencaOpcoes([]);
      }
      const presencaReg = settings.find((s) => s.key === "presencaAgendamentoRegras");
      try {
        const lista = JSON.parse(presencaReg?.value || "[]");
        setPresencaRegras(
          Array.isArray(lista)
            ? lista
                .filter((r) => r && r.origem && r.destino)
                .map((r) => ({ origem: Number(r.origem), destino: Number(r.destino) }))
            : []
        );
      } catch (e) {
        setPresencaRegras([]);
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

      const semResp = settings.find((s) => s.key === "avisoSemResposta");
      setAvisoSemResposta(semResp?.value === "enabled" ? "enabled" : "disabled");
      const semRespMin = settings.find((s) => s.key === "avisoSemRespostaMinutos");
      if (semRespMin && /^[0-9]{1,3}$/.test(String(semRespMin.value))) {
        setAvisoSemRespostaMinutos(String(Number(semRespMin.value)));
      }
      const semRespRep = settings.find((s) => s.key === "avisoSemRespostaRepetir");
      if (semRespRep && /^[0-9]{1,2}$/.test(String(semRespRep.value))) {
        setAvisoSemRespostaRepetir(String(Number(semRespRep.value)));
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
      const iaResponde = settings.find(
        (s) => s.key === "despausarAgenteIaResponde"
      );
      if (iaResponde) {
        setDespausarIaResponde(iaResponde.value);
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

  async function salvarPresencaRegras(lista) {
    setPresencaRegras(lista);
    const completas = lista.filter((r) => r.origem && r.destino && r.origem !== r.destino);
    const anteriores = presencaRegras.filter((r) => r.origem && r.destino && r.origem !== r.destino);
    if (JSON.stringify(completas) === JSON.stringify(anteriores)) return;
    setLoadingPresenca(true);
    await update({ key: "presencaAgendamentoRegras", value: JSON.stringify(completas) });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingPresenca(false);
  }

  async function salvarPresencaOpcoes(lista) {
    setPresencaOpcoes(lista);
    const limpas = lista
      .map((o) => ({ nome: String(o.nome || "").trim(), destino: Number(o.destino) || null }))
      .filter((o) => o.nome);
    setLoadingPresenca(true);
    await update({ key: "presencaAgendamentoOpcoes", value: JSON.stringify(limpas) });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingPresenca(false);
  }

  function alterarRegraDaPresenca(indice, campo, valor) {
    salvarPresencaRegras(
      presencaRegras.map((r, i) => (i === indice ? { ...r, [campo]: Number(valor) || "" } : r))
    );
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

  async function handleChangeParticipantes(value) {
    setParticipantes(value);
    setLoadingParticipantes(true);
    await update({ key: "participantesNoAtendimento", value });
    esquecerEscolhaDeAtendente();
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingParticipantes(false);
  }

  async function handleChangeNotaInterna(value) {
    setNotaInterna(value);
    setLoadingNotaInterna(true);
    await update({ key: "notaInternaNaConversa", value });
    // O campo da conversa guarda as opções por 60 s.
    esquecerEscolhaDeAtendente();
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingNotaInterna(false);
  }

  async function handleChangeTravaDoDono(value) {
    setTravaDoDono(value);
    setLoadingTravaDoDono(true);
    await update({ key: "travarAtendimentoDeOutro", value });
    esquecerEscolhaDeAtendente();
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingTravaDoDono(false);
  }

  async function handleChangeNaoLidaMinutos(value) {
    setNaoLidaMinutos(value);
    setLoadingNaoLidaMinutos(true);
    await update({ key: "unreadAfterViewMinutes", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingNaoLidaMinutos(false);
  }

  async function salvarAvisoSemResposta(key, value, setter) {
    setter(value);
    setLoadingAvisoSemResposta(true);
    await update({ key, value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingAvisoSemResposta(false);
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

  async function handleChangeDespausarIaResponde(value) {
    setDespausarIaResponde(value);
    setLoadingDespausarIaResponde(true);
    await update({ key: "despausarAgenteIaResponde", value });
    toast.success(i18n.t("settings.options.toasts.success"));
    setLoadingDespausarIaResponde(false);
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

  // Interruptor padrão das linhas: liga = "enabled", desliga = "disabled".
  const interruptor = (valor, aoMudar, titulo, desabilitado = false) => (
    <Switch
      color="primary"
      checked={valor === "enabled"}
      disabled={desabilitado}
      inputProps={{ "aria-label": titulo }}
      onChange={(e) => aoMudar(e.target.checked ? "enabled" : "disabled")}
    />
  );

  const SECOES = [
    { id: "atendimento", titulo: "Atendimento" },
    { id: "ia", titulo: "Agente de IA" },
    { id: "distribuicao", titulo: "Distribuição automática" },
    { id: "kanban", titulo: "Kanban" },
    { id: "vendas", titulo: "Vendas e comissão" },
    { id: "os", titulo: "Ordem de serviço" },
    { id: "pesquisa", titulo: "Pesquisa de satisfação" },
    { id: "campanhas", titulo: "Campanhas" },
    { id: "telefonia", titulo: "Telefonia" },
  ];

  return (
    <PainelDeOpcoes secoes={SECOES}>
      {/*---------------- ATENDIMENTO ----------------*/}
      <Secao id="atendimento" titulo="Atendimento" descricao="Como os atendimentos chegam, são aceitos e lidos pela equipe.">
        <Opcao
          titulo="Avisar quem recebe o atendimento"
          descricao="Popup no painel do atendente quando um atendimento passa a ser dele — por transferência ou por automação do Kanban. Nunca avisa quem fez a ação."
          salvando={loadingAssignmentAlert}
          controle={interruptor(assignmentAlert, handleChangeAssignmentAlert, "Avisar quem recebe o atendimento")}
        />
        <Opcao
          titulo="Escolher o atendente ao aceitar"
          descricao="Para a loja com um computador só. Ao clicar em Aceitar, abre a lista de usuários para escolher quem vai atender; o atendimento fica no nome dessa pessoa e as respostas daquela conversa saem assinadas por ela. Ligado, a aba Equipe passa a mostrar os atendimentos de todos — o computador do balcão responde por qualquer pessoa."
          salvando={loadingEscolherAtendente}
          controle={interruptor(escolherAtendente, handleChangeEscolherAtendente, "Escolher o atendente ao aceitar")}
        />
        <Opcao
          titulo="Travar o atendimento de outro atendente"
          descricao="Desligado por padrão. Atendimento que já tem atendente não pode ser puxado por outro atendente e só quem atende consegue responder nele: para os outros, o campo de mensagem fica travado com o nome de quem atende. Admin pode assumir o atendimento (botão no aviso do campo) e transferir para outra pessoa. Desligado, qualquer um pega e responde qualquer atendimento."
          salvando={loadingTravaDoDono}
          controle={interruptor(travaDoDono, handleChangeTravaDoDono, "Travar o atendimento de outro atendente")}
          termos="puxar dono responder bloquear"
        />
        <Opcao
          titulo="Participantes no atendimento"
          descricao="Desligado por padrão. Quem atende (ou um admin) adiciona outra pessoa ao atendimento pelo menu ⋮ da conversa › Participantes — por exemplo, o técnico para dar um parecer. O participante vê a conversa na aba Equipe com o selo Participando, recebe as mensagens em tempo real, pode escrever ao cliente e deixar nota interna. Quem atende continua o mesmo, e o agente de IA não é pausado. Fica registrado na linha do tempo."
          salvando={loadingParticipantes}
          controle={interruptor(participantes, handleChangeParticipantes, "Participantes no atendimento")}
          termos="tecnico parecer adicionar colega equipe"
        />
        <Opcao
          titulo="Nota interna na conversa"
          descricao="Desligado por padrão. Aparece um cadeado ao lado do campo de mensagem: ligado, o texto vira uma nota amarela no meio da conversa, que só a equipe vê — nunca vai para o cliente nem para o agente de IA. Quem atende e os participantes recebem um aviso no painel. É a mesma nota das Observações do atendimento e do card do Kanban."
          salvando={loadingNotaInterna}
          controle={interruptor(notaInterna, handleChangeNotaInterna, "Nota interna na conversa")}
          termos="mensagem oculta observacao supervisor recado privada"
        />
        <Opcao
          titulo="Responder assume o atendimento"
          descricao="Ligado por padrão. Quem responde pelo painel um atendimento sem dono (na FixIA ou com o agente de IA atendendo) passa a ser o atendente dele: vai para a aba Equipe, com a foto no card, e o agente de IA é pausado naquele contato. Resposta pelo celular marca o card como Assumido no WA. Desligue só se não quiser que responder assuma."
          salvando={loadingAssumirAoResponder}
          controle={interruptor(assumirAoResponder, handleChangeAssumirAoResponder, "Responder assume o atendimento")}
        />
        <Opcao
          titulo="Enviar saudação ao aceitar"
          descricao="Quando o atendente clica em Aceitar, o cliente recebe a apresentação dele. Não vale para o aceite pelo celular nem para a distribuição automática — ali ninguém clicou. Fora da janela de 24h a mensagem não sai, e o aceite acontece do mesmo jeito."
          termos="texto padrão da saudação"
          salvando={loadingSaudacaoAceitar}
          controle={interruptor(saudacaoAceitar, handleChangeSaudacaoAceitar, "Enviar saudação ao aceitar")}
        >
          <Opcao
            aninhada
            titulo="Texto padrão da saudação"
            descricao="Variáveis: {{ms}} (Bom dia/Boa tarde/Boa noite), {{firstName}} e {{name}} (o cliente), {{atendente}} e {{primeiroNomeAtendente}} (quem aceitou). Quem quiser um texto próprio escreve no cadastro dele, em Usuários — o do atendente vence este."
            salvando={loadingSaudacaoTexto}
            erro={erroSaudacaoTexto}
            aviso={
              saudacaoAceitar === "enabled" && !String(saudacaoTexto).trim()
                ? "Sem texto padrão, só os atendentes que tiverem saudação própria no cadastro (Usuários) vão mandar alguma coisa."
                : null
            }
          />
          <TextField
            id="saudacao-texto"
            fullWidth
            variant="outlined"
            size="small"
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
            style={{ marginTop: 8 }}
          />
        </Opcao>
        <Opcao
          titulo="Só marcar como lida quando o vendedor responder"
          descricao="Ligado, abrir, aceitar ou transferir a conversa não tira o contador de não lidas: ele só some quando uma pessoa responde (pelo painel ou pelo celular) ou alguém clica em Marcar como lida (no card ou no menu da conversa). Resposta do agente de IA nunca marca como lida."
          salvando={loadingLidaSoPeloVendedor}
          controle={interruptor(lidaSoPeloVendedor, handleChangeLidaSoPeloVendedor, "Só marcar como lida quando o vendedor responder")}
        />
        <Opcao
          titulo="Visualizou e não respondeu"
          descricao="Quem abre uma conversa em que o cliente falou por último e não responde (nem a pessoa nem o agente de IA) vê o atendimento voltar a não lido depois desse tempo. Para não voltar, use Marcar como lida no menu da conversa."
          termos="não lida"
          salvando={loadingNaoLidaMinutos}
          controle={
            <TextField
              select
              variant="outlined"
              size="small"
              value={naoLidaMinutos}
              onChange={(e) => handleChangeNaoLidaMinutos(e.target.value)}
              style={{ width: 240 }}
              inputProps={{ "aria-label": "Visualizou e não respondeu" }}
            >
              <MenuItem value={"0"}>Desligado</MenuItem>
              <MenuItem value={"5"}>Volta a não lida em 5 minutos</MenuItem>
              <MenuItem value={"10"}>Volta a não lida em 10 minutos</MenuItem>
              <MenuItem value={"15"}>Volta a não lida em 15 minutos</MenuItem>
              <MenuItem value={"30"}>Volta a não lida em 30 minutos</MenuItem>
              <MenuItem value={"60"}>Volta a não lida em 1 hora</MenuItem>
            </TextField>
          }
        />
        <Opcao
          titulo="Avisar conversa sem resposta"
          descricao="Contador vermelho na barra superior, com som, quando o cliente falou por último e ninguém respondeu — só conversas que não estão com o agente de IA: atendimento aceito, aba Suporte, etiqueta IA Pausada ou IA Desligada (sem agente ligado, toda a fila). Quem aceitou recebe o aviso da conversa dele; as sem dono avisam todos. Respostas como ok e obrigado não contam, e esperas de mais de 24 horas ficam de fora."
          termos="pendente sem resposta notificação som alerta"
          salvando={loadingAvisoSemResposta}
          controle={interruptor(
            avisoSemResposta,
            (v) => salvarAvisoSemResposta("avisoSemResposta", v, setAvisoSemResposta),
            "Avisar conversa sem resposta"
          )}
        >
          <Opcao
            aninhada
            titulo="Avisar depois de"
            descricao="Tempo de espera do cliente até a conversa entrar no contador."
            controle={
              <TextField
                select
                variant="outlined"
                size="small"
                value={avisoSemRespostaMinutos}
                disabled={avisoSemResposta !== "enabled"}
                onChange={(e) => salvarAvisoSemResposta("avisoSemRespostaMinutos", e.target.value, setAvisoSemRespostaMinutos)}
                style={{ width: 200 }}
                inputProps={{ "aria-label": "Avisar depois de" }}
              >
                <MenuItem value={"2"}>2 minutos</MenuItem>
                <MenuItem value={"5"}>5 minutos</MenuItem>
                <MenuItem value={"10"}>10 minutos</MenuItem>
                <MenuItem value={"15"}>15 minutos</MenuItem>
                <MenuItem value={"30"}>30 minutos</MenuItem>
                <MenuItem value={"60"}>1 hora</MenuItem>
              </TextField>
            }
          />
          <Opcao
            aninhada
            titulo="Repetir o som"
            descricao="O som toca quando entra uma conversa nova e repete enquanto houver conversa sem resposta. Cada pessoa pode silenciar por 30 minutos no próprio contador."
            controle={
              <TextField
                select
                variant="outlined"
                size="small"
                value={avisoSemRespostaRepetir}
                disabled={avisoSemResposta !== "enabled"}
                onChange={(e) => salvarAvisoSemResposta("avisoSemRespostaRepetir", e.target.value, setAvisoSemRespostaRepetir)}
                style={{ width: 200 }}
                inputProps={{ "aria-label": "Repetir o som" }}
              >
                <MenuItem value={"0"}>Não repetir</MenuItem>
                <MenuItem value={"1"}>A cada 1 minuto</MenuItem>
                <MenuItem value={"2"}>A cada 2 minutos</MenuItem>
                <MenuItem value={"5"}>A cada 5 minutos</MenuItem>
                <MenuItem value={"10"}>A cada 10 minutos</MenuItem>
                <MenuItem value={"15"}>A cada 15 minutos</MenuItem>
              </TextField>
            }
          />
        </Opcao>
        <Opcao
          titulo="Avisar a equipe quando um atendimento vai para o Suporte"
          descricao="Popup para TODOS os usuários da empresa quando um card entra na coluna Suporte — a fila de handoff do agente de IA. Ninguém é dono ainda, por isso o aviso é para todos; quem pegar clica em Aceitar. Não avisa quem moveu o card."
          salvando={loadingSupportAlert}
          controle={interruptor(supportAlert, handleChangeSupportAlert, "Avisar a equipe quando um atendimento vai para o Suporte")}
        />
      </Secao>

      {/*---------------- AGENTE DE IA ----------------*/}
      <Secao id="ia" titulo="Agente de IA" descricao="Quando o agente volta a responder, como ele assina e para onde vão os eventos.">
        <Opcao
          titulo="Devolver para a fila e despausar a IA"
          descricao="Atendimento em Equipe sem nenhuma mensagem pelo prazo abaixo volta para FixIA, e o agente de IA é retomado naquele contato: se o cliente estava esperando resposta, o agente responde na hora. Nada é enviado ao cliente. Ao ligar, os atendimentos já parados voltam aos poucos, 50 a cada 2 minutos."
          termos="tempo sem interação cliente esperando vendedor atribuído"
          salvando={loadingDespausarAgente}
          controle={interruptor(despausarAgente, handleChangeDespausarAgente, "Devolver para a fila e despausar a IA")}
        >
          <Opcao
            aninhada
            titulo="Tempo sem interação"
            descricao="Conta a partir da última mensagem da conversa. Padrão 3 horas; de 5 minutos a uma semana. A conferência roda a cada 2 minutos."
            salvando={loadingDespausarHoras}
            erro={erroDespausarHoras}
            controle={
              <div style={{ display: "flex", gap: 8 }}>
                <TextField
                  id="despausar-agente-horas"
                  type="number"
                  variant="outlined"
                  size="small"
                  value={despausarHoras}
                  disabled={despausarAgente !== "enabled"}
                  error={!!erroDespausarHoras}
                  inputProps={{
                    "aria-label": "Tempo sem interação",
                    ...(despausarUnidade === "minutos" ? { min: 5, max: 10080 } : { min: 1, max: 168 }),
                  }}
                  onChange={(e) => {
                    setDespausarHoras(e.target.value);
                    setErroDespausarHoras("");
                  }}
                  onBlur={() => handleChangeDespausarHoras()}
                  style={{ width: 90 }}
                />
                <TextField
                  select
                  variant="outlined"
                  size="small"
                  value={despausarUnidade}
                  disabled={despausarAgente !== "enabled"}
                  onChange={(e) => {
                    setDespausarUnidade(e.target.value);
                    setErroDespausarHoras("");
                    handleChangeDespausarHoras(e.target.value);
                  }}
                  style={{ width: 120 }}
                  inputProps={{ "aria-label": "Unidade" }}
                >
                  <MenuItem value="minutos">minutos</MenuItem>
                  <MenuItem value="horas">horas</MenuItem>
                </TextField>
              </div>
            }
          />
          <Opcao
            aninhada
            titulo="Só quando o cliente está esperando resposta"
            descricao="Ligado: só volta para a IA o atendimento em que o CLIENTE mandou a última mensagem e ninguém da equipe respondeu no prazo. Se foi a equipe que falou por último (o cliente é que está demorando), o atendimento fica com ela. Recomendado para prazos curtos, de minutos."
            salvando={loadingDespausarSoCliente}
            controle={interruptor(despausarSoCliente, handleChangeDespausarSoCliente, "Só quando o cliente está esperando resposta", despausarAgente !== "enabled")}
          />
          <Opcao
            aninhada
            titulo="A IA responde o cliente que ficou esperando"
            descricao="Ligado: quando o atendimento volta para a fila e o CLIENTE tinha mandado a última mensagem (até 24 h atrás), a IA responde o que ficou pendente. Se ela não souber responder, transfere para o Suporte com a mensagem de transferência da empresa. Vale também para o atendimento com a etiqueta Suporte que alguém aceitou e deixou sem resposta. Desligado: a IA só volta a falar quando o cliente escrever de novo, e quem tem a etiqueta Suporte fica com a equipe. Mensagens como “ok” e “obrigado” não são respondidas. A etiqueta IA Desligada continua valendo."
            salvando={loadingDespausarIaResponde}
            controle={interruptor(despausarIaResponde, handleChangeDespausarIaResponde, "A IA responde o cliente que ficou esperando", despausarAgente !== "enabled")}
          />
          <Opcao
            aninhada
            titulo="Manter com o vendedor atribuído (a IA continua pausada)"
            descricao={'Vale para o atendimento que tem alguém da equipe como responsável. Com "Manter", ele fica em Equipe no nome dessa pessoa e o agente não é retomado; só os atendimentos sem responsável voltam para a fila. Atendimento aceito pelo celular não tem responsável e continua voltando.'}
            salvando={loadingDespausarPreserva}
            controle={interruptor(despausarPreserva, handleChangeDespausarPreserva, "Manter com o vendedor atribuído", despausarAgente !== "enabled")}
          />
        </Opcao>
        <Opcao
          titulo="Comando /encerrar devolve para a IA"
          descricao="Ativado: quem digitar só /encerrar na conversa devolve o atendimento para a aba FixIA (como o botão Devolver para a fila) e o agente de IA volta a responder aquele contato. A mensagem NÃO é enviada ao cliente e o atendimento não é finalizado. Desativado: /encerrar é enviado ao cliente como texto comum."
          salvando={loadingComandoEncerrar}
          controle={interruptor(comandoEncerrar, handleChangeComandoEncerrar, "Comando /encerrar devolve para a IA")}
        />
        <Opcao
          titulo="Assinar as mensagens do agente de IA"
          descricao="Ligado, o que o agente responde sai com o nome dele em negrito na primeira linha, como a assinatura do atendente. Sem nome preenchido, não assina."
          termos="nome do agente"
          salvando={loadingAssinarAgente}
          controle={interruptor(assinarAgente, handleChangeAssinarAgente, "Assinar as mensagens do agente de IA")}
        >
          <Opcao
            aninhada
            titulo="Nome do agente"
            controle={
              <TextField
                size="small"
                variant="outlined"
                placeholder="Ex.: Lia"
                value={nomeAgente}
                onChange={(e) => setNomeAgente(e.target.value)}
                onBlur={salvarNomeDoAgente}
                disabled={assinarAgente !== "enabled"}
                inputProps={{ maxLength: 40, "aria-label": "Nome do agente" }}
                style={{ width: 240 }}
              />
            }
          />
        </Opcao>
        <Bloco termos="webhook automação eventos agente conexão">
          {/* Era um campo de texto único. Virou lista com "Adicionar" porque
              cada conexão pode ter o webhook dela — ver o componente. */}
          <AutomationWebhooks />
        </Bloco>
      </Secao>

      {/*---------------- DISTRIBUIÇÃO ----------------*/}
      <Secao id="distribuicao" titulo="Distribuição automática" descricao="Dividir os atendimentos novos entre a equipe, na proporção que você definir.">
        <Opcao
          titulo="Distribuir os atendimentos novos"
          descricao="Na PRIMEIRA mensagem de um contato novo, o atendimento já nasce com dono, na proporção configurada abaixo. Conversa reaberta não é redistribuída — quem volta a escrever continua com quem já o atendia."
          termos="pausar agente aba proporção rateio"
          salvando={loadingDistribuicao}
          controle={interruptor(distribuicao, handleChangeDistribuicao, "Distribuir os atendimentos novos")}
        >
          <Opcao
            aninhada
            titulo="Ao distribuir, pausar o agente de IA"
            descricao="Pausando, a IA não responde nenhum lead novo — a pessoa atende desde a primeira mensagem. Só ligue se a equipe atende de verdade; onde o agente atende primeiro, isso o cala em todas as conversas."
            salvando={loadingDistribuicaoPausa}
            controle={interruptor(distribuicaoPausa, handleChangeDistribuicaoPausa, "Ao distribuir, pausar o agente de IA", distribuicao !== "enabled")}
          />
          <Opcao
            aninhada
            titulo="Em que aba o atendimento nasce"
            descricao="Em FixIA o card fica na fila de todos, com o nome de quem vai pegar. Em Equipe ele vai direto para o atendente — e a aba Equipe mostra a cada um só o que é dele, então um lead que a pessoa não olhar fica invisível para o resto."
            salvando={loadingDistribuicaoStatus}
            controle={
              <TextField
                select
                variant="outlined"
                size="small"
                value={distribuicaoStatus}
                disabled={distribuicao !== "enabled"}
                onChange={(e) => handleChangeDistribuicaoStatus(e.target.value)}
                style={{ width: 240 }}
                inputProps={{ "aria-label": "Em que aba o atendimento nasce" }}
              >
                <MenuItem value={"pending"}>FixIA, já com dono</MenuItem>
                <MenuItem value={"open"}>Equipe, do atendente</MenuItem>
              </TextField>
            }
          />
        </Opcao>
        <Bloco termos="distribuição proporção peso atendentes rateio">
          <DistribuicaoAutomatica />
        </Bloco>
      </Secao>

      {/*---------------- KANBAN ----------------*/}
      <Secao id="kanban" titulo="Kanban" descricao="Regras do quadro, presença no agendamento e o lembrete de atualizar os cards.">
        <Opcao
          titulo="Registrar presença no agendamento"
          descricao="O card na coluna Agendado (ou nas colunas escolhidas abaixo) ganha o botão Registrar presença. Se a hora marcada passa, mais a tolerância, sem presença registrada (nem O.S. aberta para o cliente), o card vai sozinho para Não compareceu (ou para a coluna escolhida) — e a automação dessa coluna roda. 30 minutos antes, quem cuida do atendimento recebe um aviso. 'De manhã' vence às 12:00 e 'à tarde' às 18:00; card sem horário não é movido. Vale só para horários que vencem depois de ligar."
          termos="tolerância não compareceu falta agendado"
          salvando={loadingPresenca}
          controle={interruptor(presenca, handleChangePresenca, "Registrar presença no agendamento")}
        >
          {presenca === "enabled" && (
            <Bloco termos="colunas botão registrar presença mover não compareceu destino agendado">
              <div style={{ paddingLeft: 24, marginTop: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Colunas</div>
                <div style={{ fontSize: 13, opacity: 0.75, margin: "2px 0 8px" }}>
                  Em quais colunas o card ganha o botão Registrar presença, e para qual coluna ele vai se a presença
                  não for registrada. Sem nenhuma linha, vale o automático: a coluna Agendado vai para Não
                  compareceu do mesmo funil.
                </div>
                {presencaRegras.map((regra, i) => (
                  <div
                    key={i}
                    style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}
                  >
                    <TextField
                      select
                      variant="outlined"
                      size="small"
                      label="Botão nesta coluna"
                      value={regra.origem || ""}
                      onChange={(e) => alterarRegraDaPresenca(i, "origem", e.target.value)}
                      style={{ minWidth: 220 }}
                    >
                      {colunasDoKanban
                        .filter(
                          (c) =>
                            c.id === regra.origem ||
                            !presencaRegras.some((r, j) => j !== i && r.origem === c.id)
                        )
                        .map((c) => (
                          <MenuItem key={c.id} value={c.id}>
                            {c.rotulo}
                          </MenuItem>
                        ))}
                    </TextField>
                    <span style={{ opacity: 0.7 }}>sem presença, vai para</span>
                    <TextField
                      select
                      variant="outlined"
                      size="small"
                      label="Coluna de destino"
                      value={regra.destino || ""}
                      onChange={(e) => alterarRegraDaPresenca(i, "destino", e.target.value)}
                      style={{ minWidth: 220 }}
                    >
                      {colunasDoKanban
                        .filter((c) => c.id !== regra.origem)
                        .map((c) => (
                          <MenuItem key={c.id} value={c.id}>
                            {c.rotulo}
                          </MenuItem>
                        ))}
                    </TextField>
                    <Tooltip title="Remover">
                      <IconButton
                        size="small"
                        aria-label="Remover coluna"
                        onClick={() => salvarPresencaRegras(presencaRegras.filter((_, j) => j !== i))}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </div>
                ))}
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  disabled={!colunasDoKanban.length}
                  onClick={() => setPresencaRegras([...presencaRegras, { origem: "", destino: "" }])}
                >
                  Adicionar coluna
                </Button>
              </div>
            </Bloco>
          )}
          {presenca === "enabled" && (
            <Bloco termos="opções resultado popup fechou não fechou visita registrar presença">
              <div style={{ paddingLeft: 24, marginTop: 16 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Opções ao registrar presença</div>
                <div style={{ fontSize: 13, opacity: 0.75, margin: "2px 0 8px" }}>
                  Com opções, o botão abre um popup para escolher como foi a visita (ex.: Fechou, Não fechou,
                  Vai pensar). O resultado fica na linha do tempo e no card. Se a opção tiver coluna, o card vai
                  para ela (e a automação da coluna roda). Sem nenhuma opção, o botão registra direto, sem perguntar.
                </div>
                {presencaOpcoes.map((opcao, i) => (
                  <div
                    key={i}
                    style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}
                  >
                    <TextField
                      variant="outlined"
                      size="small"
                      label="Nome da opção"
                      value={opcao.nome}
                      inputProps={{ maxLength: 40 }}
                      onChange={(e) =>
                        setPresencaOpcoes(
                          presencaOpcoes.map((o, j) => (j === i ? { ...o, nome: e.target.value } : o))
                        )
                      }
                      onBlur={() => salvarPresencaOpcoes(presencaOpcoes)}
                      style={{ minWidth: 200 }}
                    />
                    <span style={{ opacity: 0.7 }}>move o card para</span>
                    <TextField
                      select
                      variant="outlined"
                      size="small"
                      label="Coluna (opcional)"
                      value={opcao.destino || ""}
                      onChange={(e) =>
                        salvarPresencaOpcoes(
                          presencaOpcoes.map((o, j) =>
                            j === i ? { ...o, destino: Number(e.target.value) || "" } : o
                          )
                        )
                      }
                      style={{ minWidth: 220 }}
                    >
                      <MenuItem value="">Não mover</MenuItem>
                      {colunasDoKanban.map((c) => (
                        <MenuItem key={c.id} value={c.id}>
                          {c.rotulo}
                        </MenuItem>
                      ))}
                    </TextField>
                    <Tooltip title="Remover">
                      <IconButton
                        size="small"
                        aria-label="Remover opção"
                        onClick={() => salvarPresencaOpcoes(presencaOpcoes.filter((_, j) => j !== i))}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </div>
                ))}
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  disabled={presencaOpcoes.length >= 8}
                  onClick={() => setPresencaOpcoes([...presencaOpcoes, { nome: "", destino: "" }])}
                >
                  Adicionar opção
                </Button>
              </div>
            </Bloco>
          )}
          {presenca === "enabled" && (
            <Opcao
              aninhada
              titulo="Tolerância"
              descricao="Quanto tempo depois da hora marcada o card ainda espera a presença antes de ir para Não compareceu."
              controle={
                <TextField
                  select
                  variant="outlined"
                  size="small"
                  value={presencaMinutos}
                  onChange={(e) => handleChangePresencaMinutos(e.target.value)}
                  style={{ width: 240 }}
                  inputProps={{ "aria-label": "Tolerância para registrar presença" }}
                >
                  <MenuItem value={"30"}>30 minutos depois do horário</MenuItem>
                  <MenuItem value={"60"}>1 hora depois do horário</MenuItem>
                  <MenuItem value={"90"}>1 hora e meia depois do horário</MenuItem>
                  <MenuItem value={"120"}>2 horas depois do horário</MenuItem>
                  <MenuItem value={"180"}>3 horas depois do horário</MenuItem>
                  <MenuItem value={"240"}>4 horas depois do horário</MenuItem>
                </TextField>
              }
            />
          )}
        </Opcao>
        <Opcao
          titulo="Não finalizar com o card em Em aberto"
          descricao="A coluna Em aberto do Kanban conta como uma etapa. Ligado, quem tenta finalizar um atendimento cujo card ainda está nela vê um aviso pedindo para mover o card para outra coluna antes — e pode mover ali mesmo. O fechamento automático e as automações não são afetados."
          salvando={loadingTravaRaia}
          controle={interruptor(travaRaia, handleChangeTravaRaia, "Não finalizar com o card em Em aberto")}
        />
        <Opcao
          titulo="Caixa 'mover o card para a coluna de fechamento' ao finalizar"
          descricao="No modal de Finalizar, mostra uma caixa para mandar o card à coluna de fechamento do funil. DESLIGADO (padrão): a caixa não aparece e finalizar com o motivo 'Ganho' já move o card sozinho. Ligue só onde a equipe quer decidir isso na hora de finalizar."
          salvando={loadingCaixaFechamento}
          controle={interruptor(caixaFechamento, handleChangeCaixaFechamento, "Caixa mover o card para a coluna de fechamento ao finalizar")}
        />
        <Opcao
          titulo="Lembrar de atualizar o Kanban"
          descricao="Nos dias e no horário abaixo, todo mundo com o painel aberto recebe um aviso no meio da tela com as colunas que têm cards parados (quantos, há quanto tempo o mais antigo está lá, e se já apareciam no aviso anterior). Colunas de fechamento e de perda ficam de fora. O aviso exige ser fechado. Nasce desligado."
          termos="lembrete cards parados horário dias colunas fora texto do aviso atendente botões"
          salvando={loadingLembreteKanban}
          controle={interruptor(lembreteKanban, handleChangeLembreteKanban, "Lembrar de atualizar o Kanban")}
        >
          <Opcao
            aninhada
            titulo="Mostrar os cards de cada atendente, com botões"
            descricao="Em vez do resumo por coluna, cada pessoa recebe até 5 cards parados DELA, com botões para dizer o que aconteceu (agendou, fechou, não fechou, ainda negociando) sem ir ao quadro. Mover pelo aviso vale como arrastar o card: conversões, O.S. e automações da coluna rodam igual. Card sem atendente vai para os administradores, que também veem a contagem por atendente. Quem não tem card parado não recebe aviso."
            salvando={loadingLembreteCards}
            controle={interruptor(lembreteCards, handleChangeLembreteCards, "Mostrar os cards de cada atendente", lembreteKanban !== "enabled")}
          />
          <Opcao
            aninhada
            titulo="Horário"
            descricao="No fuso de Brasília. Ex.: 17:00, um pouco antes do fim do expediente."
            salvando={loadingLembreteHorario}
            erro={erroLembreteHorario}
            controle={
              <TextField
                id="lembrete-kanban-horario"
                type="time"
                variant="outlined"
                size="small"
                value={lembreteHorario}
                disabled={lembreteKanban !== "enabled"}
                error={!!erroLembreteHorario}
                inputProps={{ step: 60, "aria-label": "Horário do lembrete" }}
                onChange={(e) => {
                  setLembreteHorario(e.target.value);
                  setErroLembreteHorario("");
                }}
                onBlur={handleChangeLembreteHorario}
                style={{ width: 140 }}
              />
            }
          />
          <Opcao
            aninhada
            titulo="Dias"
            descricao="Padrão: de segunda a sexta."
            salvando={loadingLembreteDias}
            controle={
              <TextField
                select
                variant="outlined"
                size="small"
                SelectProps={{
                  multiple: true,
                  renderValue: (sel) =>
                    DIAS_DO_LEMBRETE.filter((d) => sel.includes(d.valor))
                      .map((d) => d.rotulo)
                      .join(", "),
                }}
                value={lembreteDias}
                disabled={lembreteKanban !== "enabled"}
                onChange={(e) => handleChangeLembreteDias(e.target.value)}
                style={{ width: 240 }}
                inputProps={{ "aria-label": "Dias do lembrete" }}
              >
                {DIAS_DO_LEMBRETE.map((d) => (
                  <MenuItem key={d.valor} value={d.valor}>
                    {d.rotulo}
                  </MenuItem>
                ))}
              </TextField>
            }
          />
          <Opcao
            aninhada
            titulo="Card parado há mais de (dias)"
            descricao="Conta o tempo na coluna. Padrão: 7 dias."
            salvando={loadingLembreteDiasParado}
            erro={erroLembreteDiasParado}
            controle={
              <TextField
                id="lembrete-kanban-dias-parado"
                type="number"
                variant="outlined"
                size="small"
                value={lembreteDiasParado}
                disabled={lembreteKanban !== "enabled"}
                error={!!erroLembreteDiasParado}
                inputProps={{ min: 1, max: 365, step: 1, "aria-label": "Card parado há mais de (dias)" }}
                onChange={(e) => {
                  setLembreteDiasParado(e.target.value);
                  setErroLembreteDiasParado("");
                }}
                onBlur={handleChangeLembreteDiasParado}
                style={{ width: 100 }}
              />
            }
          />
          <Opcao
            aninhada
            titulo="Colunas fora do aviso"
            descricao="Colunas em que o card fica parado de propósito (ex.: Ativo, Inativo). Fechamento e perda já ficam de fora."
            salvando={loadingLembreteIgnoradas}
            controle={
              <TextField
                select
                variant="outlined"
                size="small"
                SelectProps={{
                  multiple: true,
                  renderValue: (sel) =>
                    colunasDoKanban
                      .filter((c) => sel.includes(c.id))
                      .map((c) => c.rotulo)
                      .join(", "),
                }}
                value={lembreteIgnoradas}
                disabled={lembreteKanban !== "enabled"}
                onChange={(e) => handleChangeLembreteIgnoradas(e.target.value)}
                style={{ width: 240 }}
                inputProps={{ "aria-label": "Colunas fora do aviso" }}
              >
                {colunasDoKanban.map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.rotulo}
                  </MenuItem>
                ))}
              </TextField>
            }
          />
          <Opcao
            aninhada
            titulo="Texto do aviso (opcional)"
            descricao="Vai quando não há nenhum card parado. Em branco, usa o texto padrão."
            salvando={loadingLembreteTexto}
          />
          <TextField
            id="lembrete-kanban-texto"
            fullWidth
            variant="outlined"
            size="small"
            multiline
            rows={2}
            value={lembreteTexto}
            disabled={lembreteKanban !== "enabled"}
            placeholder="O Kanban precisa ser atualizado antes do fim do expediente. Mova os cards para a etapa em que cada atendimento realmente está."
            onChange={(e) => setLembreteTexto(e.target.value)}
            onBlur={handleChangeLembreteTexto}
            style={{ marginTop: 8 }}
          />
        </Opcao>
      </Secao>

      {/*---------------- VENDAS ----------------*/}
      <Secao id="vendas" titulo="Vendas e comissão">
        <Opcao
          titulo="Comissão padrão sobre vendas (%)"
          descricao="Vale para o atendente sem % próprio no cadastro (Usuários). A venda fecha quando o card entra na coluna de fechamento com valor; o % é congelado nesse instante."
          salvando={loadingComissaoPadrao}
          erro={erroComissaoPadrao}
          controle={
            <TextField
              id="comissao-padrao"
              type="number"
              variant="outlined"
              size="small"
              value={comissaoPadrao}
              error={!!erroComissaoPadrao}
              inputProps={{ min: 0, max: 100, step: "0.01", "aria-label": "Comissão padrão sobre vendas (%)" }}
              onChange={(e) => {
                setComissaoPadrao(e.target.value);
                setErroComissaoPadrao("");
              }}
              onBlur={handleChangeComissaoPadrao}
              style={{ width: 120 }}
            />
          }
        />
        <Opcao
          titulo="Separar mensalidade de pagamento único"
          descricao="Ao lançar o valor do negócio, pergunta se é mensalidade ou pagamento único. O relatório de Fechamentos soma os dois separados. Deixe desligado se a empresa não vende assinatura."
          salvando={loadingTipoDoValor}
          controle={interruptor(tipoDoValor, handleChangeTipoDoValor, "Separar mensalidade de pagamento único")}
        />
      </Secao>

      {/*---------------- ORDEM DE SERVIÇO ----------------*/}
      <Secao id="os" titulo="Ordem de serviço">
        <Opcao
          titulo="Criar a O.S. ao agendar"
          descricao="Quando o cliente agenda — o agente preenche a Data de agendamento ou o card entra na coluna Agendado — a O.S. nasce sozinha, amarrada ao atendimento e ao contato, com aparelho e interesse da ficha e a data agendada como previsão. Uma por atendimento em andamento."
          salvando={loadingOsAoAgendar}
          controle={interruptor(osAoAgendar, handleChangeOsAoAgendar, "Criar a O.S. ao agendar")}
        />
      </Secao>

      {/*---------------- PESQUISA DE SATISFAÇÃO ----------------*/}
      <PesquisaDeSatisfacao settings={settings} />

      {/*---------------- CAMPANHAS ----------------*/}
      <Secao id="campanhas" titulo="Campanhas">
        <Opcao
          titulo="Custo por mensagem na Meta (R$)"
          descricao={
            tarifaEditavel
              ? "Tarifa por mensagem (R$) usada no custo das campanhas de TODAS as empresas. Só a Empresa 1 altera."
              : "Tarifa por mensagem (R$) definida pela plataforma. É a que aparece no custo estimado das campanhas e não pode ser alterada aqui."
          }
          termos="tarifa marketing utilidade autenticação custo de campanha"
          salvando={loadingTarifa}
          erro={erroTarifa}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, paddingTop: 4 }}>
            {[
              ["tarifa-marketing", "Marketing", tarifaMarketing, setTarifaMarketing, "campaignRateMarketing"],
              ["tarifa-utility", "Utilidade", tarifaUtility, setTarifaUtility, "campaignRateUtility"],
              ["tarifa-auth", "Autenticação", tarifaAuth, setTarifaAuth, "campaignRateAuthentication"],
            ].map(([id, rotulo, valor, setValor, chave]) => (
              <TextField
                key={id}
                id={id}
                label={rotulo}
                type="number"
                variant="outlined"
                size="small"
                value={valor}
                error={!!erroTarifa}
                disabled={!tarifaEditavel}
                inputProps={{ min: 0, step: "0.0001" }}
                onChange={(e) => {
                  setValor(e.target.value);
                  setErroTarifa("");
                }}
                onBlur={() => tarifaEditavel && handleChangeTarifa(chave, valor)}
                style={{ width: 160 }}
              />
            ))}
          </div>
        </Opcao>
      </Secao>

      {/*---------------- TELEFONIA ----------------*/}
      <Secao id="telefonia" titulo="Telefonia" descricao="Ligar para o lead pelo celular (ntfy) ou pela conta de telefonia da loja.">
        <Bloco termos="ligar celular ntfy número discar">
          <NtfyIntegrationCard />
        </Bloco>
        {/* O cartão some inteiro enquanto não houver provedor de telefonia
            disponível no servidor. */}
        <Bloco termos="telefonia ligar digital vox voip ramal">
          <VoipIntegrationCard />
        </Bloco>
      </Secao>
    </PainelDeOpcoes>
  );
}
