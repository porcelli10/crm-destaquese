import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import FormControl from "@material-ui/core/FormControl";
import IconButton from "@material-ui/core/IconButton";
import InputAdornment from "@material-ui/core/InputAdornment";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Select from "@material-ui/core/Select";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import SearchIcon from "@material-ui/icons/Search";
import { casaComBusca } from "../../helpers/buscaNaLista";
import RefreshOutlinedIcon from "@material-ui/icons/RefreshOutlined";
import VisibilityOutlinedIcon from "@material-ui/icons/VisibilityOutlined";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import DescriptionOutlinedIcon from "@material-ui/icons/DescriptionOutlined";
import AttachFileOutlinedIcon from "@material-ui/icons/AttachFileOutlined";

import CreateTemplateModal from "../../components/CreateTemplateModal";
import ServiceOrderTemplateCreate from "../../components/ServiceOrderTemplateCreate";
import EmptyState from "../../components/EmptyState";
import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import Tag from "../../components/Tag";
import Title from "../../components/Title";
import { limparCacheDeTemplates } from "../../components/TemplatePicker";
import { ehCarrossel, cardsDoTemplate } from "../../helpers/carrosselDeTemplate";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";
import { corpoDoTemplate } from "../../helpers/variaveisDoTemplate";

/**
 * Templates: os modelos de mensagem da conta do WhatsApp (WABA), por conexão.
 *
 * ## Por que a tela existe, se o modal de envio já lista template
 *
 * O modal de envio (e o seletor do funil, e o disparo para número novo) só
 * enxerga os APROVADOS — é o que a rota devolvia, e é o certo para quem vai
 * enviar. Só que "criei o template e ele não aparece" era chamado recorrente,
 * e a resposta quase sempre era "está em análise" ou "foi reprovado por X" —
 * dois estados que não existiam em tela nenhuma. Quem criava um modelo pelo
 * painel ficava sem ter para onde olhar até ele ser aprovado.
 *
 * Aqui a lista vem com `?situacao=todas`: aprovado, em análise, reprovado (com
 * o motivo da Meta), pausado e desativado, cada um com o seu selo.
 *
 * ## A fonte é a Meta, não o banco
 *
 * O CRM não guarda cópia de template: a lista sai da Graph API a cada carga,
 * e "Sincronizar" refaz a leitura (no Hub do iaSolution ele também força a
 * busca lá). Cópia local envelheceria em silêncio — o template aprovado às
 * 10h continuaria "em análise" no CRM até alguém lembrar de atualizar.
 */

const useStyles = makeStyles((theme) => ({
  area: {
    flex: 1,
    overflowY: "auto",
    padding: theme.spacing(1),
    ...theme.scrollbarStyles,
  },
  barra: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1, 1.5),
  },
  conexao: {
    minWidth: 240,
  },
  busca: {
    minWidth: 240,
    marginLeft: "auto",
  },
  // As pílulas do recorte, no vocabulário da lista de atendimentos: fundo
  // tingido da marca e texto na primária para a ativa; as outras em tinta
  // suave, sem fundo.
  pilulas: {
    flex: "1 1 100%",
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
  },
  pilula: {
    height: 26,
    borderRadius: 13,
    fontSize: 12,
    fontWeight: 600,
    color: theme.palette.tintaSuave,
    backgroundColor: "transparent",
    border: `1px solid ${theme.palette.borda}`,
    "&:hover, &:focus": {
      backgroundColor: theme.palette.marcaSuave,
    },
  },
  pilulaAtiva: {
    color: theme.palette.primary.main,
    backgroundColor: theme.palette.marcaSuaveForte,
    borderColor: "transparent",
    "&:hover, &:focus": {
      backgroundColor: theme.palette.marcaSuaveForte,
    },
  },
  nome: {
    fontWeight: 600,
    fontFamily: "monospace",
    fontSize: "0.8125rem",
    // Nome de template é um token longo e sem espaço (`follow_reagendamento_1`).
    // Sem quebrar, ele força a tabela mais larga que o container e empurra a
    // coluna Ações (os ícones de editar/ver) para fora da tela — quem tinha um
    // nome grande ficava sem conseguir editar nem ver. `anywhere` reduz a
    // largura mínima da coluna, então ela encolhe e quebra em vez de alargar.
    overflowWrap: "anywhere",
    wordBreak: "break-word",
    // No celular a tabela já rola de lado; sem um piso a coluna encolhia até
    // uma letra por linha e o nome virava uma tira vertical ilegível.
    [theme.breakpoints.down("xs")]: {
      display: "inline-block",
      minWidth: 150,
    },
  },
  // Os dois ícones ficam juntos, nunca empilhados nem cortados.
  acoes: {
    whiteSpace: "nowrap",
  },
  // O corpo é a mensagem inteira. Sem o corte, uma linha de tabela viraria
  // quatro e a lista deixaria de ser varrível de relance.
  corpo: {
    maxWidth: 420,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: theme.palette.tintaSuave,
    fontSize: "0.8125rem",
  },
  motivo: {
    maxWidth: 260,
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
  },
  aviso: {
    padding: theme.spacing(1),
    color: theme.palette.tintaSuave,
    fontSize: "0.8125rem",
  },
  // O detalhe desenha o template como o cliente o vê: cabeçalho, corpo,
  // rodapé e botões, um bloco por componente.
  balao: {
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.5),
    whiteSpace: "pre-wrap",
    fontSize: "0.875rem",
    lineHeight: 1.5,
  },
  cabecalhoDoBalao: {
    fontWeight: 700,
    marginBottom: theme.spacing(0.5),
  },
  rodapeDoBalao: {
    marginTop: theme.spacing(1),
    fontSize: "0.75rem",
    color: theme.palette.tintaSuave,
  },
  botoesDoBalao: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    marginTop: theme.spacing(1),
  },
  botaoDoBalao: {
    textAlign: "center",
    padding: theme.spacing(0.75),
    borderRadius: 6,
    border: `1px solid ${theme.palette.borda}`,
    color: theme.palette.primary.main,
    fontSize: "0.8125rem",
    fontWeight: 600,
  },
  // Os cards do carrossel, lado a lado como o cliente os vê, com rolagem
  // horizontal dentro do balão.
  cardsDoBalao: {
    display: "flex",
    gap: theme.spacing(1),
    overflowX: "auto",
    marginTop: theme.spacing(1.5),
    paddingBottom: theme.spacing(0.5),
  },
  cardDoBalao: {
    flex: "0 0 180px",
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    background: theme.palette.superficie,
    padding: theme.spacing(1),
    whiteSpace: "pre-wrap",
  },
  midiaDoCard: {
    height: 72,
    borderRadius: 6,
    background: theme.palette.superficie3,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: theme.palette.tintaSuave,
    fontSize: "0.75rem",
    marginBottom: theme.spacing(1),
  },
  linhaDoDetalhe: {
    display: "flex",
    gap: theme.spacing(1),
    flexWrap: "wrap",
    alignItems: "center",
    marginBottom: theme.spacing(1.5),
  },
  motivoDaRecusa: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: 6,
    background: "rgba(198,40,40,0.08)",
    border: "1px solid rgba(198,40,40,0.3)",
    color: "#1A1A1A",
    fontSize: "0.8125rem",
  },
}));

/*
 * Os status que a Meta devolve, no vocabulário da tela. `PENDING` e
 * `IN_APPEAL` são os dois "espere"; `REJECTED`, `PAUSED` e `DISABLED` são os
 * três "não sai" — o pausado e o desativado vieram de qualidade, não de
 * revisão, mas para quem vai enviar dá no mesmo, e é por isso que entram no
 * recorte "Reprovados". O motivo escrito na linha separa os três.
 */
const SITUACOES = {
  APPROVED: { rotulo: "Aprovado", cor: "#2E7D32", grupo: "aprovados" },
  PENDING: { rotulo: "Em análise", cor: "#B26A00", grupo: "emAnalise" },
  IN_APPEAL: { rotulo: "Em recurso", cor: "#B26A00", grupo: "emAnalise" },
  REJECTED: { rotulo: "Reprovado", cor: "#C62828", grupo: "reprovados" },
  PAUSED: { rotulo: "Pausado", cor: "#C62828", grupo: "reprovados" },
  DISABLED: { rotulo: "Desativado", cor: "#C62828", grupo: "reprovados" },
};

const situacaoDe = (status) =>
  SITUACOES[String(status || "").toUpperCase()] || {
    rotulo: status || "—",
    cor: "#6B6B6B",
    grupo: "outros",
  };

const CATEGORIAS = {
  UTILITY: "Utilidade",
  MARKETING: "Marketing",
  AUTHENTICATION: "Autenticação",
};

/*
 * Os motivos de recusa que a Meta usa, traduzidos. O código cru continua na
 * dica do mouse: é ele que se procura na documentação.
 */
const MOTIVOS = {
  ABUSIVE_CONTENT: "Conteúdo considerado abusivo",
  INVALID_FORMAT: "Formato inválido (variável ou exemplo faltando, ou fora do padrão)",
  INCORRECT_CATEGORY: "Categoria errada para o conteúdo (Utilidade × Marketing)",
  SCAM: "Conteúdo lido como golpe",
  TAG_CONTENT_MISMATCH: "O conteúdo não bate com a categoria escolhida",
  PROMOTIONAL: "Conteúdo promocional numa categoria que não permite",
  NONE: "",
};

const motivoLegivel = (codigo) => {
  if (!codigo) return "";
  const chave = String(codigo).toUpperCase();
  return MOTIVOS[chave] !== undefined ? MOTIVOS[chave] : String(codigo);
};

const QUALIDADE = {
  GREEN: { rotulo: "Qualidade alta", cor: "#2E7D32" },
  YELLOW: { rotulo: "Qualidade média", cor: "#B26A00" },
  RED: { rotulo: "Qualidade baixa", cor: "#C62828" },
};

const qualidadeDe = (template) => {
  const score = String(template?.quality_score?.score || "").toUpperCase();
  return QUALIDADE[score] || null;
};

const componente = (template, tipo) =>
  (template?.components || []).find((c) => c.type === tipo);

/**
 * O template desenhado como o cliente o recebe. Só o corpo tem variável a
 * mostrar; cabeçalho de mídia vira um rótulo do formato, porque não há arquivo
 * gravado do nosso lado para exibir.
 */
const PreviaDoTemplate = ({ template, classes }) => {
  const header = componente(template, "HEADER");
  const footer = componente(template, "FOOTER");
  const botoes = componente(template, "BUTTONS")?.buttons || [];
  const cards = cardsDoTemplate(template);

  return (
    <div className={classes.balao}>
      {header && (
        <div className={classes.cabecalhoDoBalao}>
          {header.format === "TEXT" || !header.format
            ? header.text
            : `[${String(header.format).toLowerCase()}]`}
        </div>
      )}
      <div>{corpoDoTemplate(template) || "(sem corpo)"}</div>
      {cards.length > 0 && (
        <div className={classes.cardsDoBalao}>
          {cards.map((card, i) => (
            <div key={i} className={classes.cardDoBalao}>
              <div className={classes.midiaDoCard}>
                {card.formato === "VIDEO" ? "vídeo" : "imagem"} · card {i + 1}
              </div>
              {card.texto && <div>{card.texto}</div>}
              {card.botoes.length > 0 && (
                <div className={classes.botoesDoBalao}>
                  {card.botoes.map((b, j) => (
                    <div key={j} className={classes.botaoDoBalao} title={b.url || undefined}>
                      {b.texto || b.tipo}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {footer?.text && <div className={classes.rodapeDoBalao}>{footer.text}</div>}
      {botoes.length > 0 && (
        <div className={classes.botoesDoBalao}>
          {botoes.map((b, i) => (
            <div key={i} className={classes.botaoDoBalao}>
              {b.text || b.type}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const Templates = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const ehAdmin = user?.profile === "admin";

  const [conexoes, setConexoes] = useState([]);
  const [conexaoId, setConexaoId] = useState("");
  const [templates, setTemplates] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);
  const [recorte, setRecorte] = useState("todos");
  const [busca, setBusca] = useState("");
  const [criando, setCriando] = useState(false);
  // o template aberto para EDITAR (null = criando um novo)
  const [editandoTemplate, setEditandoTemplate] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  // O template que a O.S. usa hoje (Avisos da O.S.), para marcá-lo na lista e
  // dizer no diálogo se já existe um antes de criar outro.
  const [templateDaOs, setTemplateDaOs] = useState(null);
  const [criandoOs, setCriandoOs] = useState(false);

  const carregarTemplateDaOs = useCallback(async () => {
    try {
      const { data } = await api.get("/service-orders/template");
      setTemplateDaOs(data?.template?.name ? data.template : null);
    } catch (err) {
      // Só enfeite da lista: sem ele a tela continua inteira.
      setTemplateDaOs(null);
    }
  }, []);

  useEffect(() => {
    if (ehAdmin) carregarTemplateDaOs();
  }, [ehAdmin, carregarTemplateDaOs]);

  useEffect(() => {
    if (!ehAdmin) {
      setCarregando(false);
      return;
    }
    let vivo = true;
    (async () => {
      try {
        const { data } = await api.get("/official-connections");
        if (!vivo) return;
        const lista = data || [];
        setConexoes(lista);
        if (lista.length > 0) setConexaoId(lista[0].id);
        else setCarregando(false);
      } catch (err) {
        if (!vivo) return;
        toastError(err);
        setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [ehAdmin]);

  const carregar = useCallback(
    async (sincronizar = false) => {
      if (!conexaoId) return;

      if (sincronizar) setSincronizando(true);
      else setCarregando(true);

      try {
        const { data } = sincronizar
          ? await api.post(`/official-templates/${conexaoId}/sync`, null, {
              params: { situacao: "todas" },
            })
          : await api.get(`/official-templates/${conexaoId}`, {
              params: { situacao: "todas" },
            });
        setTemplates(Array.isArray(data) ? data : data?.data || []);
        if (sincronizar) {
          // Quem acabou de sincronizar quer ver o aprovado novo no seletor do
          // funil e do modal de envio também — eles guardam a lista em cache.
          limparCacheDeTemplates();
          toast.success("Templates sincronizados com a Meta.");
        }
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
        setSincronizando(false);
      }
    },
    [conexaoId]
  );

  useEffect(() => {
    carregar();
  }, [carregar]);

  const contagem = useMemo(() => {
    const c = { todos: templates.length, aprovados: 0, emAnalise: 0, reprovados: 0 };
    templates.forEach((t) => {
      const g = situacaoDe(t.status).grupo;
      if (c[g] !== undefined) c[g] += 1;
    });
    return c;
  }, [templates]);

  const visiveis = useMemo(() => {
    return templates
      .filter((t) => recorte === "todos" || situacaoDe(t.status).grupo === recorte)
      // Mesma régua do seletor dentro do ticket (helpers/buscaNaLista):
      // palavra a palavra, sem acento.
      .filter((t) => casaComBusca(busca, [t.name, t.category, corpoDoTemplate(t)]))
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [templates, recorte, busca]);

  const pilulas = [
    { valor: "todos", rotulo: `Todos (${contagem.todos})` },
    { valor: "aprovados", rotulo: `Aprovados (${contagem.aprovados})` },
    { valor: "emAnalise", rotulo: `Em análise (${contagem.emAnalise})` },
    { valor: "reprovados", rotulo: `Reprovados (${contagem.reprovados})` },
  ];

  if (!ehAdmin) {
    return (
      <MainContainer>
        <MainHeader>
          <Title>Templates</Title>
        </MainHeader>
        <div className={classes.area}>
          <Typography variant="body2" color="textSecondary">
            Só o administrador gerencia os templates da conta do WhatsApp. Para
            enviar um template aprovado, use o botão Template na lista de
            atendimentos.
          </Typography>
        </div>
      </MainContainer>
    );
  }

  const conexaoAtual = conexoes.find((c) => c.id === conexaoId);
  // Editar é da Graph API da Meta: só nas conexões oficiais (o Hub do
  // iaSolution não edita).
  const podeEditar = conexaoAtual?.channel === "official";
  const templateDaOsNaLista = templateDaOs
    ? templates.find((t) => t.name === templateDaOs.name)
    : null;
  const semConexao = !carregando && conexoes.length === 0;

  return (
    <MainContainer>
      <CreateTemplateModal
        open={criando || Boolean(editandoTemplate)}
        onClose={() => {
          setCriando(false);
          setEditandoTemplate(null);
        }}
        onCreated={() => carregar()}
        initialWhatsappId={conexaoId}
        template={editandoTemplate}
      />

      <Dialog
        open={criandoOs}
        onClose={() => setCriandoOs(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Template da ordem de serviço</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" gutterBottom>
            Modelo pronto para mandar a O.S. ao cliente com o <strong>PDF
            anexado</strong>, inclusive fora da janela de 24 horas. Ele nasce
            como utilidade, com cabeçalho de documento, e fica configurado nos
            Avisos da O.S. assim que é criado.
          </Typography>
          {templateDaOs && (
            <Typography variant="body2" color="textSecondary" gutterBottom>
              A O.S. já usa o template <strong>{templateDaOs.name}</strong>
              {templateDaOsNaLista
                ? ` (${situacaoDe(templateDaOsNaLista.status).rotulo.toLowerCase()} nesta conexão)`
                : " (não encontrado nesta conexão)"}
              . Criar outro troca a configuração para o novo — use um nome
              diferente.
            </Typography>
          )}
          {criandoOs && (
            <ServiceOrderTemplateCreate
              abertoDeInicio
              whatsappId={conexaoId || undefined}
              onCriado={() => {
                carregar();
                carregarTemplateDaOs();
                limparCacheDeTemplates();
              }}
            />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCriandoOs(false)} color="primary">
            Fechar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(detalhe)}
        onClose={() => setDetalhe(null)}
        maxWidth="sm"
        fullWidth
      >
        {detalhe && (
          <>
            <DialogTitle>
              <span className={classes.nome}>{detalhe.name}</span>
            </DialogTitle>
            <DialogContent dividers>
              <div className={classes.linhaDoDetalhe}>
                <Tag color={situacaoDe(detalhe.status).cor}>
                  {situacaoDe(detalhe.status).rotulo}
                </Tag>
                {qualidadeDe(detalhe) && (
                  <Tag color={qualidadeDe(detalhe).cor}>
                    {qualidadeDe(detalhe).rotulo}
                  </Tag>
                )}
                <Typography variant="caption" color="textSecondary">
                  {CATEGORIAS[detalhe.category] || detalhe.category || "—"} ·{" "}
                  {detalhe.language || "—"}
                </Typography>
              </div>
              <PreviaDoTemplate template={detalhe} classes={classes} />
              {detalhe.rejected_reason &&
                String(detalhe.rejected_reason).toUpperCase() !== "NONE" && (
                  <div className={classes.motivoDaRecusa}>
                    <strong>Motivo da Meta:</strong>{" "}
                    {motivoLegivel(detalhe.rejected_reason)} (
                    <code>{detalhe.rejected_reason}</code>). Corrija pelo
                    botão Editar e envie de novo para revisão.
                  </div>
                )}
              {situacaoDe(detalhe.status).grupo === "emAnalise" && (
                <Typography variant="caption" color="textSecondary" component="p" style={{ marginTop: 12 }}>
                  A Meta ainda está revisando. Utilidade costuma sair em
                  minutos; Marketing pode levar até 24 h. Clique em
                  Sincronizar para conferir.
                </Typography>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setDetalhe(null)} color="primary">
                Fechar
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      <MainHeader>
        <Title subtitle="Modelos de mensagem aprovados pela Meta — os únicos que saem com a janela de 24h fechada.">
          Templates
        </Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<RefreshOutlinedIcon />}
            onClick={() => carregar(true)}
            disabled={!conexaoId || sincronizando || carregando}
          >
            {sincronizando ? "Sincronizando…" : "Sincronizar"}
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<AttachFileOutlinedIcon />}
            onClick={() => setCriandoOs(true)}
            disabled={semConexao}
          >
            Template da O.S.
          </Button>
          <Button
            variant="contained"
            color="primary"
            onClick={() => setCriando(true)}
            disabled={semConexao}
          >
            Novo template
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <div className={classes.area}>
        <Paper variant="outlined">
          <div className={classes.barra}>
            {conexoes.length > 1 && (
              <FormControl variant="outlined" size="small" className={classes.conexao}>
                <InputLabel>Conexão</InputLabel>
                <Select
                  label="Conexão"
                  value={conexaoId}
                  onChange={(e) => {
                    setRecorte("todos");
                    setConexaoId(e.target.value);
                  }}
                >
                  {conexoes.map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.name}
                      {c.displayPhoneNumber ? ` — ${c.displayPhoneNumber}` : ""}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            {conexoes.length === 1 && conexaoAtual && (
              <Typography variant="body2" color="textSecondary">
                {conexaoAtual.name}
                {conexaoAtual.displayPhoneNumber
                  ? ` — ${conexaoAtual.displayPhoneNumber}`
                  : ""}
              </Typography>
            )}
            <TextField
              className={classes.busca}
              variant="outlined"
              size="small"
              placeholder="Buscar por nome ou texto"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="disabled" />
                  </InputAdornment>
                ),
              }}
            />
            <div className={classes.pilulas} role="tablist" aria-label="Situação do template">
              {pilulas.map((p) => (
                <Chip
                  key={p.valor}
                  size="small"
                  clickable
                  role="tab"
                  aria-selected={recorte === p.valor}
                  label={p.rotulo}
                  onClick={() => setRecorte(p.valor)}
                  className={clsx(classes.pilula, {
                    [classes.pilulaAtiva]: recorte === p.valor,
                  })}
                />
              ))}
            </div>
          </div>

          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Nome</TableCell>
                <TableCell>Idioma</TableCell>
                <TableCell>Categoria</TableCell>
                <TableCell>Situação</TableCell>
                <TableCell>Corpo</TableCell>
                <TableCell>Motivo</TableCell>
                <TableCell align="right">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando && <TableRowSkeleton columns={7} />}

              {semConexao && (
                <EmptyState
                  colSpan={7}
                  icon={<DescriptionOutlinedIcon />}
                  title="Nenhuma conexão com suporte a template"
                  description="Templates existem no canal oficial da Meta. Conecte um número pelo Facebook em Conexões e os modelos aparecem aqui."
                />
              )}

              {!carregando && !semConexao && templates.length === 0 && (
                <EmptyState
                  colSpan={7}
                  icon={<DescriptionOutlinedIcon />}
                  title="Nenhum template nesta conta ainda"
                  description="Crie o primeiro: ele vai para a revisão da Meta e aparece aqui como Em análise até ser aprovado."
                  action={
                    <Button variant="contained" color="primary" onClick={() => setCriando(true)}>
                      Novo template
                    </Button>
                  }
                />
              )}

              {!carregando && templates.length > 0 && visiveis.length === 0 && (
                <EmptyState
                  colSpan={7}
                  icon={<DescriptionOutlinedIcon />}
                  title="Nenhum template neste recorte"
                  description="Troque a situação ou limpe a busca para ver os outros."
                />
              )}

              {!carregando &&
                visiveis.map((t) => {
                  const situacao = situacaoDe(t.status);
                  const qualidade = qualidadeDe(t);
                  const motivo =
                    t.rejected_reason &&
                    String(t.rejected_reason).toUpperCase() !== "NONE"
                      ? t.rejected_reason
                      : "";
                  return (
                    <TableRow key={`${t.id || t.name}|${t.language}`}>
                      <TableCell>
                        <span className={classes.nome}>{t.name}</span>
                        {ehCarrossel(t) && (
                          <Tag color="#5C6B7A" style={{ marginLeft: 6 }}>
                            Carrossel · {cardsDoTemplate(t).length} cards
                          </Tag>
                        )}
                      </TableCell>
                      <TableCell>{t.language || "—"}</TableCell>
                      <TableCell>{CATEGORIAS[t.category] || t.category || "—"}</TableCell>
                      <TableCell>
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          <Tag color={situacao.cor}>{situacao.rotulo}</Tag>
                          {qualidade && (
                            <Tag color={qualidade.cor} title={qualidade.rotulo}>
                              {qualidade.rotulo}
                            </Tag>
                          )}
                          {templateDaOs && templateDaOs.name === t.name && (
                            <Tag color="#682EE3" title="Configurado nos Avisos da O.S. para enviar o PDF">
                              Usado na O.S.
                            </Tag>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className={classes.corpo} title={corpoDoTemplate(t)}>
                          {corpoDoTemplate(t) || "—"}
                        </div>
                      </TableCell>
                      <TableCell>
                        {motivo ? (
                          <Tooltip title={motivo}>
                            <div className={classes.motivo}>{motivoLegivel(motivo)}</div>
                          </Tooltip>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell align="right" className={classes.acoes}>
                        {podeEditar && (
                          <Tooltip title="Editar template">
                            <IconButton
                              size="small"
                              aria-label={`Editar o template ${t.name}`}
                              onClick={() => setEditandoTemplate(t)}
                            >
                              <EditOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title="Ver template">
                          <IconButton
                            size="small"
                            aria-label={`Ver o template ${t.name}`}
                            onClick={() => setDetalhe(t)}
                          >
                            <VisibilityOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
          {!carregando && templates.length > 0 && (
            <Typography className={classes.aviso}>
              Template reprovado pode ser corrigido pelo botão Editar e volta
              para a revisão. A lista vem direto da Meta; se um modelo recém-aprovado
              não aparecer no modal de envio, clique em Sincronizar.
            </Typography>
          )}
        </Paper>
      </div>
    </MainContainer>
  );
};

export default Templates;
