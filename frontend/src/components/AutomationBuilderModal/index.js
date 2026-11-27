import React, { useState, useEffect } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import FormHelperText from "@material-ui/core/FormHelperText";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import Checkbox from "@material-ui/core/Checkbox";
import ListItemText from "@material-ui/core/ListItemText";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import Paper from "@material-ui/core/Paper";
import Divider from "@material-ui/core/Divider";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import FormGroup from "@material-ui/core/FormGroup";
import CampoDeSms from "./CampoDeSms";
import CampoDaPesquisa from "./CampoDaPesquisa";

import { toast } from "react-toastify";
import api from "../../services/api";
import CampoDePrazo from "./CampoDePrazo";
import toastError from "../../errors/toastError";
import TemplateComVariaveis, {
  conferirVariaveisDoTemplate,
} from "../TemplateComVariaveis";

const TRIGGER_TYPES = [
  { value: "on_enter", label: "Entrada no Card" },
  { value: "on_leave", label: "Saída do Card" },
  { value: "on_accept", label: "Atendimento aceito" },
  { value: "idle_column", label: "Tempo na Coluna" },
  { value: "recurring", label: "Execução recorrente (dias da semana + horário)" },
  { value: "recurring_column", label: "Tempo Recorrente na Coluna", soon: true },
  { value: "message_received", label: "Mensagem Recebida" },
  { value: "no_interaction", label: "Sem Interação" },
  { value: "client_waiting", label: "Cliente sem resposta da equipe" },
  { value: "funnel_completed_no_reply", label: "Funil de mensagem concluído sem resposta" },
];

const ACTION_TYPES = [
  { value: "message", label: "Enviar Mensagem" },
  { value: "sms", label: "Enviar SMS" },
  { value: "template", label: "Enviar Template de Mensagem" },
  { value: "move_column", label: "Mudar de Coluna" },
  { value: "add_tag", label: "Adicionar Tag" },
  { value: "remove_tag", label: "Remover Tag" },
  { value: "assign_user", label: "Vincular Responsável" },
  { value: "notify", label: "Avisar no painel (popup)" },
  { value: "agent_pause", label: "Pausar o agente de IA" },
  { value: "agent_resume", label: "Retomar o agente de IA" },
  { value: "agent_followup", label: "Iniciar follow-up do agente de IA" },
  { value: "return_to_agent", label: "Devolver ao agente de IA" },
  { value: "send_to_support", label: "Enviar para o Suporte" },
  { value: "satisfaction_survey", label: "Pesquisa de satisfação (antes do Google)" },
  { value: "create_activity", label: "Criar Atividade" },
  { value: "create_service_order", label: "Criar ordem de serviço" },
  { value: "close_ticket", label: "Finalizar atendimento" },
  { value: "delay", label: "Aguardar (Delay)" },
  { value: "meta_audience", label: "Enviar para público da Meta" },
  { value: "meta_event", label: "Disparar conversão (Meta)" },
  { value: "funnel", label: "Enviar funil de mensagens" },
];

// Os nomes que a Conversions API for Business Messaging documenta. O "Lead" do
// pixel de site é recusado nesse canal: o equivalente é LeadSubmitted.
const EVENTOS_DE_CONVERSAO = [
  { value: "LeadSubmitted", label: "LeadSubmitted — o lead agendou / virou oportunidade" },
  { value: "Purchase", label: "Purchase — compra (precisa de valor)" },
];

// Os nomes em inglês são os mesmos de `weekdayEn` do horário de expediente:
// o backend lê os dois com o mesmo vocabulário.
const DIAS_DA_SEMANA = [
  { value: "monday", label: "Seg" },
  { value: "tuesday", label: "Ter" },
  { value: "wednesday", label: "Qua" },
  { value: "thursday", label: "Qui" },
  { value: "friday", label: "Sex" },
  { value: "saturday", label: "Sáb" },
  { value: "sunday", label: "Dom" },
];

const isTimeTrigger = (t) =>
  ["idle_column", "no_interaction", "recurring_column"].includes(t);


/*
 * O prazo do gatilho por tempo mora em `CampoDePrazo`: número, unidade e o
 * aviso de quantos cards já passaram e não vão alertar. Ele viaja em MINUTOS
 * (`minutes`); `days` continua sendo lido para não quebrar automação antiga.
 */

const AutomationBuilderModal = ({
  open,
  onClose,
  tagId,
  raia = null,
  tags = [],
  automation,
  onSaved,
  /*
   * O que o sistema já envia à Meta nesta coluna (vem do painel). Serve ao
   * aviso da ação "Disparar conversão": escolher o mesmo evento aqui manda a
   * conversão duas vezes, e a Meta não deduplica porque os `event_id` diferem.
   */
  conversoesAutomaticas = null,
}) => {
  const [active, setActive] = useState(true);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  /*
   * "Executar nos cards que já estão na coluna" é uma AÇÃO do Salvar, não uma
   * configuração da automação. Nasce desligada a cada abertura e não é
   * gravada: gravada, uma reedição qualquer reexecutaria a automação nos
   * cards antigos, mandando o mesmo template duas vezes para o mesmo cliente.
   * O `alcance` é o que o servidor contou para esta coluna — é ele que
   * transforma o interruptor numa decisão com número.
   */
  const [retroactive, setRetroactive] = useState(false);
  const [alcance, setAlcance] = useState(null);
  /*
   * "Respeitar horário de expediente": fora dele a automação vai para a fila
   * e roda na próxima abertura (AdiarParaExpedienteService). Os horários são
   * os de Configurações › Horários de Expediente — a aba só aparece com
   * "Gerenciamento de Expediente: Empresa" nas Opções. `expediente` diz se a
   * empresa tem algum preenchido: sem nenhum, o servidor roda na hora, e a
   * tela precisa dizer isso, senão o interruptor parece funcionar e não faz
   * nada.
   */
  const [respectBusinessHours, setRespectBusinessHours] = useState(false);
  const [expediente, setExpediente] = useState(null);
  const [triggers, setTriggers] = useState([{ type: "on_enter" }]);
  const [actions, setActions] = useState([{ type: "message", body: "" }]);
  const [users, setUsers] = useState([]);
  /*
   * TODAS as etiquetas da empresa, para "Adicionar/Remover tag". O `tags` que
   * chega por prop são só as COLUNAS do funil aberto (vêm de /tags/kanban) —
   * servem para "mover coluna", e deixavam de fora as etiquetas comuns
   * (Meta, Google, Orgânico…) e as colunas dos outros funis.
   */
  const [todasAsTags, setTodasAsTags] = useState([]);
  const [publicosMeta, setPublicosMeta] = useState([]);
  // Pixels (destinos de conversão) da empresa, para a ação "Disparar conversão".
  const [pixelsMeta, setPixelsMeta] = useState([]);
  const [funis, setFunis] = useState([]);
  const [motivoPublicos, setMotivoPublicos] = useState("");
  // Motivos de finalização da empresa e se ela os EXIGE — os dois vêm da
  // mesma rota, e é o servidor quem decide a exigência (interruptor + lista
  // não vazia). Para a ação "Finalizar atendimento".
  const [motivosDeFinalizacao, setMotivosDeFinalizacao] = useState([]);
  const [motivoObrigatorio, setMotivoObrigatorio] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // usuários para "Vincular Responsável"
    api
      .get("/users/", { params: { pageNumber: 1 } })
      .then(({ data }) => setUsers(data?.users || data || []))
      .catch(() => setUsers([]));

    api
      .get("/tags/list")
      .then(({ data }) => setTodasAsTags(Array.isArray(data) ? data : []))
      .catch(() => setTodasAsTags([]));

    api
      .get("/meta-ads/conversion-configs")
      .then(({ data }) => setPixelsMeta(Array.isArray(data) ? data : []))
      .catch(() => setPixelsMeta([]));

    // Públicos da Meta para "Enviar para público da Meta". A rota nunca dá
    // 500: quando não dá para listar, ela devolve o MOTIVO, e é ele que a
    // tela escreve embaixo do seletor.
    api
      .get("/meta-ads/custom-audiences")
      .then(({ data }) => {
        setPublicosMeta(data?.publicos || []);
        setMotivoPublicos(data?.motivo || "");
      })
      .catch(() => {
        setPublicosMeta([]);
        setMotivoPublicos(
          "Não foi possível consultar os públicos da Meta agora."
        );
      });

    /*
     * Os funis de mensagem, para a ação "Enviar funil".
     *
     * `all=true` traz também os DESLIGADOS: sem isso, a coluna que aponta
     * para um funil pausado mostraria o campo vazio, e alguém "consertaria"
     * escolhendo outro — trocando a configuração sem querer.
     */
    api
      .get("/funnels", { params: { all: true } })
      .then(({ data }) => setFunis(data?.funnels || []))
      .catch(() => setFunis([]));

    /*
     * Só os motivos ATIVOS: o desativado some do modal de finalizar pelo
     * mesmo motivo — o admin o tirou da lista, e o servidor recusa a
     * finalização com ele. Um motivo desativado DEPOIS de salvo aparece na
     * gaveta de execuções como falha, com a frase mandando editar a
     * automação.
     */
    api
      .get("/ticket-close-reasons")
      .then(({ data }) => {
        setMotivosDeFinalizacao(data?.reasons || []);
        setMotivoObrigatorio(!!data?.required);
      })
      .catch(() => {
        setMotivosDeFinalizacao([]);
        setMotivoObrigatorio(false);
      });

    if (automation) {
      setActive(automation.active !== false);
      setName(automation.name || "");
      setDescription(automation.description || "");
      let s = {};
      try {
        s = automation.settings ? JSON.parse(automation.settings) : {};
      } catch (e) {
        s = {};
      }
      setRetroactive(false);
      setRespectBusinessHours(!!s.respectBusinessHours);
      try {
        setTriggers(JSON.parse(automation.triggers) || [{ type: "on_enter" }]);
      } catch (e) {
        setTriggers([{ type: "on_enter" }]);
      }
      try {
        setActions(JSON.parse(automation.actions) || [{ type: "message", body: "" }]);
      } catch (e) {
        setActions([{ type: "message", body: "" }]);
      }
    } else {
      setActive(true);
      setName("");
      setDescription("");
      setRetroactive(false);
      setRespectBusinessHours(false);
      setTriggers([{ type: "on_enter" }]);
      setActions([{ type: "message", body: "" }]);
    }
  }, [open, automation]);

  // Quantos cards a execução retroativa alcançaria nesta coluna (ou raia).
  // Contado ao abrir, para a frase ao lado do interruptor já vir com o número.
  useEffect(() => {
    if (!open) return;
    setAlcance(null);
    const params = raia ? { pipelineId: raia } : { tagId };
    if (!params.pipelineId && !params.tagId) return;
    api
      .get("/kanban-automations/retroactive-count", { params })
      .then(({ data }) => setAlcance(data))
      .catch(() => setAlcance(null));
  }, [open, tagId, raia]);

  // A empresa tem horário de expediente preenchido? (algum dia com início e
  // fim). Só para a frase ao lado do interruptor; quem decide é o servidor.
  useEffect(() => {
    if (!open) return;
    const companyId = localStorage.getItem("companyId");
    if (!companyId) return;
    api
      .get(`/companies/${companyId}`)
      .then(({ data }) => {
        const dias = Array.isArray(data?.schedules) ? data.schedules : [];
        setExpediente(
          dias.some((d) => d && d.startTime && d.endTime) ? "sim" : "nao"
        );
      })
      .catch(() => setExpediente(null));
  }, [open]);

  const updateTrigger = (i, patch) =>
    setTriggers((prev) => prev.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  const updateAction = (i, patch) =>
    setActions((prev) => prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  const otherTags = tags.filter((t) => String(t.id) !== String(tagId));

  /*
   * "Adicionar/Remover tag" oferece só as ETIQUETAS, nunca as colunas.
   *
   * O select listava tudo junto, e escolher ali uma coluna do funil é uma
   * armadilha silenciosa: a etiqueta entra, o card muda de coluna e ela some.
   * Não é esquecimento do `SetTicketKanbanColumnService` — ele apaga as outras
   * colunas de propósito, senão o card apareceria em duas raias ao mesmo
   * tempo, porque o quadro desenha cada raia filtrando quem tem aquela tag.
   *
   * Quem quer que o card MUDE de coluna tem a ação "Mover para coluna"; quem
   * quer um carimbo que sobrevive ao funil inteiro usa uma etiqueta comum —
   * essas o move nunca encosta. (Caso do Fabio em 25/09/2026: automação da
   * coluna "Fechado" adicionando a tag "Fechado", que é a própria coluna.)
   *
   * A tag JÁ SALVA continua na lista mesmo sendo coluna, marcada como tal: um
   * select que não acha o próprio valor aparece vazio, e quem abrisse para
   * mexer noutra coisa salvaria a automação sem tag nenhuma sem perceber.
   */
  const etiquetasParaTag = (selecionada) => {
    const lista = (todasAsTags.length ? todasAsTags : tags).filter(
      (t) => Number(t.kanban) !== 1
    );
    const atual = (todasAsTags.length ? todasAsTags : tags).find(
      (t) => String(t.id) === String(selecionada)
    );
    if (atual && Number(atual.kanban) === 1) {
      return [{ ...atual, name: `${atual.name} (coluna do funil)` }, ...lista];
    }
    return lista;
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.warn("Dê um nome à automação.");
      return;
    }
    if (!triggers.length || !actions.length) {
      toast.warn("Adicione ao menos um gatilho e uma ação.");
      return;
    }
    /*
     * A exigência de motivo é da EMPRESA (Configurações › Motivos de
     * finalização). O servidor não a aplica a quem não é pessoa — a automação
     * finaliza sem `actionUserId` —, então quem a faz valer é esta tela: sem
     * isso, a empresa que obriga motivo no botão Finalizar teria uma coluna
     * finalizando sem motivo nenhum, e o relatório de motivos ficaria furado
     * justamente pela coluna mais usada.
     */
    if (
      motivoObrigatorio &&
      actions.some((a) => a.type === "close_ticket" && !a.closeReasonId)
    ) {
      toast.warn(
        "Escolha o motivo da finalização: esta empresa exige motivo ao finalizar."
      );
      return;
    }
    // Variável que ficaria vazia faz a Meta recusar o template inteiro: a
    // falha apareceria só na gaveta de execuções, longe de quem configurou.
    const errosDeVariavel = actions
      .filter((a) => a.type === "template" && a.templateName)
      .flatMap((a) => conferirVariaveisDoTemplate(a.templateVariables));
    if (errosDeVariavel.length) {
      toast.warn(`Template: ${errosDeVariavel[0]}`);
      return;
    }
    // A pesquisa sem template ou sem link falharia em todo card, calada na gaveta.
    const pesquisaIncompleta = actions.find(
      (a) =>
        a.type === "satisfaction_survey" &&
        (!String(a.templateName || "").trim() || !String(a.googleUrl || "").trim())
    );
    if (pesquisaIncompleta) {
      toast.warn(
        "Pesquisa de satisfação: escolha o template e informe o link de avaliação do Google."
      );
      return;
    }
    const eventoInvalido = actions.find(
      (a) =>
        a.type === "meta_event" &&
        !/^[A-Za-z][A-Za-z0-9_]{1,63}$/.test(String(a.eventName || ""))
    );
    if (eventoInvalido) {
      toast.warn(
        "Disparar conversão: escolha o evento (ou digite um nome só com letras, números e _)."
      );
      return;
    }
    // Recorrente sem dia ou sem horário nunca dispararia — e o erro apareceria
    // num cron mudo, não na tela.
    const recorrenteIncompleto = triggers.find(
      (t) =>
        t.type === "recurring" &&
        (!(t.weekdays || []).length || !/^\d{1,2}:\d{2}$/.test(t.time || ""))
    );
    if (recorrenteIncompleto) {
      toast.warn(
        "Execução recorrente: marque ao menos um dia da semana e o horário."
      );
      return;
    }
    /*
     * Gatilho por tempo sem prazo (ou com prazo curto demais) não dispara
     * nada, e o erro apareceria num cron mudo — o mesmo defeito do recorrente
     * logo acima. O mínimo é 5 minutos porque a verificação passa de 5 em 5:
     * abaixo disso o alerta não tem como ser pontual.
     */
    const prazoIncompleto = triggers.find((t) => {
      if (t.type !== "idle_column" && t.type !== "no_interaction") return false;
      if (t.type === "idle_column" && t.atTime) {
        const dias = Number(t.afterDays);
        return (
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t.atTime)) ||
          !Number.isInteger(dias) || dias < 1 || dias > 30
        );
      }
      const min =
        t.minutes !== undefined && t.minutes !== null && t.minutes !== ""
          ? Number(t.minutes)
          : t.days
          ? Number(t.days) * 1440
          : NaN;
      return !Number.isFinite(min) || min < 5;
    });
    if (prazoIncompleto) {
      toast.warn(
        "Informe o tempo do gatilho: no mínimo 5 minutos (ou, no horário fixo, de 1 a 30 dias e a hora)."
      );
      return;
    }
    // Cliente sem resposta: 1 minuto a uma semana. O job passa de minuto em
    // minuto, então 1 é o mínimo que dá para cumprir.
    const esperaInvalida = triggers.find((t) => {
      if (t.type !== "client_waiting") return false;
      const min = Number(t.minutes);
      return !Number.isFinite(min) || min < 1 || min > 10080;
    });
    if (esperaInvalida) {
      toast.warn("Cliente sem resposta da equipe: informe de 1 a 10080 minutos.");
      return;
    }
    const temEntrada = triggers.some((t) => t.type === "on_enter");
    if (retroactive && !temEntrada) {
      toast.warn(
        "Executar nos cards que já estão na coluna só vale para automação com o gatilho \"ao entrar\"."
      );
      return;
    }
    /*
     * Mensagem enviada não se desfaz, e aqui saem N de uma vez. A confirmação
     * repete o número — é o mesmo cuidado do lote do Kanban.
     */
    if (retroactive && alcance?.elegiveis > 0) {
      const ok = window.confirm(
        `Executar esta automação agora em ${alcance.elegiveis} card(s) que já estão na coluna? Template e mensagem saem para cada cliente.`
      );
      if (!ok) return;
    }
    setSaving(true);
    const payload = {
      // Sem coluna a automação é da RAIA "Em aberto" do funil: tagId nulo e o
      // funil dito com todas as letras (o servidor exige um dos dois).
      tagId: raia ? null : tagId,
      ...(raia ? { pipelineId: raia } : {}),
      name: name.trim(),
      description: description.trim(),
      active,
      triggers,
      actions,
      settings: {
        respectBusinessHours,
      },
    };
    try {
      let salva;
      if (automation) {
        ({ data: salva } = await api.put(
          `/kanban-automations/${automation.id}`,
          payload
        ));
      } else {
        ({ data: salva } = await api.post("/kanban-automations", payload));
      }
      toast.success("Automação salva!");

      /*
       * Depois de gravar, e só então: a execução precisa do id. O servidor
       * responde na hora e roda em segundo plano — o que aconteceu com cada
       * card fica na gaveta de execuções (o raio da coluna).
       */
      if (retroactive) {
        const id = salva?.id || automation?.id;
        const { data } = await api.post(
          `/kanban-automations/${id}/run-retroactive`
        );
        if (data.iniciado) {
          toast.info(
            `Executando em ${data.elegiveis} card(s) já na coluna — acompanhe pelo raio da coluna.` +
              (data.encerrados
                ? ` ${data.encerrados} encerrado(s) ficaram de fora.`
                : "")
          );
        } else {
          toast.info("Nenhum card em andamento nesta coluna para executar.");
        }
      }

      if (onSaved) onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const renderActionConfig = (a, i) => {
    const meta = ACTION_TYPES.find((x) => x.value === a.type);
    if (meta?.soon) {
      return (
        <Typography variant="caption" color="textSecondary">
          Configuração desta ação estará disponível em breve.
        </Typography>
      );
    }
    switch (a.type) {
      case "message":
        return (
          <TextField
            label="Mensagem"
            value={a.body || ""}
            onChange={(e) => updateAction(i, { body: e.target.value })}
            variant="outlined"
            margin="dense"
            fullWidth
            multiline
            minRows={2}
            helperText="Use {{name}} para o nome do contato."
          />
        );
      case "funnel":
        return (
          <>
            {/*
              O funil é a única ação com atraso DE VERDADE. O "delay" que
              existe logo abaixo é um sleep dentro da execução: ele segura o
              processo, e só serve para separar duas mensagens por segundos.

              Os passos NÃO são editados aqui: eles moram no funil, que é
              cadastrado uma vez em Administração › Funis de mensagem e usado
              em quantas colunas quiser. Editar a sequência dentro da coluna
              foi o que obrigou 8 empresas a remontar as mesmas automações à
              mão, uma por uma.
            */}
            <FormControl variant="outlined" size="small" fullWidth>
              <InputLabel>Funil</InputLabel>
              <Select
                label="Funil"
                value={a.funnelId || ""}
                onChange={(e) => updateAction(i, { funnelId: e.target.value })}
              >
                {funis.map((f) => (
                  <MenuItem key={f.id} value={f.id}>
                    {f.name}
                    {f.active ? "" : " (desligado)"} — {(f.steps || []).length}{" "}
                    passo(s)
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {!funis.length && (
              <Typography variant="body2" color="textSecondary">
                Nenhum funil cadastrado ainda. Crie um em Administração › Funis
                de mensagem.
              </Typography>
            )}

            <Typography variant="body2" color="textSecondary">
              O funil para quando o cliente responde, quando o card sai desta
              coluna — arrastar o card é o botão de cancelar — e quando a janela
              de 24h da Meta fecha num passo sem template.
            </Typography>
          </>
        );
      case "sms":
        return (
          <CampoDeSms
            value={a.body}
            onChange={(texto) => updateAction(i, { body: texto })}
          />
        );
      case "template":
        return (
          <>
            <TemplateComVariaveis
              templateName={a.templateName}
              language={a.languageCode}
              variaveis={a.templateVariables}
              onChange={({ templateName, language, templateVariables }) =>
                updateAction(i, {
                  ...(templateName !== undefined ? { templateName } : {}),
                  ...(language !== undefined ? { languageCode: language } : {}),
                  ...(templateVariables !== undefined ? { templateVariables } : {}),
                })
              }
            />
            <TextField
              label="Idioma"
              value={a.languageCode || "pt_BR"}
              onChange={(e) => updateAction(i, { languageCode: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </>
        );
      case "move_column":
        return (
          <FormControl variant="outlined" margin="dense" fullWidth>
            <InputLabel>Coluna de destino</InputLabel>
            <Select
              value={a.targetTagId || ""}
              onChange={(e) => updateAction(i, { targetTagId: e.target.value })}
              label="Coluna de destino"
            >
              {otherTags.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        );
      case "add_tag":
      case "remove_tag": {
        const opcoes = etiquetasParaTag(a.tagId);
        return (
          <FormControl variant="outlined" margin="dense" fullWidth>
            <InputLabel>Etiqueta</InputLabel>
            <Select
              value={a.tagId || ""}
              onChange={(e) => updateAction(i, { tagId: e.target.value })}
              label="Etiqueta"
            >
              {opcoes.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.name}
                </MenuItem>
              ))}
            </Select>
            <FormHelperText>
              {opcoes.length
                ? "Etiqueta fica no card mesmo quando ele muda de coluna, até alguém removê-la. Para trocar a coluna, use a ação “Mover para coluna”."
                : "Nenhuma etiqueta cadastrada — crie uma em Etiquetas. As colunas do funil não servem aqui: elas saem do card no próximo movimento."}
            </FormHelperText>
          </FormControl>
        );
      }
      case "meta_event": {
        const ehOutro = a.eventoOutro || (a.eventName && !EVENTOS_DE_CONVERSAO.some((e) => e.value === a.eventName));
        const escolhidos = Array.isArray(a.configIds) ? a.configIds : [];
        const nomeEscolhido = String(a.eventName || "").toLowerCase();
        const repetida = (conversoesAutomaticas?.conversoes || []).find((c) =>
          (c.equivalentes || [c.evento]).some((n) => String(n).toLowerCase() === nomeEscolhido)
        );
        return (
          <>
            {repetida && (
              <Paper
                variant="outlined"
                style={{ padding: 8, marginTop: 8, background: "#fff8e1", borderColor: "#ffe082" }}
              >
                <Typography variant="body2" style={{ fontWeight: 600 }}>
                  Vai contar em dobro
                </Typography>
                <Typography variant="body2">
                  O sistema já envia <b>{repetida.evento}</b> nesta coluna sozinho, {repetida.quando}.
                  Esta automação mandaria o mesmo evento de novo, e a Meta contaria duas conversões
                  para o mesmo card. Apague esta ação ou escolha outro evento.
                </Typography>
              </Paper>
            )}
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Evento de conversão</InputLabel>
              <Select
                value={ehOutro ? "__outro" : a.eventName || ""}
                onChange={(e) =>
                  e.target.value === "__outro"
                    ? updateAction(i, { eventoOutro: true, eventName: "" })
                    : updateAction(i, { eventoOutro: false, eventName: e.target.value })
                }
                label="Evento de conversão"
              >
                {EVENTOS_DE_CONVERSAO.map((ev) => (
                  <MenuItem key={ev.value} value={ev.value}>
                    {ev.label}
                  </MenuItem>
                ))}
                <MenuItem value="__outro">Outro (digitar o nome)</MenuItem>
              </Select>
            </FormControl>
            {ehOutro && (
              <TextField
                label="Nome do evento"
                value={a.eventName || ""}
                onChange={(e) => updateAction(i, { eventName: e.target.value.trim() })}
                variant="outlined"
                margin="dense"
                fullWidth
                placeholder="Ex.: QualifiedLead"
                helperText="Só letras, números e _. A Meta decide se aceita o nome."
              />
            )}
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Pixels de destino</InputLabel>
              <Select
                multiple
                value={escolhidos}
                onChange={(e) => updateAction(i, { configIds: e.target.value })}
                label="Pixels de destino"
                renderValue={(sel) =>
                  sel
                    .map((id) => {
                      const p = pixelsMeta.find((x) => x.id === id);
                      return p ? p.name || p.datasetId : `#${id}`;
                    })
                    .join(", ")
                }
                disabled={!pixelsMeta.length}
              >
                {pixelsMeta.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    <Checkbox checked={escolhidos.includes(p.id)} color="primary" />
                    <ListItemText
                      primary={p.name || p.datasetId}
                      secondary={p.active ? p.datasetId : `${p.datasetId} — desligado`}
                    />
                  </MenuItem>
                ))}
              </Select>
              <FormHelperText>
                {pixelsMeta.length
                  ? "Nenhum marcado = o primeiro pixel ativo."
                  : "Nenhum pixel cadastrado: Anúncios (Meta) > Conversões."}
              </FormHelperText>
            </FormControl>
            <TextField
              label="Valor (R$) — opcional"
              value={a.value ?? ""}
              onChange={(e) => updateAction(i, { value: e.target.value.replace(/[^0-9.,]/g, "") })}
              variant="outlined"
              margin="dense"
              fullWidth
              placeholder="Ex.: 350"
              helperText="Vazio = usa o valor lançado no card. Purchase exige valor."
            />
            <Typography variant="caption" display="block" color="textSecondary">
              Só sai para lead que veio de anúncio de WhatsApp (precisa do clique do
              anúncio) e em até 7 dias do clique. Cada evento sai uma vez por card e
              pixel; o resultado aparece na gaveta de execuções e nos Logs de eventos.
            </Typography>
          </>
        );
      }
      case "meta_audience":
        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Público personalizado</InputLabel>
              <Select
                value={a.audienceId || ""}
                onChange={(e) =>
                  updateAction(i, { audienceId: e.target.value })
                }
                label="Público personalizado"
                disabled={!publicosMeta.length}
              >
                {publicosMeta.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name}
                    {typeof p.approximate_count_lower_bound === "number"
                      ? ` — ~${p.approximate_count_lower_bound} pessoas`
                      : ""}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <Typography variant="caption" display="block" color="textSecondary">
              {/*
                O motivo vem do servidor porque as causas pedem ações
                diferentes: conectar a integração, aprovar `ads_management` ou
                aceitar os Termos de Públicos Personalizados. Um seletor vazio
                não distingue nenhuma delas.
              */}
              {motivoPublicos ||
                "O contato entra neste público quando o card cair nesta coluna. " +
                  "Telefone, e-mail e nome vão criptografados (SHA-256) — a Meta " +
                  "nunca recebe o dado em claro. O público é criado e organizado " +
                  "no Gerenciador de Públicos da Meta; aqui você só escolhe."}
            </Typography>
          </>
        );
      case "satisfaction_survey":
        return (
          <CampoDaPesquisa
            acao={a}
            onChange={(patch) => updateAction(i, patch)}
          />
        );
      case "send_to_support":
        return (
          <Typography
            variant="caption"
            display="block"
            color="textSecondary"
          >
            O atendimento vai para a aba Suporte (volta para a fila, sem dono,
            com a etiqueta Suporte) e a equipe é avisada no painel — o mesmo que
            a IA faz ao transferir. Se alguém já aceitou o atendimento, ele fica
            com quem aceitou. Não cala o agente de IA: para isso, adicione
            também "Pausar o agente de IA".
          </Typography>
        );
      case "agent_pause":
      case "agent_resume": {
        const pausando = a.type === "agent_pause";
        return (
          <Typography
            variant="caption"
            display="block"
            color="textSecondary"
          >
            {pausando
              ? "O agente de IA para de responder ESTE contato quando o card cair nesta coluna. O atendimento não muda de dono nem de aba — só o robô se cala."
              : "O agente de IA volta a responder ESTE contato quando o card cair nesta coluna — menos se o atendimento estiver aceito por alguém da equipe: aí ele continua pausado (para tirar da equipe, use \"Devolver ao agente de IA\")."}
            {" "}
            {/* A ordem vai para o agente da CONEXÃO deste atendimento: numa
                empresa com dois agentes, pausar o errado calaria um contato
                que não é dele e deixaria o certo respondendo. */}
            Vale para o agente da conexão deste atendimento. Se essa conexão
            não tiver um agente configurado em Configurações &rsaquo; Opções
            &rsaquo; Automação (IA), a ação não faz nada e o motivo fica no
            log.
            {" "}
            {/* Dito aqui porque a ausência da etiqueta lê como "não
                funcionou": por este caminho o agente não a aplica — só o
                caminho dos eventos de ticket faz isso. */}
            A etiqueta &quot;IA Pausada&quot; não é aplicada por aqui — quem
            mostra o estado é a própria coluna.
          </Typography>
        );
      }
      case "agent_followup":
        return (
          <Typography variant="caption" display="block" color="textSecondary">
            O agente de IA volta a falar com ESTE contato e começa a cadência de
            follow-up, a partir da 1ª cutucada. As etapas, os intervalos e os
            textos são os da aba Follow-up no painel do agente. Com o follow-up
            desligado lá, nada acontece. Também vale para atendimento aceito: se
            o cliente responder, o que acontece depois (voltar para o vendedor
            ou o agente continuar) também é configurado no agente. Vale para o
            agente da conexão deste atendimento.
          </Typography>
        );
      case "return_to_agent":
        return (
          <Typography variant="caption" display="block" color="textSecondary">
            Tira o atendimento de quem aceitou (volta para a fila, sem dono) e o
            agente de IA assume na hora, respondendo o que o cliente deixou
            pendente. O agente recebe a conversa da equipe junto, então sabe o
            preço que foi passado. Se o atendimento não estiver aceito, não faz
            nada. Uma venda que o agente fechar depois disso fica no nome de
            quem estava com o atendimento.
          </Typography>
        );
      case "notify": {
        /*
         * `userIds` e a lista; `userId` sozinho e aceito na leitura porque e
         * o formato que se escreve a mao ao copiar a acao de atribuir.
         * Gravando, sempre a lista.
         */
        const escolhidos = Array.isArray(a.userIds)
          ? a.userIds
          : a.userId
          ? [a.userId]
          : [];
        const ehEscolhido = (u) =>
          escolhidos.map(Number).includes(Number(u.id));

        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Avisar</InputLabel>
              <Select
                multiple
                value={escolhidos}
                onChange={(e) => updateAction(i, { userIds: e.target.value })}
                label="Avisar"
                renderValue={(sel) =>
                  users
                    .filter((u) => sel.map(Number).includes(Number(u.id)))
                    .map((u) => u.name)
                    .join(", ")
                }
              >
                {users.map((u) => (
                  <MenuItem key={u.id} value={u.id}>
                    <Checkbox color="primary" checked={ehEscolhido(u)} />
                    <ListItemText primary={u.name} />
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              label="Texto do aviso (opcional)"
              value={a.body || ""}
              onChange={(e) => updateAction(i, { body: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
              helperText={
                a.body
                  ? "Este texto substitui o padrão."
                  : "Em branco, o aviso diz: Card entrou em <nome da coluna> — ou, no gatilho por tempo, Card há 2 horas em <coluna>."
              }
            />
            {/*
              Faixa no canto (padrão) ou diálogo no meio da tela.
              O diálogo NÃO sai sozinho: fica até alguém fechar. É o que faz
              um prazo estourado não depender de a pessoa estar olhando o
              canto naqueles 12 segundos — e é também o que o torna caro se
              for ligado num aviso frequente.
            */}
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={a.central === true}
                  onChange={(e) =>
                    updateAction(i, { central: e.target.checked })
                  }
                />
              }
              label="Mostrar no meio da tela (exige fechar)"
            />
            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={a.paraResponsavel === true}
                  onChange={(e) =>
                    updateAction(i, { paraResponsavel: e.target.checked })
                  }
                />
              }
              label="Avisar também o responsável pelo atendimento"
            />
            <Typography
              variant="caption"
              display="block"
              color="textSecondary"
            >
              {/* A diferença para a ação vizinha é a razão de esta existir:
                  atribuir muda o dono, joga o card na aba Equipe daquela
                  pessoa e PAUSA o agente de IA. Quem só quer ser avisado
                  pagava por três efeitos que não pediu. */}
              Só avisa. Não muda o responsável, não move o card de aba e não
              pausa o agente de IA — para isso existe &quot;Vincular
              Responsável&quot;. Quem estiver com o painel fechado na hora não
              vê o popup.
            </Typography>
          </>
        );
      }
      case "assign_user":
        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Responsável</InputLabel>
              <Select
                value={a.userId || ""}
                onChange={(e) => updateAction(i, { userId: e.target.value })}
                label="Responsável"
              >
                {users.map((u) => (
                  <MenuItem key={u.id} value={u.id}>
                    {u.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {/* Ausente = ligado: as automações salvas antes desta caixa
                existir não têm o campo, e silenciá-las seria mudar o
                comportamento delas sem ninguém pedir. */}
            <FormControlLabel
              control={
                <Switch
                  checked={a.notify !== false}
                  onChange={(e) =>
                    updateAction(i, { notify: e.target.checked })
                  }
                  color="primary"
                />
              }
              label="Avisar o responsável com um popup no painel"
            />
            <Typography
              variant="caption"
              display="block"
              color="textSecondary"
            >
              O atendimento sai de FixIA e vai para a aba Equipe dele, e o
              agente de IA é pausado nessa conversa.
            </Typography>
          </>
        );
      case "delay":
        return (
          <TextField
            label="Aguardar (segundos)"
            type="number"
            value={a.seconds || ""}
            onChange={(e) => updateAction(i, { seconds: e.target.value })}
            variant="outlined"
            margin="dense"
            fullWidth
            helperText="Máximo de 300s (5 min)."
          />
        );
      case "create_service_order":
        /*
         * A O.S. nasce amarrada ao atendimento, com cliente e telefone do
         * contato e o que a ficha do cliente já sabe (aparelho, endereço,
         * interesse). Uma por atendimento em andamento: arrastar e voltar
         * não abre uma segunda — o motivo aparece na gaveta de execuções.
         */
        return (
          <>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel>Situação inicial da O.S.</InputLabel>
              <Select
                value={a.status || "aberto"}
                onChange={(e) => updateAction(i, { status: e.target.value })}
                label="Situação inicial da O.S."
              >
                <MenuItem value="aberto">Aberto</MenuItem>
                <MenuItem value="avaliacao">Em avaliação</MenuItem>
                <MenuItem value="orcamento">Orçamento enviado</MenuItem>
                <MenuItem value="aprovado">Aprovado</MenuItem>
              </Select>
            </FormControl>
            <TextField
              label="Problema relatado"
              value={a.reportedIssue || ""}
              onChange={(e) => updateAction(i, { reportedIssue: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
              helperText="Em branco, usa o campo Interesse da ficha do cliente. Aparelho/modelo e Endereço da ficha também entram na O.S."
            />
            <Typography variant="caption" color="textSecondary">
              Se o atendimento já tiver uma O.S. em andamento, nenhuma outra é criada.
              Situações que avisam o cliente (em Avisos, na tela de O.S.) só disparam ao
              MUDAR de situação — criar já nela não manda mensagem.
            </Typography>
          </>
        );
      case "close_ticket": {
        /*
         * O atendimento é finalizado com o motivo escolhido aqui — a mesma
         * lista do modal de Finalizar, que alimenta o relatório de motivos.
         * "Sem motivo" só existe quando a empresa não exige: numa lista
         * obrigatória ela seria uma forma de escolher nada com o campo
         * parecendo preenchido.
         */
        const semMotivos = motivosDeFinalizacao.length === 0;
        return (
          <>
            <FormControl
              variant="outlined"
              margin="dense"
              fullWidth
              required={motivoObrigatorio}
              disabled={semMotivos}
            >
              <InputLabel>Motivo da finalização</InputLabel>
              <Select
                value={a.closeReasonId || ""}
                onChange={(e) =>
                  updateAction(i, { closeReasonId: e.target.value || null })
                }
                label="Motivo da finalização"
              >
                {!motivoObrigatorio && (
                  <MenuItem value="">
                    <em>Sem motivo</em>
                  </MenuItem>
                )}
                {motivosDeFinalizacao.map((m) => (
                  <MenuItem key={m.id} value={m.id}>
                    {m.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {semMotivos && (
              <Typography variant="caption" display="block" color="textSecondary">
                Nenhum motivo cadastrado. Cadastre em Configurações &rsaquo;
                Motivos de finalização para o relatório saber por que os
                atendimentos desta coluna foram encerrados.
              </Typography>
            )}
            <TextField
              label="Observação (opcional)"
              value={a.closeNote || ""}
              onChange={(e) => updateAction(i, { closeNote: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
              helperText="Fica gravada no atendimento, como a observação do modal de Finalizar. Não entra em contagem nenhuma."
            />
            <Typography variant="caption" display="block" color="textSecondary">
              O atendimento vai para Resolvidos e sai da coluna Suporte; o card
              continua nesta coluna. Vale o que a conexão configurou ao
              finalizar: mensagem de encerramento e avaliação, se estiverem
              ligadas. Finalizar retoma o agente de IA neste contato. Atendimento
              que já estava finalizado não é tocado. Se o cliente escrever de
              novo, o atendimento reabre normalmente.
            </Typography>
          </>
        );
      }
      case "create_activity":
        return (
          <>
            <TextField
              label="Descrição da atividade"
              value={a.body || ""}
              onChange={(e) => updateAction(i, { body: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
            <TextField
              label="Em quantos minutos"
              type="number"
              value={a.minutes || 60}
              onChange={(e) => updateAction(i, { minutes: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>{automation ? "Editar Automação" : "Nova Automação"}</span>
          <FormControlLabel
            control={
              <Switch color="primary" checked={active} onChange={(e) => setActive(e.target.checked)} />
            }
            label="Ativo"
          />
        </div>
      </DialogTitle>
      <DialogContent dividers>
        <TextField
          label="Nome da Automação"
          value={name}
          onChange={(e) => setName(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          required
        />
        <TextField
          label="Descrição"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          multiline
          minRows={2}
        />

        {/*
          Era "Executar retroativamente (em breve)": gravava `settings.retroactive`
          e nenhuma linha do backend lia — o mesmo defeito do "Intervalo entre
          Execuções". Desde 2026-09-18 é uma ação do Salvar: roda a automação
          uma vez nos cards que JÁ estão na coluna (só os em andamento; os
          encerrados ficam de fora de propósito). O número vem do servidor.
        */}
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={retroactive}
              onChange={(e) => setRetroactive(e.target.checked)}
              disabled={alcance ? alcance.elegiveis === 0 : false}
            />
          }
          label={
            alcance
              ? `Executar ao salvar nos ${alcance.elegiveis} card(s) que já estão nesta coluna`
              : "Executar ao salvar nos cards que já estão nesta coluna"
          }
        />
        {alcance && (alcance.encerrados > 0 || alcance.acimaDoTeto > 0) && (
          <Typography variant="caption" color="textSecondary" component="div" style={{ marginTop: -6, marginBottom: 6 }}>
            {alcance.encerrados > 0 &&
              `${alcance.encerrados} atendimento(s) encerrado(s) nesta coluna ficam de fora. `}
            {alcance.acimaDoTeto > 0 &&
              `Teto de 500 por vez: ${alcance.acimaDoTeto} ficam para uma próxima execução.`}
          </Typography>
        )}

        {/*
          O bloco "Intervalo entre Execuções" (valor + segundos/minutos/horas)
          saiu em 2026-09-17. Ele gravava em `settings` e NENHUMA linha do
          backend lia `settings` — a AssisTech configurou "30 minutos" ali
          acreditando que o template esperaria, e o template saía 2 s depois
          de o card entrar na coluna. Espera de verdade é a ação "Enviar funil
          de mensagens" (fila, com delayMinutes); o "Aguardar" é um sleep de
          até 5 min.
        */}
        {/*
          Era "(em breve)" desde 2026-07-09, gravado sem leitor. Desde
          2026-09-18 vale de verdade: fora do expediente a automação espera na
          fila e roda na próxima abertura (ver AdiarParaExpedienteService).
        */}
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={respectBusinessHours}
              onChange={(e) => setRespectBusinessHours(e.target.checked)}
            />
          }
          label="Respeitar horário de expediente"
        />
        <Typography variant="caption" color="textSecondary" component="div" style={{ marginTop: -6, marginBottom: 6 }}>
          {expediente === "nao"
            ? "Esta empresa não tem horário de expediente preenchido — a automação vai rodar na hora mesmo com o interruptor ligado. Preencha em Configurações › Horários de Expediente (ligue \"Gerenciamento de Expediente: Empresa\" nas Opções para a aba aparecer)."
            : "Fora do expediente a automação espera e roda na próxima abertura — os horários são os de Configurações › Horários de Expediente."}
        </Typography>

        <Divider style={{ margin: "16px 0" }} />

        {/* GATILHOS */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2">GATILHOS</Typography>
          <Button size="small" color="primary" onClick={() => setTriggers((p) => [...p, { type: "on_enter" }])}>
            + Adicionar Gatilho
          </Button>
        </div>
        {triggers.map((t, i) => (
          <Paper key={i} variant="outlined" style={{ padding: 8, marginTop: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <FormControl variant="outlined" margin="dense" fullWidth>
                <InputLabel>Tipo de Gatilho</InputLabel>
                <Select value={t.type} onChange={(e) => updateTrigger(i, { type: e.target.value })} label="Tipo de Gatilho">
                  {TRIGGER_TYPES.map((tt) => (
                    <MenuItem key={tt.value} value={tt.value}>
                      {tt.label}
                      {tt.soon ? " (em breve)" : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <IconButton aria-label="Remover" size="small" onClick={() => setTriggers((p) => p.filter((_, idx) => idx !== i))}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </div>
            {isTimeTrigger(t.type) && (
              <CampoDePrazo
                gatilho={t}
                tagId={tagId}
                onChange={(minutos) => updateTrigger(i, { minutes: minutos, days: undefined })}
                onChangeHorario={(patch) => updateTrigger(i, patch)}
              />
            )}
            {/*
              "Sem Interação" ignora atendimento finalizado por padrão. Numa
              coluna de cadência isso deixa parado o lead que respondeu e teve
              a conversa finalizada; com a opção, ele volta a contar. Só vale
              em coluna (na raia "Em aberto" o servidor ignora).
            */}
            {t.type === "no_interaction" && !!tagId && (
              <FormControlLabel
                style={{ marginTop: 4 }}
                control={
                  <Checkbox
                    color="primary"
                    checked={t.includeClosed === true}
                    onChange={(e) => updateTrigger(i, { includeClosed: e.target.checked || undefined })}
                  />
                }
                label={
                  <Typography variant="body2">
                    Incluir atendimentos finalizados{" "}
                    <Typography component="span" variant="caption" color="textSecondary">
                      (vale para quem completar o prazo a partir de agora; quem já estava parado há mais tempo não dispara)
                    </Typography>
                  </Typography>
                }
              />
            )}
            {/*
              Execução recorrente: nos dias marcados, no horário, a automação
              roda em TODOS os cards que estão na coluna naquele momento (só
              os em andamento, teto de 500). "Todo sábado às 9h" é marcar
              sábado e 09:00. O monitor passa a cada 5 min, e o horário cai
              numa passada só — ver recorrencia.ts no backend.
            */}
            {t.type === "client_waiting" && (
              <div style={{ marginTop: 6 }}>
                <TextField
                  label="Minutos sem resposta"
                  type="number"
                  value={t.minutes ?? ""}
                  onChange={(e) => updateTrigger(i, { minutes: e.target.value === "" ? "" : Number(e.target.value) })}
                  variant="outlined"
                  margin="dense"
                  inputProps={{ min: 1, max: 10080 }}
                  style={{ width: 200 }}
                />
                <Typography variant="caption" color="textSecondary" component="div">
                  Roda quando o atendimento está aceito por alguém da equipe, o cliente
                  escreveu e ninguém respondeu nesse tempo (painel, celular ou agente).
                  Uma vez por fala do cliente. &quot;Ok&quot;, &quot;obrigado&quot; e
                  &quot;vou ver&quot; não contam. Só vale para o que o cliente escrever
                  depois de a automação ser salva.
                </Typography>
              </div>
            )}
            {t.type === "on_accept" && (
              <Typography variant="caption" color="textSecondary" component="div" style={{ marginTop: 6 }}>
                Roda quando alguém aceita o atendimento (botão Aceitar ou resposta
                pelo celular) com o card nesta coluna. A distribuição automática e
                a ação "Vincular Responsável" não disparam.
              </Typography>
            )}
            {t.type === "message_received" && (
              <Typography variant="caption" color="textSecondary" component="div" style={{ marginTop: 6 }}>
                Roda toda vez que o cliente mandar uma mensagem com o card nesta
                coluna. Como dispara a cada mensagem, prefira ações como mover de
                coluna, avisar no painel ou pausar o agente — um template/mensagem
                sairia a cada resposta do cliente.
              </Typography>
            )}
            {t.type === "funnel_completed_no_reply" && (
              <Typography variant="caption" color="textSecondary" component="div" style={{ marginTop: 6 }}>
                Roda 4 horas depois que o funil de mensagem enviado por esta coluna
                termina o último passo, se o cliente NUNCA respondeu e o card ainda
                está nesta coluna. A espera dá tempo de o cliente responder à
                última mensagem. Se ele respondeu
                qualquer coisa durante o funil, não dispara. Use com a ação
                &quot;Mudar de Coluna&quot; para mandar o card para algo como
                &quot;Sem retorno&quot;. Precisa de uma automação de funil nesta
                mesma coluna.
              </Typography>
            )}
            {t.type === "recurring" && (
              <div style={{ marginTop: 6 }}>
                <FormGroup row>
                  {DIAS_DA_SEMANA.map((d) => (
                    <FormControlLabel
                      key={d.value}
                      control={
                        <Checkbox
                          size="small"
                          color="primary"
                          checked={(t.weekdays || []).includes(d.value)}
                          onChange={(e) => {
                            const atuais = t.weekdays || [];
                            updateTrigger(i, {
                              weekdays: e.target.checked
                                ? [...atuais, d.value]
                                : atuais.filter((x) => x !== d.value),
                            });
                          }}
                        />
                      }
                      label={d.label}
                    />
                  ))}
                </FormGroup>
                <TextField
                  label="Horário"
                  type="time"
                  value={t.time || ""}
                  onChange={(e) => updateTrigger(i, { time: e.target.value })}
                  variant="outlined"
                  margin="dense"
                  InputLabelProps={{ shrink: true }}
                  inputProps={{ step: 300 }}
                />
                <Typography variant="caption" color="textSecondary" component="div">
                  Nos dias marcados, neste horário, a automação roda em todos os
                  cards em andamento que estiverem nesta coluna. Card que
                  entrar depois do horário só entra na próxima vez.
                </Typography>
              </div>
            )}
          </Paper>
        ))}

        <Divider style={{ margin: "16px 0" }} />

        {/* AÇÕES */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="subtitle2">AÇÕES</Typography>
          <Button size="small" color="primary" onClick={() => setActions((p) => [...p, { type: "message", body: "" }])}>
            + Adicionar Ação
          </Button>
        </div>
        <Typography variant="caption" color="textSecondary">
          As mensagens têm um atraso de segurança entre si para evitar bloqueios.
        </Typography>
        {actions.map((a, i) => (
          <Paper key={i} variant="outlined" style={{ padding: 8, marginTop: 6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <FormControl variant="outlined" margin="dense" fullWidth>
                <InputLabel>Tipo de Ação</InputLabel>
                <Select value={a.type} onChange={(e) => updateAction(i, { type: e.target.value })} label="Tipo de Ação">
                  {ACTION_TYPES.map((at) => (
                    <MenuItem key={at.value} value={at.value}>
                      {at.label}
                      {at.soon ? " (em breve)" : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <IconButton aria-label="Remover" size="small" onClick={() => setActions((p) => p.filter((_, idx) => idx !== i))}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </div>
            {renderActionConfig(a, i)}
          </Paper>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={saving}>
          Cancelar
        </Button>
        <Button onClick={handleSave} color="primary" variant="contained" disabled={saving}>
          Salvar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default AutomationBuilderModal;
