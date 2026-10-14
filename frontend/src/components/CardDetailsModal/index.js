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
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import SaveOutlinedIcon from "@material-ui/icons/SaveOutlined";
import PhoneOutlinedIcon from "@material-ui/icons/PhoneOutlined";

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
import { CANAIS_DA_VENDA, salvarCanalDaVenda } from "../SaleChannelDialog";
import TicketNotes from "../TicketNotes";
import { frase as fraseDoEvento } from "../TicketEventMarker";
import TicketTasks from "../TicketTasks";
import HistoricoDeValor from "../HistoricoDeValor";
import LigarAgoraButton from "../LigarAgoraButton";
import { valorEmReais } from "../../helpers/valorEmReais";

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
      // A frase ja nomeia a pessoa quando ha uma; aqui e so o rodape.
      quem: e.user?.name ? null : "sistema",
    });
  }
  for (const r of Array.isArray(runs) ? runs : []) {
    const acoes = (Array.isArray(r.actions) ? r.actions : [])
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
      quem: "automacao",
    });
  }
  itens.sort((a, b) => new Date(b.quando) - new Date(a.quando));
  return itens;
};

const Row = ({ label, children }) => (
  <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
    <span style={{ color: "#888", minWidth: 120 }}>{label}:</span>
    <span style={{ flex: 1, wordBreak: "break-word" }}>{children}</span>
  </div>
);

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
  const [full, setFull] = useState(null);
  // Valor do negócio editável aqui mesmo: lançar valor É fechar a venda, e o
  // backend move o card para a coluna de fechamento na primeira vez.
  const [valorInput, setValorInput] = useState("");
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
      const [ticketRes, fieldsRes, conversionRes, eventosRes, runsRes, tagsRes, usersRes] = await Promise.all([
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
      ]);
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
      setValorInput(
        Number(ticket?.value) > 0 ? String(ticket.value) : ""
      );
      setMoverFechamento(false);
      loadAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ticketId]);

  const notify = () => onChanged && onChanged();

  const handleSalvarValor = async () => {
    const valor = valorEmReais(valorInput);
    setSalvandoValor(true);
    try {
      const { data } = await api.put(`/kanban/tickets/${ticketId}/value`, {
        value: valor,
        moverParaFechamento: moverFechamento,
      });
      setFull((prev) => (prev ? { ...prev, value: data?.value ?? valor } : prev));
      if (data?.movedToColumn?.name) {
        toast.success(`Negócio movido para "${data.movedToColumn.name}".`);
      }
      onValueSaved && onValueSaved(data);
      notify();
    } catch (err) {
      toast.error("Não foi possível salvar o valor.");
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

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>
        {ticket.nomeDoLead || t.contact?.name || "Detalhes do card"}
      </DialogTitle>
      <DialogContent dividers>
        {/* Resumo completo */}
        {/* Nome editável: Enter ou o botão salvam. O número fica de leitura
            — é a identidade do contato. */}
        <Row label="Nome">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <TextField
              size="small"
              variant="outlined"
              value={nomeInput}
              placeholder="nome do cliente"
              onChange={(e) => setNomeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSalvarNome();
              }}
              inputProps={{ maxLength: 120, style: { width: 210 } }}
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
        </Row>
        <Row label="Número">{t.contact?.number || "—"}</Row>
        {t.contact?.email ? <Row label="E-mail">{t.contact.email}</Row> : null}
        <Row label="Valor">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <b style={{ color: "#159F5B" }}>{formatBRL(t.value)}</b>
            <TextField
              size="small"
              variant="outlined"
              placeholder="0,00"
              value={valorInput}
              onChange={(e) => setValorInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSalvarValor();
              }}
              inputProps={{ inputMode: "decimal", style: { width: 110 } }}
            />
            <Button
              size="small"
              variant="contained"
              color="primary"
              onClick={handleSalvarValor}
              disabled={salvandoValor || !ticketId}
            >
              {Number(t.value) > 0 ? "Atualizar" : "Salvar valor"}
            </Button>
            {/* Só no primeiro lançamento: corrigir um valor nunca move o card. */}
            {!(Number(t.value) > 0) && (
              <FormControlLabel
                style={{ marginLeft: 0 }}
                control={
                  <Checkbox
                    size="small"
                    color="primary"
                    checked={moverFechamento}
                    onChange={(e) => setMoverFechamento(e.target.checked)}
                  />
                }
                label="Venda fechada (mover para a coluna de fechamento)"
              />
            )}
          </div>
        </Row>
        {/* Só aparece quando a venda fechou com % gravado: nulo é "sem
            comissão configurada", e uma linha "R$ 0,00" afirmaria outra coisa. */}
        {t.commissionAmount !== null && t.commissionAmount !== undefined && (
          <Row label="Comissão">
            {formatBRL(t.commissionAmount)}
            {t.commissionRate !== null && t.commissionRate !== undefined
              ? ` (${String(t.commissionRate).replace(".", ",")}%)`
              : ""}
          </Row>
        )}
        {/* Responsável: mesma chamada da transferência da tela de atendimento.
            "Sem responsável" devolve o atendimento para a fila (pending). */}
        <Row label="Responsável">
          <TextField
            select
            size="small"
            variant="outlined"
            value={t.user?.id || ""}
            disabled={salvandoResp}
            onChange={(e) => handleTrocarResponsavel(e.target.value)}
            SelectProps={{ displayEmpty: true }}
            style={{ minWidth: 210 }}
          >
            <MenuItem value="">Sem responsável</MenuItem>
            {usuarios.map((u) => (
              <MenuItem key={u.id} value={u.id}>
                {u.name}
              </MenuItem>
            ))}
          </TextField>
        </Row>
        <Row label="Fila">{t.queue?.name || "—"}</Row>
        {/* CANAL é a CONEXÃO por onde a conversa entrou — fato do sistema,
            compartilhado por todos os tickets dela, e por isso só leitura.
            De ONDE o lead veio é a linha de baixo. */}
        <Row label="Canal">
          {CHANNEL_LABEL[t.whatsapp?.channel] || t.whatsapp?.channel || "—"}
          {!t.lastMessage && (
            <span style={{ color: "#888", fontSize: "0.78rem", marginLeft: 6 }}>
              (card sem conversa — é a conexão de quem criou o card)
            </span>
          )}
        </Row>
        {/* Origem do lead: o dito à mão vence a inferência; sem nada dito, a
            tela mostra o que conseguiu deduzir, e quando não dá para deduzir
            ela pergunta em vez de afirmar. */}
        <Row label="Origem do lead">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <TextField
              select
              size="small"
              variant="outlined"
              value={t.leadSource || ""}
              disabled={salvandoOrigem}
              onChange={(e) => handleTrocarOrigem(e.target.value)}
              SelectProps={{ displayEmpty: true }}
              style={{ minWidth: 190 }}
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
            <span style={{ color: "#888", fontSize: "0.78rem" }}>
              {t.leadSource
                ? "informada à mão"
                : inferida.comoSoube || "sem conversa: diga de onde veio"}
            </span>
          </div>
        </Row>
        <Row label="Status">{t.status || "—"}</Row>
        {/* Como a venda foi feita — o mesmo dado da pergunta que aparece ao
            entrar na coluna de fechamento; aqui dá para responder depois ou
            corrigir. É daqui que o relatório de vendedores conta as vendas
            de ligação. */}
        <Row label="Como a venda foi feita">
          <TextField
            select
            size="small"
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
            style={{ minWidth: 190 }}
          >
            <MenuItem value="">Não informado</MenuItem>
            {CANAIS_DA_VENDA.map((c) => (
              <MenuItem key={c.value} value={c.value}>
                {c.label}
              </MenuItem>
            ))}
          </TextField>
        </Row>
        {/* Classificar o negócio sem sair do quadro.
 
            É o MESMO controle do cabeçalho do atendimento, e não uma segunda
            implementação: ele chama `PUT /kanban/tickets/:id/column`, que passa
            pela via única de trocar de coluna e dispara as automações de
            entrada e saída — igual a arrastar o card. Escrever a tag na mão
            aqui deixaria o card em duas colunas, que é o defeito que a ação
            `move_column` já produziu.

            Fica dentro dos detalhes, e não como um botão a mais no card: o
            card já tem "Conversar", "Detalhes" e o ícone de ligar disputando a
            mesma linha, e uma quarta ação faria a mais usada encolher.

            Depois da troca, `loadAll` relê o ticket (as tags mostradas abaixo
            mudaram) e `notify` manda o quadro recarregar — sem ele o card
            continuaria desenhado na coluna antiga atrás do modal. */}
        <Row label="Etapa do funil">
          <TicketStageSelect
            ticket={t}
            onChanged={() => {
              loadAll();
              notify();
            }}
          />
        </Row>

        <Divider style={{ margin: "14px 0" }} />

        {/*
          As notas vêm ANTES da origem e dos campos personalizados: é o que o
          cliente pediu para o card — o campo para anotar a tentativa de
          contato e o histórico das anteriores. Mesmas notas da conversa
          (gaveta do contato); `notify()` faz o quadro recarregar, e o card
          passa a mostrar a nota mais recente.
        */}
        <Typography variant="subtitle2" gutterBottom>
          Notas
        </Typography>
        <TicketNotes ticketId={ticketId} onChanged={notify} />

        <Divider style={{ margin: "14px 0" }} />

        <Typography variant="subtitle2" gutterBottom>
          Histórico de vendas
        </Typography>
        <HistoricoDeValor ticketId={ticketId} />

        <Divider style={{ margin: "14px 0" }} />

        {/*
          Historico do lead: tudo o que aconteceu com ele — etapas, aceite,
          transferencia, finalizacao, ligacao e o que cada automacao fez
          (template, tag, responsavel...). Sao os mesmos fatos que a conversa
          mostra como marcador e a gaveta de execucoes lista por coluna, so
          que juntos e por lead — onde a pergunta "por onde ele passou?" e
          feita. Mais recente em cima. Sem item = card anterior a linha do
          tempo, ou nunca mexido.
        */}
        <Typography
          variant="subtitle2"
          gutterBottom
          style={{ cursor: "pointer", userSelect: "none" }}
          onClick={() => setHistoricoAberto((v) => !v)}
        >
          {historicoAberto ? "▾" : "▸"} Historico do lead
          {historico.length ? ` (${historico.length})` : ""}
        </Typography>
        {historicoAberto && (
          <div style={{ fontSize: 13, marginBottom: 8 }}>
            {historico.length === 0 ? (
              <span style={{ color: "#888" }}>
                Nenhuma movimentacao registrada para este card.
              </span>
            ) : (
              historico.map((item) => (
                <div key={item.id} style={{ display: "flex", gap: 8, marginBottom: 4 }}>
                  <span style={{ color: "#888", minWidth: 110 }}>{formatDate(item.quando)}</span>
                  <span style={{ flex: 1 }}>
                    {item.partes.map((parte, i) =>
                      parte.n !== undefined ? (
                        <b key={i}>{parte.n}</b>
                      ) : (
                        <React.Fragment key={i}>{parte.t}</React.Fragment>
                      )
                    )}
                    {item.quem && <span style={{ color: "#888" }}> · {item.quem}</span>}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        <Divider style={{ margin: "14px 0" }} />

        {/*
          As tarefas do atendimento — com prazo e aviso. O mesmo bloco do
          painel ao lado da conversa; `notify()` recarrega o quadro para o
          card mostrar a próxima tarefa.
        */}
        <Typography variant="subtitle2" gutterBottom>
          Tarefas
        </Typography>
        <TicketTasks
          ticketId={ticketId}
          contactId={t.contactId || t.contact?.id}
          ticket={t}
          onChanged={notify}
        />

        <Divider style={{ margin: "14px 0" }} />

        {/* A linha aparece SEMPRE, inclusive quando não há o que enviar: o
            silêncio fazia parecer defeito quando o atendimento simplesmente
            não tinha vindo de anúncio. */}
        {conversion?.fromAd && (
          <Row label="Veio do anúncio">
            {/* O mesmo rótulo do card, pelo mesmo helper: com duas regras, o
                lead teria um nome no quadro e outro aqui. */}
            <div>{rotuloDoAnuncio(conversion)}</div>
            {conversion.sourceId && (
              <div style={{ color: "#888", fontSize: "0.78rem", marginTop: 2 }}>
                {/* O id é a única coisa que identifica o anúncio sem
                    ambiguidade — dois anúncios podem abrir com a mesma frase —
                    e é por ele que se cruza com o Gerenciador de Anúncios. */}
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
                style={{
                  color: "#888",
                  fontSize: "0.78rem",
                  marginTop: 4,
                  whiteSpace: "pre-wrap",
                }}
              >
                {conversion.body}
              </div>
            )}
          </Row>
        )}
        {/* A origem que NÃO vem da plataforma: a frase que a landing page
            planta no link do WhatsApp. Só aparece quando não há referral — a
            precedência é do servidor, aqui não se escolhe nada. */}
        {conversion && !conversion.fromAd && conversion.origem && (
          <Row label="Veio de">
            <div>{rotuloDaOrigem(conversion.origem)}</div>
            <div style={{ color: "#888", fontSize: "0.78rem", marginTop: 2 }}>
              {detalheDaOrigem(conversion.origem)} ·
              {" "}
              {comoFoiReconhecida(conversion.origem)}
            </div>
          </Row>
        )}
        {conversion && (
          <Row label="Conversão">
            {!conversion.fromAd ? (
              <span style={{ color: "#888" }}>
                não veio de anúncio — não há conversão a devolver à Meta
              </span>
            ) : conversion.conversionSentAt ? (
              <span style={{ color: "#159F5B" }}>
                {formatBRL(conversion.conversionValue)} enviados à Meta em{" "}
                {formatDate(conversion.conversionSentAt)}
              </span>
            ) : (
              <span style={{ color: "#888" }}>
                {conversion.hasClid
                  ? "ainda não enviada — sai quando o card fechar com valor"
                  : "sem id de clique: este anúncio não permite atribuição"}
              </span>
            )}
          </Row>
        )}
        <Row label="Criado em">{formatDate(t.createdAt)}</Row>
        <Row label="Atualizado em">{formatDate(t.updatedAt)}</Row>
        {t.lastMessage ? (
          <Row label="Última mensagem">
            {/* Contato compartilhado vira frase: aqui chega o payload inteiro
                da Cloud API, base64 do vCard incluído. */}
            {resumoDeContatos(lerContatosCompartilhados(t.lastMessage)) ||
              previaDaLocalizacao(t.lastMessage) ||
              t.lastMessage}
          </Row>
        ) : null}
        {/* Etiquetas: dá para marcar e desmarcar daqui, sem abrir a conversa.
            A da COLUNA aparece junto (é o que o card carrega), mas sem o "x":
            ela é a etapa, e etapa se muda no seletor acima ou arrastando. */}
        <Row label="Etiquetas">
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
                height: 20,
                marginRight: 4,
                marginBottom: 2,
                background: tagTones(tag.color).background,
                color: tagTones(tag.color).text,
                border: `1px solid ${tagTones(tag.color).border}`,
              }}
            />
          ))}
          {!(t.tags || []).length && (
            <span style={{ opacity: 0.6 }}>nenhuma</span>
          )}
          {etiquetasDisponiveis.length > 0 && (
            <TextField
              select
              size="small"
              variant="outlined"
              margin="dense"
              value=""
              disabled={marcando}
              onChange={(e) => marcarEtiqueta(e.target.value)}
              style={{ marginLeft: 6, minWidth: 150, verticalAlign: "middle" }}
              SelectProps={{ displayEmpty: true }}
            >
              <MenuItem value="" disabled>
                + etiqueta
              </MenuItem>
              {etiquetasDisponiveis.map((e) => (
                <MenuItem key={e.id} value={e.id}>
                  {e.name}
                </MenuItem>
              ))}
            </TextField>
          )}
        </Row>

        <Divider style={{ margin: "14px 0" }} />

        {/* Campos personalizados */}
        <Typography variant="subtitle2" gutterBottom>
          Campos personalizados
        </Typography>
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
              style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}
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

        <Divider style={{ margin: "12px 0" }} />
        <Typography variant="subtitle2" gutterBottom>
          Adicionar informação
        </Typography>
        <div style={{ display: "flex", gap: 8 }}>
          <TextField
            label="Nome"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            variant="outlined"
            margin="dense"
            style={{ flex: 1 }}
          />
          <TextField
            label="Valor"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            variant="outlined"
            margin="dense"
            style={{ flex: 1 }}
            multiline
            minRows={1}
            maxRows={6}
          />
        </div>
        <Button onClick={handleAdd} color="primary" variant="contained" style={{ marginTop: 8 }}>
          Adicionar
        </Button>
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
