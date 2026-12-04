import React, { useState, useEffect, useRef } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Checkbox from "@material-ui/core/Checkbox";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import MenuItem from "@material-ui/core/MenuItem";
import IconButton from "@material-ui/core/IconButton";
import Typography from "@material-ui/core/Typography";
import Divider from "@material-ui/core/Divider";
import Chip from "@material-ui/core/Chip";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import SaveOutlinedIcon from "@material-ui/icons/SaveOutlined";
import PhoneOutlinedIcon from "@material-ui/icons/PhoneOutlined";
import Tooltip from "@material-ui/core/Tooltip";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  rotuloDoAnuncio,
  tipoDoAnuncio,
  rotuloDaOrigem,
  detalheDaOrigem,
  comoFoiReconhecida,
} from "../../helpers/origemDoLead";
import tagTones from "../../helpers/tagTones";
import {
  ORIGENS_DO_LEAD,
  rotuloDaOrigemDoLead,
  origemInferida,
} from "../../helpers/origemDoLeadManual";
import {
  lerContatosCompartilhados,
  resumoDeContatos,
} from "../../helpers/contatoCompartilhado";
import { previaDaLocalizacao } from "../../helpers/localizacaoDaMensagem";
import TicketStageSelect from "../TicketStageSelect";
import TipoDoValorSelect from "../TipoDoValorSelect";
import useTipoDoValor from "../../hooks/useTipoDoValor";
import { CANAIS_DA_VENDA, salvarCanalDaVenda } from "../SaleChannelDialog";
import TicketNotes from "../TicketNotes";
import { frase as fraseDoEvento } from "../TicketEventMarker";
import TicketTasks from "../TicketTasks";
import ContactAiSummary from "../ContactAiSummary";
import HistoricoDeValor from "../HistoricoDeValor";
import ModoDoValor, { MODO_NOVA, MODO_CORRIGIR } from "../ModoDoValor";
import LigarAgoraButton from "../LigarAgoraButton";
import { valorEmReais } from "../../helpers/valorEmReais";
import { AUTORIA, autoriaDoEvento } from "../../helpers/autoriaDoEvento";

const CHANNEL_LABEL = {
  iasolution: "iaSolution",
  official: "Oficial",
  baileys: "WhatsApp",
  hub: "Hub",
  instagram: "Instagram",
  uazapi: "uazapi",
};

const formatBRL = (v) =>
  (Number(v) || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

const formatDate = (s) =>
  s
    ? new Date(s).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

/** Vocabulario do builder de automacoes — o mesmo que a equipe leu ao montar. */
const ROTULO_DA_ACAO = {
  message: "mensagem enviada",
  sms: "SMS enviado",
  template: "template enviado",
  move_column: "movido de coluna",
  add_tag: "tag adicionada",
  remove_tag: "tag removida",
  assign_user: "responsavel vinculado",
  notify: "aviso no painel",
  agent_pause: "agente pausado",
  agent_resume: "agente retomado",
  agent_followup: "follow-up do agente iniciado",
  create_activity: "atividade criada",
  create_service_order: "O.S. criada",
  close_ticket: "atendimento finalizado",
  delay: "aguardou",
  meta_audience: "enviado ao publico da Meta",
  meta_event: "conversao enviada a Meta",
  funnel: "funil de mensagens",
  webhook: "webhook",
};

/**
 * Junta a linha do tempo do atendimento com as execucoes das automacoes numa
 * lista so, mais recente em cima. Cada item vira { id, quando, partes, quem }:
 * `partes` no formato do marcador da conversa ({t} texto / {n} destaque), para
 * a mesma frase aparecer nos dois lugares.
 */
const montarHistorico = (eventos, runs) => {
  const itens = [];
  for (const e of Array.isArray(eventos) ? eventos : []) {
    const partes = fraseDoEvento(e);
    if (!partes) continue;
    itens.push({
      id: `e${e.id}`,
      quando: e.createdAt,
      partes,
      autoria: autoriaDoEvento(e),
    });
  }
  for (const r of Array.isArray(runs) ? runs : []) {
    // A rota devolve `acoes` (ja parseadas); `actions` era o nome antigo, e
    // lendo so ele o detalhe das acoes nunca aparecia aqui.
    const lista = Array.isArray(r.acoes) ? r.acoes : Array.isArray(r.actions) ? r.actions : [];
    // Envio que o SISTEMA fez sozinho (conversao da Meta no agendamento/venda):
    // nao e automacao de ninguem, e a frase diz isso.
    if (r.event === "system") {
      const a = lista[0] || {};
      itens.push({
        id: `r${r.id}`,
        quando: r.createdAt,
        partes: [
          { t: "Sistema: " },
          { n: r.automationName || "envio automatico" },
          { t: a.ok === false ? " FALHOU" : " enviada" },
          { t: a.motivo ? ` (${a.motivo})` : "" },
        ],
        autoria: "sistema",
      });
      continue;
    }
    const acoes = lista
      .map((a) => {
        const rotulo = ROTULO_DA_ACAO[a.type] || a.type;
        if (a.ok) return rotulo;
        return `${rotulo} FALHOU${a.motivo ? ` (${a.motivo})` : ""}`;
      })
      .join(", ");
    const gatilho =
      r.event === "on_leave" ? "ao sair de " : r.event === "idle_column" ? "por inatividade em " : "ao entrar em ";
    itens.push({
      id: `r${r.id}`,
      quando: r.createdAt,
      partes: [
        { t: "Automacao " },
        { n: r.automationName || "?" },
        { t: ` ${gatilho}` },
        { n: r.columnName || "Em aberto" },
        { t: acoes ? `: ${acoes}` : "" },
      ],
      autoria: "automacao",
    });
  }
  itens.sort((a, b) => new Date(b.quando) - new Date(a.quando));
  return itens;
};

/** O status do ticket em português — "pending" na tela não diz nada à equipe. */
const ROTULO_DO_STATUS = {
  pending: "Aguardando",
  open: "Em atendimento",
  closed: "Finalizado",
  group: "Grupo",
};

/*
 * Layout em duas colunas: à esquerda o que se FAZ com o negócio (valor, etapa,
 * notas, tarefas, histórico); à direita o que se CONSULTA (contato, origem,
 * etiquetas, campos, datas). Em tela estreita as colunas empilham.
 */
const useStyles = makeStyles((theme) => ({
  titulo: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap",
  },
  tituloNome: { fontSize: 20, fontWeight: 600, lineHeight: 1.2 },
  tituloSub: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
    marginTop: 4,
    fontSize: 13,
    color: theme.palette.text.secondary,
  },
  tituloValor: { textAlign: "right" },
  grade: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)",
    gap: 16,
    [theme.breakpoints.down("sm")]: { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  coluna: { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 },
  secao: {
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: 8,
    padding: 14,
  },
  secaoTitulo: {
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: theme.palette.text.secondary,
    marginBottom: 12,
  },
  campo: { marginBottom: 12, "&:last-child": { marginBottom: 0 } },
  campoRotulo: {
    fontSize: 12,
    color: theme.palette.text.secondary,
    marginBottom: 4,
  },
  campoValor: { wordBreak: "break-word" },
  dupla: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    gap: 12,
    marginBottom: 12,
    "&:last-child": { marginBottom: 0 },
    [theme.breakpoints.down("xs")]: { gridTemplateColumns: "minmax(0, 1fr)" },
  },
  dica: { color: theme.palette.text.secondary, fontSize: "0.78rem" },
}));

const Secao = ({ titulo, extra, children }) => {
  const classes = useStyles();
  return (
    <div className={classes.secao}>
      {(titulo || extra) && (
        <div
          className={classes.secaoTitulo}
          style={{ display: "flex", justifyContent: "space-between", gap: 8 }}
        >
          <span>{titulo}</span>
          {extra}
        </div>
      )}
      {children}
    </div>
  );
};

const Campo = ({ label, children }) => {
  const classes = useStyles();
  return (
    <div className={classes.campo}>
      <div className={classes.campoRotulo}>{label}</div>
      <div className={classes.campoValor}>{children}</div>
    </div>
  );
};

const CardDetailsModal = ({
  open,
  onClose,
  ticket,
  onChanged,
  onOpenTicket,
  onChat,
  onCall,
  onValueSaved,
}) => {
  const classes = useStyles();
  const [full, setFull] = useState(null);
  // Valor do negócio editável aqui mesmo: lançar valor É fechar a venda, e o
  // backend move o card para a coluna de fechamento na primeira vez.
  const [valorInput, setValorInput] = useState("");
  const [modoValor, setModoValor] = useState(MODO_NOVA);
  // muda a cada lançamento, para o histórico de valores reler
  const [versaoDoValor, setVersaoDoValor] = useState(0);
  // Lançar o valor não fecha a venda por padrão (ver SetKanbanValueService).
  const [moverFechamento, setMoverFechamento] = useState(false);
  const [salvandoValor, setSalvandoValor] = useState(false);
  const [fields, setFields] = useState([]);
  const [conversion, setConversion] = useState(null);
  // Tudo o que aconteceu com este lead, num lugar so: a linha do tempo do
  // atendimento (aceite, transferencia, etapa, finalizacao, ligacao — a mesma
  // que a conversa mostra como marcador) + as execucoes das automacoes do
  // Kanban (template enviado, tag, responsavel...). Recolhido por padrao: e
  // consulta, nao acao.
  const [historico, setHistorico] = useState([]);
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState("");
  // Campos do card que algum template de automação/funil usa como variável
  // ("Valor da promoção"): aparecem prontos para preencher, com o nome exato.
  const [camposDeTemplate, setCamposDeTemplate] = useState([]);
  const [valoresDeTemplate, setValoresDeTemplate] = useState({});
  const [newValue, setNewValue] = useState("");

  const ticketId = ticket?.id;
  // dados: prioriza o que veio da API; cai para o objeto do card
  const t = full || ticket || {};

  // Como a venda foi feita ("" = não informado). Segue o ticket carregado;
  // o select grava na hora.
  const [canalDaVenda, setCanalDaVenda] = useState("");
  useEffect(() => {
    setCanalDaVenda(t.saleChannel || "");
  }, [t.id, t.saleChannel]);

  // Mensalidade × pagamento único — só onde a empresa ligou (Opções). Com
  // valor já lançado, trocar aqui grava na hora; sem valor, vai junto com ele.
  const tipoDoValorLigado = useTipoDoValor();
  const [tipoDoValor, setTipoDoValor] = useState("");
  useEffect(() => {
    setTipoDoValor(t.valueKind || "");
  }, [t.id, t.valueKind]);

  /*
   * As ETIQUETAS da empresa (`kanban=0`), para marcar/desmarcar aqui mesmo.
   *
   * As colunas do funil ficam de fora: a etapa se muda arrastando o card ou
   * pelo seletor de etapa logo acima, caminhos que registram a movimentação,
   * disparam as automações e devolvem a conversão. E um card com duas tags de
   * coluna apareceria em duas raias ao mesmo tempo, porque o quadro desenha
   * cada raia filtrando quem tem aquela tag.
   */
  const [etiquetas, setEtiquetas] = useState([]);
  const [marcando, setMarcando] = useState(false);

  const idsDasTagsDoCard = (t.tags || []).map((x) => String(x.id));
  const etiquetasDisponiveis = etiquetas.filter(
    (e) => !idsDasTagsDoCard.includes(String(e.id))
  );
  const ehColuna = (tag) =>
    Number(tag?.kanban) === 1 ||
    !etiquetas.some((e) => String(e.id) === String(tag?.id));

  const marcarEtiqueta = async (tagId) => {
    if (!ticketId || !tagId) return;
    setMarcando(true);
    try {
      await api.put(`/ticket-tags/${ticketId}/${tagId}`);
      await loadAll();
      notify();
    } catch (err) {
      toastError(err);
    } finally {
      setMarcando(false);
    }
  };

  const desmarcarEtiqueta = async (tagId) => {
    if (!ticketId || !tagId) return;
    setMarcando(true);
    try {
      await api.delete(`/ticket-tags/${ticketId}/${tagId}`);
      await loadAll();
      notify();
    } catch (err) {
      toastError(err);
    } finally {
      setMarcando(false);
    }
  };

  /*
   * Nome do contato: editável aqui porque o card é onde se organiza o funil, e
   * lead que chega como "5511…" ou com o apelido do WhatsApp só era renomeável
   * abrindo a conversa. O NÚMERO fica de leitura: ele é a identidade do
   * contato — trocá-lo colide com contato existente e redireciona conversa.
   */
  const [nomeInput, setNomeInput] = useState("");
  const [salvandoNome, setSalvandoNome] = useState(false);
  useEffect(() => {
    setNomeInput(t.contact?.name || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id, t.contact?.name]);

  const handleSalvarNome = async () => {
    const nome = nomeInput.trim();
    if (!ticketId || !nome || nome === (t.contact?.name || "")) return;
    setSalvandoNome(true);
    try {
      await api.put(`/kanban/tickets/${ticketId}/contact-name`, { nome });
      await loadAll();
      notify();
      toast.success("Nome atualizado.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvandoNome(false);
    }
  };

  /*
   * Responsável: a mesma chamada da transferência da tela de atendimento
   * (`PUT /tickets/:id`), que é quem emite o socket e carimba a linha do
   * tempo. Uma segunda implementação aqui transferiria sem registrar.
   */
  const [usuarios, setUsuarios] = useState([]);
  const [salvandoResp, setSalvandoResp] = useState(false);

  const handleTrocarResponsavel = async (userId) => {
    if (!ticketId) return;
    setSalvandoResp(true);
    try {
      await api.put(`/tickets/${ticketId}`, {
        userId: userId === "" ? null : Number(userId),
        // Tirar o responsável devolve à fila — mas só o que está EM
        // atendimento. Mandando "pending" sempre, um atendimento finalizado
        // era reaberto (e o agente de IA acordava) só por limpar o campo.
        ...(userId === "" && t.status === "open"
          ? { status: "pending" }
          : {}),
      });
      await loadAll();
      notify();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvandoResp(false);
    }
  };

  /*
   * Origem do lead: o que a tela INFERE (anúncio, landing, conexão da
   * conversa) e o que a pessoa DIZ. O dito vence e fica gravado; sem nada
   * dito, a tela mostra a inferência — e quando não dá para inferir, o campo
   * pergunta em vez de afirmar. Ver `helpers/origemDoLeadManual.js`.
   */
  const [salvandoOrigem, setSalvandoOrigem] = useState(false);
  const inferida = origemInferida(t, conversion);

  const handleTrocarOrigem = async (valor) => {
    if (!ticketId) return;
    setSalvandoOrigem(true);
    try {
      await api.put(`/kanban/tickets/${ticketId}/lead-source`, {
        origem: valor === "" ? null : valor,
      });
      await loadAll();
      notify();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvandoOrigem(false);
    }
  };

  /*
   * Etiquetas e usuários da empresa não mudam enquanto o card está aberto, mas
   * o `loadAll` roda de novo a cada edição (valor, campo, etiqueta,
   * responsável): eram 7 requisições por clique, duas delas para buscar
   * exatamente o que já estava na tela. Carregam uma vez por abertura.
   */
  const listasCarregadas = useRef(false);

  const loadAll = async () => {
    if (!ticketId) return;
    setLoading(true);
    const buscarListas = !listasCarregadas.current;
    try {
      const [ticketRes, fieldsRes, conversionRes, eventosRes, runsRes, tagsRes, usersRes, camposRes] = await Promise.all([
        api.get(`/tickets/${ticketId}`).catch(() => ({ data: null })),
        api.get(`/ticket-custom-fields/${ticketId}`).catch(() => ({ data: [] })),
        api
          .get(`/kanban/tickets/${ticketId}/conversion`)
          .catch(() => ({ data: null })),
        api.get(`/tickets/${ticketId}/events`).catch(() => ({ data: [] })),
        api
          .get("/kanban-automations/runs", { params: { ticketId, pageNumber: 1 } })
          .catch(() => ({ data: { runs: [] } })),
        buscarListas
          ? api.get("/tags/list").catch(() => ({ data: [] }))
          : Promise.resolve(null),
        // `/users/` é paginada (20 por página): empresa com mais atendentes
        // via o seletor de responsável cortado. `/users/list` traz todos.
        buscarListas
          ? api.get("/users/list").catch(() => ({ data: [] }))
          : Promise.resolve(null),
        buscarListas
          ? api.get("/kanban-automations/campos-do-card").catch(() => ({ data: { campos: [] } }))
          : Promise.resolve(null),
      ]);
      if (camposRes) setCamposDeTemplate(camposRes.data?.campos || []);
      if (ticketRes.data) setFull(ticketRes.data);
      setFields(fieldsRes.data || []);
      setConversion(conversionRes.data || null);
      setHistorico(montarHistorico(eventosRes.data, runsRes.data?.runs));
      if (usersRes) setUsuarios(usersRes.data?.users || usersRes.data || []);
      if (tagsRes) {
        setEtiquetas(
          (Array.isArray(tagsRes.data) ? tagsRes.data : []).filter(
            (x) => Number(x.kanban) !== 1
          )
        );
      }
      if (buscarListas) listasCarregadas.current = true;
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      listasCarregadas.current = false;
      setFull(null);
      setFields([]);
      setConversion(null);
      setHistorico([]);
      setHistoricoAberto(false);
      setNewName("");
      setNewValue("");
      // Campo VAZIO e "nova venda" quando o card já tem valor: o cliente que
      // volta cai no mesmo card, e o campo preenchido fazia a segunda venda
      // apagar a primeira.
      setValorInput("");
      setModoValor(MODO_NOVA);
      setMoverFechamento(false);
      loadAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ticketId]);

  const notify = () => onChanged && onChanged();

  const handleSalvarValor = async () => {
    const valor = valorEmReais(valorInput);
    const tinhaValor = Number(full?.value ?? ticket?.value) > 0;
    const novaVenda = tinhaValor && modoValor === MODO_NOVA;
    setSalvandoValor(true);
    try {
      const { data } = await api.put(`/kanban/tickets/${ticketId}/value`, {
        value: valor,
        novaVenda,
        moverParaFechamento: moverFechamento,
        ...(tipoDoValorLigado ? { valueKind: tipoDoValor || null } : {}),
      });
      setFull((prev) =>
        prev
          ? { ...prev, value: data?.value ?? valor, valueKind: data?.valueKind ?? prev.valueKind ?? null }
          : prev
      );
      if (data?.movedToColumn?.name) {
        toast.success(`Negócio movido para "${data.movedToColumn.name}".`);
      } else if (novaVenda) {
        toast.success("Nova venda lançada.");
      }
      // Campo limpo depois de QUALQUER lançamento (2026-12-03): no primeiro
      // valor ele ficava com o número, o botão virava "Lançar venda" e o
      // segundo clique somava a mesma venda (Jeferson, Empresa 1: 799 → 1.598).
      setValorInput("");
      setModoValor(MODO_NOVA);
      setVersaoDoValor((v) => v + 1);
      onValueSaved && onValueSaved(data);
      notify();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvandoValor(false);
    }
  };

  const handleSaveField = async (field) => {
    try {
      await api.post(`/ticket-custom-fields/${ticketId}`, {
        name: field.name,
        value: field.value,
      });
      toast.success("Campo salvo!");
      notify();
    } catch (err) {
      toastError(err);
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.delete(`/ticket-custom-fields/${id}`);
      setFields((prev) => prev.filter((f) => f.id !== id));
      notify();
    } catch (err) {
      toastError(err);
    }
  };

  const chaveDoCampo = (nome) =>
    String(nome || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const handleSalvarCampoDeTemplate = async (nome) => {
    try {
      await api.post(`/ticket-custom-fields/${ticketId}`, {
        name: nome,
        value: valoresDeTemplate[nome] || "",
      });
      setValoresDeTemplate((prev) => ({ ...prev, [nome]: "" }));
      const { data } = await api.get(`/ticket-custom-fields/${ticketId}`);
      setFields(data || []);
      toast.success("Campo salvo!");
      notify();
    } catch (err) {
      toastError(err);
    }
  };

  const handleAdd = async () => {
    if (!newName.trim()) {
      toast.warn("Informe o nome do campo.");
      return;
    }
    try {
      await api.post(`/ticket-custom-fields/${ticketId}`, {
        name: newName.trim(),
        value: newValue,
      });
      setNewName("");
      setNewValue("");
      const { data } = await api.get(`/ticket-custom-fields/${ticketId}`);
      setFields(data || []);
      notify();
    } catch (err) {
      toastError(err);
    }
  };

  if (!ticket) return null;

  const statusRotulo = ROTULO_DO_STATUS[t.status] || t.status || "—";
  const canalRotulo =
    CHANNEL_LABEL[t.whatsapp?.channel] || t.whatsapp?.channel || "—";

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      {/* Cabeçalho: quem é, em que pé está e quanto vale — o que se quer
          saber antes de ler qualquer outra coisa. */}
      <DialogTitle disableTypography>
        <div className={classes.titulo}>
          <div style={{ minWidth: 0 }}>
            <div className={classes.tituloNome}>
              {ticket.nomeDoLead || t.contact?.name || "Detalhes do card"}
            </div>
            <div className={classes.tituloSub}>
              <span>{t.contact?.number || "—"}</span>
              <Chip
                size="small"
                label={statusRotulo}
                color={t.status === "open" ? "primary" : "default"}
                variant={t.status === "closed" ? "outlined" : "default"}
                style={{ height: 20 }}
              />
              <span>{t.user?.name ? `com ${t.user.name}` : "sem responsável"}</span>
            </div>
          </div>
          <div className={classes.tituloValor}>
            <div className={classes.campoRotulo} style={{ marginBottom: 0 }}>
              Valor do negócio
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: "#159F5B" }}>
              {formatBRL(t.value)}
            </div>
          </div>
        </div>
      </DialogTitle>
      <DialogContent dividers>
        <div className={classes.grade}>
          {/* ===== Coluna principal: o que se FAZ com o negócio ===== */}
          <div className={classes.coluna}>
            <Secao titulo="Negócio">
              <Campo label="Lançar valor">
                {Number(t.value) > 0 && (
                  <ModoDoValor
                    modo={modoValor}
                    total={t.value}
                    onChange={(m) => {
                      setModoValor(m);
                      setValorInput(m === MODO_CORRIGIR ? String(t.value) : "");
                    }}
                  />
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <TextField
                    size="small"
                    variant="outlined"
                    placeholder="0,00"
                    value={valorInput}
                    onChange={(e) => setValorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSalvarValor();
                    }}
                    inputProps={{ inputMode: "decimal", style: { width: 120 } }}
                  />
                  <Button
                    size="small"
                    variant="contained"
                    color="primary"
                    onClick={handleSalvarValor}
                    disabled={salvandoValor || !ticketId}
                  >
                    {Number(t.value) > 0
                      ? modoValor === MODO_NOVA
                        ? "Lançar venda"
                        : "Atualizar"
                      : "Salvar valor"}
                  </Button>
                </div>
                {tipoDoValorLigado && (
                  <div style={{ marginTop: 6, maxWidth: 260 }}>
                    <TipoDoValorSelect
                      value={tipoDoValor}
                      onChange={async (novo) => {
                        const anterior = tipoDoValor;
                        setTipoDoValor(novo);
                        if (!(Number(t.value) > 0)) return; // vai junto com o valor
                        try {
                          await api.put(`/kanban/tickets/${t.id || ticket.id}/value-kind`, { tipo: novo || null });
                          setFull((prev) => (prev ? { ...prev, valueKind: novo || null } : prev));
                          notify();
                        } catch (err) {
                          setTipoDoValor(anterior);
                          toastError(err);
                        }
                      }}
                    />
                  </div>
                )}
                {/* Em todo lançamento: o card com valor (orçamento) também fecha quando
              a venda acontece. Desmarcada, nunca move. */}
                {(
                  <FormControlLabel
                    style={{ marginLeft: 0, marginTop: 2 }}
                    control={
                      <Checkbox
                        size="small"
                        color="primary"
                        checked={moverFechamento}
                        onChange={(e) => setMoverFechamento(e.target.checked)}
                      />
                    }
                    label={
                      <span style={{ fontSize: 13 }}>
                        Venda fechada (mover para a coluna de fechamento)
                      </span>
                    }
                  />
                )}
                {/* Só aparece quando a venda fechou com % gravado: nulo é "sem
                    comissão configurada", e uma linha "R$ 0,00" afirmaria outra coisa. */}
                {t.commissionAmount !== null && t.commissionAmount !== undefined && (
                  <div className={classes.dica} style={{ marginTop: 4 }}>
                    Comissão: {formatBRL(t.commissionAmount)}
                    {t.commissionRate !== null && t.commissionRate !== undefined
                      ? ` (${String(t.commissionRate).replace(".", ",")}%)`
                      : ""}
                  </div>
                )}
              </Campo>

              <div className={classes.dupla}>
                {/* O MESMO controle do cabeçalho do atendimento: passa pela via
                    única de trocar de coluna e dispara as automações — igual a
                    arrastar o card. Depois da troca, `loadAll` relê o ticket e
                    `notify` manda o quadro recarregar. */}
                <Campo label="Etapa do funil">
                  <TicketStageSelect
                    ticket={t}
                    onChanged={() => {
                      loadAll();
                      notify();
                    }}
                  />
                </Campo>
                {/* Responsável: mesma chamada da transferência da tela de
                    atendimento. "Sem responsável" devolve à fila (pending). */}
                <Campo label="Responsável">
                  <TextField
                    select
                    fullWidth
                    size="small"
                    variant="outlined"
                    value={t.user?.id || ""}
                    disabled={salvandoResp}
                    onChange={(e) => handleTrocarResponsavel(e.target.value)}
                    SelectProps={{ displayEmpty: true }}
                  >
                    <MenuItem value="">Sem responsável</MenuItem>
                    {usuarios.map((u) => (
                      <MenuItem key={u.id} value={u.id}>
                        {u.name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Campo>
              </div>

              {/* Como a venda foi feita — o mesmo dado da pergunta que aparece ao
                  entrar na coluna de fechamento; aqui dá para responder depois ou
                  corrigir. É daqui que o relatório de vendedores conta as vendas
                  de ligação. */}
              <div className={classes.dupla}>
                <Campo label="Como a venda foi feita">
                  <TextField
                    select
                    fullWidth
                    size="small"
                    variant="outlined"
                    value={canalDaVenda}
                    onChange={async (e) => {
                      const novo = e.target.value || null;
                      const anterior = canalDaVenda;
                      setCanalDaVenda(e.target.value);
                      try {
                        await salvarCanalDaVenda(t.id || ticket.id, novo);
                        notify();
                      } catch (err) {
                        setCanalDaVenda(anterior);
                        toastError(err);
                      }
                    }}
                    SelectProps={{ displayEmpty: true }}
                  >
                    <MenuItem value="">Não informado</MenuItem>
                    {CANAIS_DA_VENDA.map((c) => (
                      <MenuItem key={c.value} value={c.value}>
                        {c.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </Campo>
                <div />
              </div>
            </Secao>

            {/* Notas logo depois do negócio: é o que o cliente pediu para o card
                — anotar a tentativa de contato e ver as anteriores. Mesmas notas
                da conversa; `notify()` faz o card mostrar a mais recente. */}
            <Secao titulo="Notas">
              <TicketNotes ticketId={ticketId} onChanged={notify} />
            </Secao>

            {/* As tarefas do atendimento — com prazo e aviso. O mesmo bloco do
                painel ao lado da conversa. */}
            <Secao titulo="Tarefas">
              <TicketTasks
                ticketId={ticketId}
                contactId={t.contactId || t.contact?.id}
                ticket={t}
                onChanged={notify}
              />
            </Secao>

            <Secao titulo="Histórico">
              <Campo label="Vendas">
                <HistoricoDeValor
                  ticketId={ticketId}
                  versao={versaoDoValor}
                  onDesfeito={(data) => {
                    setFull((prev) => (prev ? { ...prev, value: data?.value ?? prev.value } : prev));
                    setVersaoDoValor((v) => v + 1);
                    notify();
                  }}
                />
              </Campo>
              {/*
                Historico do lead: etapas, aceite, transferencia, finalizacao,
                ligacao e o que cada automacao fez — os mesmos fatos que a
                conversa mostra como marcador, juntos e por lead. Recolhido por
                padrao: e consulta, nao acao.
              */}
              <div
                className={classes.campoRotulo}
                style={{ cursor: "pointer", userSelect: "none", marginTop: 8 }}
                onClick={() => setHistoricoAberto((v) => !v)}
              >
                {historicoAberto ? "▾" : "▸"} Movimentações do lead
                {historico.length ? ` (${historico.length})` : ""}
              </div>
              {historicoAberto && (
                <div style={{ fontSize: 13 }}>
                  {historico.length === 0 ? (
                    <span className={classes.dica}>
                      Nenhuma movimentação registrada para este card.
                    </span>
                  ) : (
                    historico.map((item) => {
                      const { Icone, rotulo, curto } = AUTORIA[item.autoria] || AUTORIA.sistema;
                      return (
                      <div key={item.id} style={{ display: "flex", gap: 8, marginBottom: 4, alignItems: "flex-start" }}>
                        <Tooltip title={rotulo}>
                          <Icone
                            aria-label={rotulo}
                            style={{ fontSize: 16, marginTop: 1, flexShrink: 0 }}
                            color={item.autoria === "automacao" ? "primary" : "inherit"}
                          />
                        </Tooltip>
                        <span className={classes.dica} style={{ minWidth: 110 }}>
                          {formatDate(item.quando)}
                        </span>
                        <span style={{ flex: 1 }}>
                          {item.partes.map((parte, i) =>
                            parte.n !== undefined ? (
                              <b key={i}>{parte.n}</b>
                            ) : (
                              <React.Fragment key={i}>{parte.t}</React.Fragment>
                            )
                          )}
                          {item.autoria !== "atendente" && (
                            <span className={classes.dica}> · {curto}</span>
                          )}
                        </span>
                      </div>
                      );
                    })
                  )}
                </div>
              )}
            </Secao>
          </div>

          {/* ===== Coluna lateral: o que se CONSULTA ===== */}
          <div className={classes.coluna}>
            <Secao titulo="Contato">
              {/* Nome editável: Enter ou o botão salvam. O NÚMERO fica de
                  leitura — é a identidade do contato. */}
              <Campo label="Nome">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <TextField
                    fullWidth
                    size="small"
                    variant="outlined"
                    value={nomeInput}
                    placeholder="nome do cliente"
                    onChange={(e) => setNomeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSalvarNome();
                    }}
                    inputProps={{ maxLength: 120 }}
                  />
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={handleSalvarNome}
                    disabled={
                      salvandoNome ||
                      !nomeInput.trim() ||
                      nomeInput.trim() === (t.contact?.name || "")
                    }
                  >
                    Salvar
                  </Button>
                </div>
              </Campo>
              <div className={classes.dupla}>
                <Campo label="Número">{t.contact?.number || "—"}</Campo>
                {t.contact?.email ? (
                  <Campo label="E-mail">{t.contact.email}</Campo>
                ) : (
                  <Campo label="Fila">{t.queue?.name || "—"}</Campo>
                )}
              </div>
              <div className={classes.dupla}>
                {t.contact?.email ? (
                  <Campo label="Fila">{t.queue?.name || "—"}</Campo>
                ) : null}
                {/* CANAL é a CONEXÃO por onde a conversa entrou — fato do
                    sistema, por isso só leitura. De ONDE o lead veio é a seção
                    Origem. */}
                <Campo label="Canal">
                  {canalRotulo}
                  {!t.lastMessage && (
                    <div className={classes.dica}>
                      card sem conversa — é a conexão de quem criou o card
                    </div>
                  )}
                </Campo>
              </div>
            </Secao>

            <Secao titulo="Origem">
              {/* O dito à mão vence a inferência; sem nada dito, a tela mostra
                  o que conseguiu deduzir, e quando não dá ela pergunta em vez
                  de afirmar. */}
              <Campo label="Origem do lead">
                <TextField
                  select
                  fullWidth
                  size="small"
                  variant="outlined"
                  value={t.leadSource || ""}
                  disabled={salvandoOrigem}
                  onChange={(e) => handleTrocarOrigem(e.target.value)}
                  SelectProps={{ displayEmpty: true }}
                >
                  <MenuItem value="">
                    {inferida.origem
                      ? `${rotuloDaOrigemDoLead(inferida.origem)} (automático)`
                      : "não identificada"}
                  </MenuItem>
                  {ORIGENS_DO_LEAD.map((o) => (
                    <MenuItem key={o.value} value={o.value}>
                      {o.label}
                    </MenuItem>
                  ))}
                </TextField>
                <div className={classes.dica} style={{ marginTop: 4 }}>
                  {t.leadSource
                    ? "informada à mão"
                    : inferida.comoSoube || "sem conversa: diga de onde veio"}
                </div>
              </Campo>
              {conversion?.fromAd && (
                <Campo label="Veio do anúncio">
                  {/* O mesmo rótulo do card, pelo mesmo helper. */}
                  <div>{rotuloDoAnuncio(conversion)}</div>
                  {conversion.sourceId && (
                    <div className={classes.dica} style={{ marginTop: 2 }}>
                      {/* O id é o que identifica o anúncio sem ambiguidade e
                          cruza com o Gerenciador de Anúncios. */}
                      {tipoDoAnuncio(conversion)} · id {conversion.sourceId}
                      {conversion.sourceUrl ? " · " : ""}
                      {conversion.sourceUrl && (
                        <a
                          href={conversion.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          abrir
                        </a>
                      )}
                    </div>
                  )}
                  {conversion.body && (
                    <div
                      className={classes.dica}
                      style={{ marginTop: 4, whiteSpace: "pre-wrap" }}
                    >
                      {conversion.body}
                    </div>
                  )}
                </Campo>
              )}
              {/* A origem que NÃO vem da plataforma: a frase que a landing page
                  planta no link do WhatsApp. Precedência é do servidor. */}
              {conversion && !conversion.fromAd && conversion.origem && (
                <Campo label="Veio de">
                  <div>{rotuloDaOrigem(conversion.origem)}</div>
                  <div className={classes.dica} style={{ marginTop: 2 }}>
                    {detalheDaOrigem(conversion.origem)} ·{" "}
                    {comoFoiReconhecida(conversion.origem)}
                  </div>
                </Campo>
              )}
              {/* Aparece SEMPRE, inclusive quando não há o que enviar: o
                  silêncio fazia parecer defeito. */}
              {conversion && (
                <Campo label="Conversão (Meta)">
                  {!conversion.fromAd ? (
                    <span className={classes.dica}>
                      não veio de anúncio — não há conversão a devolver à Meta
                    </span>
                  ) : conversion.conversionSentAt ? (
                    <span style={{ color: "#159F5B" }}>
                      {formatBRL(conversion.conversionValue)} enviados à Meta em{" "}
                      {formatDate(conversion.conversionSentAt)}
                    </span>
                  ) : (
                    <span className={classes.dica}>
                      {conversion.hasClid
                        ? "ainda não enviada — sai quando o card fechar com valor"
                        : "sem id de clique: este anúncio não permite atribuição"}
                    </span>
                  )}
                </Campo>
              )}
            </Secao>

            {/* Etiquetas: marcar e desmarcar daqui. A da COLUNA aparece junto,
                mas sem o "x": ela é a etapa, e etapa se muda no seletor ou
                arrastando. */}
            <Secao titulo="Etiquetas">
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                {(t.tags || []).map((tag) => (
                  <Chip
                    key={tag.id}
                    size="small"
                    label={tag.name}
                    onDelete={
                      ehColuna(tag) ? undefined : () => desmarcarEtiqueta(tag.id)
                    }
                    disabled={marcando}
                    style={{
                      height: 22,
                      background: tagTones(tag.color).background,
                      color: tagTones(tag.color).text,
                      border: `1px solid ${tagTones(tag.color).border}`,
                    }}
                  />
                ))}
                {!(t.tags || []).length && (
                  <span className={classes.dica}>nenhuma</span>
                )}
              </div>
              {etiquetasDisponiveis.length > 0 && (
                <TextField
                  select
                  fullWidth
                  size="small"
                  variant="outlined"
                  value=""
                  disabled={marcando}
                  onChange={(e) => marcarEtiqueta(e.target.value)}
                  style={{ marginTop: 8 }}
                  SelectProps={{ displayEmpty: true }}
                >
                  <MenuItem value="" disabled>
                    + adicionar etiqueta
                  </MenuItem>
                  {etiquetasDisponiveis.map((e) => (
                    <MenuItem key={e.id} value={e.id}>
                      {e.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Secao>

            <Secao titulo="Campos personalizados">
              {loading ? (
                <Typography variant="body2" color="textSecondary">
                  Carregando...
                </Typography>
              ) : fields.length === 0 ? (
                <Typography variant="body2" color="textSecondary">
                  Nenhum campo ainda.
                </Typography>
              ) : (
                fields.map((f) => (
                  <div
                    key={f.id}
                    style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}
                  >
                    <TextField
                      label={f.name}
                      value={f.value || ""}
                      onChange={(e) =>
                        setFields((prev) =>
                          prev.map((x) => (x.id === f.id ? { ...x, value: e.target.value } : x))
                        )
                      }
                      variant="outlined"
                      size="small"
                      margin="dense"
                      fullWidth
                      multiline
                      minRows={1}
                      maxRows={8}
                    />
                    <IconButton size="small" title="Salvar" onClick={() => handleSaveField(f)}>
                      <SaveOutlinedIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" title="Remover" onClick={() => handleDelete(f.id)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </div>
                ))
              )}

              {!loading &&
                camposDeTemplate
                  .filter(
                    (nome) =>
                      !fields.some((f) => chaveDoCampo(f.name) === chaveDoCampo(nome))
                  )
                  .map((nome) => (
                    <div
                      key={`tpl-${nome}`}
                      style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4 }}
                    >
                      <TextField
                        label={nome}
                        value={valoresDeTemplate[nome] || ""}
                        onChange={(e) =>
                          setValoresDeTemplate((prev) => ({ ...prev, [nome]: e.target.value }))
                        }
                        variant="outlined"
                        size="small"
                        margin="dense"
                        fullWidth
                        helperText="Usado num template de automação. Vazio, o template não sai."
                      />
                      <IconButton
                        size="small"
                        title="Salvar"
                        aria-label={`Salvar ${nome}`}
                        onClick={() => handleSalvarCampoDeTemplate(nome)}
                      >
                        <SaveOutlinedIcon fontSize="small" />
                      </IconButton>
                    </div>
                  ))}

              <Divider style={{ margin: "10px 0" }} />
              <div className={classes.campoRotulo}>Adicionar informação</div>
              <div className={classes.dupla} style={{ marginBottom: 8 }}>
                <TextField
                  label="Nome"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  variant="outlined"
                  size="small"
                  margin="dense"
                />
                <TextField
                  label="Valor"
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  variant="outlined"
                  size="small"
                  margin="dense"
                  multiline
                  minRows={1}
                  maxRows={6}
                />
              </div>
              <Button onClick={handleAdd} color="primary" variant="outlined" size="small">
                Adicionar
              </Button>
            </Secao>

            {/* Resumo e análise por IA (2026-12-04): é aqui, no Detalhes, que o cliente
                procura o resumo — o mesmo bloco da gaveta da conversa, mesmo histórico. */}
            {(t.contactId || t.contact?.id) && (
              <Secao titulo="Resumo e análise da conversa (IA)">
                <ContactAiSummary contactId={t.contactId || t.contact?.id} ticketId={ticketId} />
              </Secao>
            )}

            <Secao titulo="Atividade">
              <div className={classes.dupla}>
                <Campo label="Criado em">{formatDate(t.createdAt)}</Campo>
                <Campo label="Atualizado em">{formatDate(t.updatedAt)}</Campo>
              </div>
              {t.lastMessage ? (
                <Campo label="Última mensagem">
                  {/* Contato compartilhado vira frase: aqui chega o payload
                      inteiro da Cloud API, base64 do vCard incluído. */}
                  <span style={{ fontSize: 13 }}>
                    {resumoDeContatos(lerContatosCompartilhados(t.lastMessage)) ||
                      previaDaLocalizacao(t.lastMessage) ||
                      t.lastMessage}
                  </span>
                </Campo>
              ) : null}
            </Secao>
          </div>
        </div>
      </DialogContent>
      <DialogActions>
        {/* O mesmo "enviar número para o celular" do ícone do card (ntfy):
            quem abre os detalhes para ligar não precisa fechar e mirar no
            ícone de 20px. Com rótulo aqui, porque há espaço. */}
        {!!onCall && (
          <Button
            onClick={() => onCall(t.id || ticket.id)}
            color="primary"
            variant="outlined"
            startIcon={<PhoneOutlinedIcon fontSize="small" />}
          >
            Ligar
          </Button>
        )}
        <LigarAgoraButton ticketId={t.id || ticket?.id} />
        {/* Conversar sem sair do quadro. "Abrir atendimento" continua ao lado
            para quem precisa da tela cheia — fila, tags, encerramento. */}
        {!!onChat && (
          <Button
            onClick={() => onChat(t.id || ticket.id)}
            color="primary"
            variant="contained"
          >
            Conversa
          </Button>
        )}
        <Button
          onClick={() => onOpenTicket && onOpenTicket(t.uuid || ticket.uuid)}
          color="primary"
        >
          Abrir atendimento
        </Button>
        <Button onClick={onClose} color="secondary">
          Fechar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default CardDetailsModal;
