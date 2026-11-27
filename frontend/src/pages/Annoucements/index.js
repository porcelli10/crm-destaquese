import React, { useCallback, useContext, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import { toast } from "react-toastify";
import { makeStyles } from "@material-ui/core/styles";
import {
  Button,
  Chip,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
} from "@material-ui/core";
import { LuEye, LuPencil, LuCheck, LuX, LuArchive, LuTrash2, LuSparkles } from "react-icons/lu";
import moment from "moment";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import EditorDoComunicado from "../../components/SystemAnnouncement/EditorDoComunicado";
import JanelaDoComunicado from "../../components/SystemAnnouncement/JanelaDoComunicado";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

/*
 * Comunicados do sistema (Empresa 1). Cada novidade do CRM nasce aqui como
 * "Aguardando aprovação"; só depois de "Aprovar e publicar" ela aparece para
 * os clientes, numa janela ao abrir o painel.
 */

export const podeGerenciarComunicados = (user) =>
  Boolean(user?.super) || (Number(user?.companyId) === 1 && user?.profile === "admin");

const ABAS = [
  { id: "pendente", rotulo: "Aguardando aprovação" },
  { id: "aprovado", rotulo: "Publicados" },
  { id: "recusado", rotulo: "Recusados" },
  { id: "arquivado", rotulo: "Arquivados" },
];

const COR_SITUACAO = {
  pendente: "#B45309",
  aprovado: "#15803D",
  recusado: "#B91C1C",
  arquivado: "#6B6B6B",
};

const useStyles = makeStyles((theme) => ({
  papel: { flex: 1, padding: theme.padding, overflowY: "auto", ...theme.scrollbarStyles },
  abas: { display: "flex", gap: 8, flexWrap: "wrap", marginBottom: theme.spacing(1.5) },
  titulo: { fontWeight: 600, color: theme.palette.tinta || theme.palette.text.primary },
  sub: { fontSize: 12, color: theme.palette.tintaFraca || theme.palette.text.secondary },
}));

const Comunicados = () => {
  const classes = useStyles();
  const history = useHistory();
  const { user } = useContext(AuthContext);
  const [aba, setAba] = useState("pendente");
  const [registros, setRegistros] = useState([]);
  const [contagem, setContagem] = useState({});
  const [loading, setLoading] = useState(true);
  const [editando, setEditando] = useState(null);
  const [editorAberto, setEditorAberto] = useState(false);
  const [previa, setPrevia] = useState(null);
  const [confirmar, setConfirmar] = useState(null);

  const permitido = podeGerenciarComunicados(user);

  useEffect(() => {
    if (user?.id && !permitido) {
      toast.error("Só a Empresa 1 gerencia os comunicados.");
      history.push("/");
    }
  }, [user, permitido, history]);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/announcements", { params: { situacao: aba } });
      setRegistros(data.records || []);
      setContagem(data.counts || {});
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [aba]);

  useEffect(() => {
    if (permitido) carregar();
  }, [carregar, permitido]);

  const acao = async (registro, verbo, mensagem) => {
    try {
      await api.post(`/announcements/${registro.id}/${verbo}`);
      toast.success(mensagem);
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const apagar = async (registro) => {
    try {
      await api.delete(`/announcements/${registro.id}`);
      toast.success("Comunicado excluído.");
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const executarConfirmado = () => {
    if (!confirmar) return;
    const { registro, tipo } = confirmar;
    if (tipo === "aprovar") acao(registro, "approve", "Publicado — os clientes verão ao abrir o painel.");
    if (tipo === "arquivar") acao(registro, "archive", "Comunicado arquivado.");
    if (tipo === "excluir") apagar(registro);
    setConfirmar(null);
  };

  const textoConfirmacao = {
    aprovar: {
      titulo: "Aprovar e publicar?",
      corpo: "O comunicado aparece agora, numa janela, para todos os usuários do público escolhido.",
    },
    arquivar: {
      titulo: "Arquivar o comunicado?",
      corpo: "Ele deixa de aparecer na janela e no sininho dos clientes.",
    },
    excluir: { titulo: "Excluir o comunicado?", corpo: "Não dá para desfazer." },
  };

  const publico = (r) => {
    const partes = [r.companyIds?.length ? `${r.companyIds.length} empresa(s)` : "Todas as empresas"];
    if (r.onlyAdmins) partes.push("só admins");
    return partes.join(" · ");
  };

  return (
    <MainContainer>
      <ConfirmationModal
        title={confirmar ? textoConfirmacao[confirmar.tipo].titulo : ""}
        open={Boolean(confirmar)}
        onClose={() => setConfirmar(null)}
        onConfirm={executarConfirmado}
      >
        {confirmar ? textoConfirmacao[confirmar.tipo].corpo : ""}
      </ConfirmationModal>
      <EditorDoComunicado
        open={editorAberto}
        comunicado={editando}
        onClose={() => setEditorAberto(false)}
        onSalvo={carregar}
      />
      <JanelaDoComunicado
        open={Boolean(previa)}
        comunicado={previa}
        onFechar={() => setPrevia(null)}
        onEntendi={() => setPrevia(null)}
        onBotao={() => previa && toast.info(`O botão abriria: ${previa.ctaUrl}`)}
        rotuloDoSelo="Pré-visualização"
        textoFechar="Lembrar depois"
      />
      <MainHeader>
        <Title subtitle="Novidades do CRM que os clientes veem ao abrir o painel. Nada sai sem aprovação.">
          Comunicados
        </Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="contained"
            color="primary"
            onClick={() => {
              setEditando(null);
              setEditorAberto(true);
            }}
          >
            Novo comunicado
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>
      <Paper className={classes.papel} variant="outlined">
        <div className={classes.abas}>
          {ABAS.map((a) => (
            <Chip
              key={a.id}
              label={`${a.rotulo} (${contagem[a.id] || 0})`}
              color={aba === a.id ? "primary" : "default"}
              variant={aba === a.id ? "default" : "outlined"}
              onClick={() => setAba(a.id)}
              clickable
            />
          ))}
        </div>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Comunicado</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell>Público</TableCell>
              <TableCell>Alcance</TableCell>
              <TableCell align="right">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loading && <TableRowSkeleton columns={5} />}
            {!loading &&
              registros.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <div className={classes.titulo}>{r.title}</div>
                    <div className={classes.sub}>
                      Criado em {moment(r.createdAt).format("DD/MM/YYYY HH:mm")}
                      {r.publishedAt &&
                        ` · publicado em ${moment(r.publishedAt).format("DD/MM/YYYY HH:mm")}`}
                      {r.approvedByName && ` por ${r.approvedByName}`}
                    </div>
                  </TableCell>
                  <TableCell>
                    <span style={{ color: COR_SITUACAO[r.approvalStatus], fontWeight: 600 }}>
                      {ABAS.find((a) => a.id === r.approvalStatus)?.rotulo || r.approvalStatus}
                    </span>
                  </TableCell>
                  <TableCell>{publico(r)}</TableCell>
                  <TableCell>
                    {r.approvalStatus === "aprovado" || r.views
                      ? `${r.views} viram${r.ctaLabel ? ` · ${r.clicks} clicaram` : ""}`
                      : "—"}
                  </TableCell>
                  <TableCell align="right" style={{ whiteSpace: "nowrap" }}>
                    <Tooltip title="Pré-visualizar">
                      <IconButton size="small" aria-label="Pré-visualizar" onClick={() => setPrevia(r)}>
                        <LuEye size={18} />
                      </IconButton>
                    </Tooltip>
                    {r.approvalStatus !== "arquivado" && (
                      <Tooltip title="Editar">
                        <IconButton
                          size="small"
                          aria-label="Editar"
                          onClick={() => {
                            setEditando(r);
                            setEditorAberto(true);
                          }}
                        >
                          <LuPencil size={18} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {r.approvalStatus !== "aprovado" && (
                      <Tooltip title="Aprovar e publicar">
                        <IconButton
                          size="small"
                          aria-label="Aprovar e publicar"
                          onClick={() => setConfirmar({ registro: r, tipo: "aprovar" })}
                          style={{ color: COR_SITUACAO.aprovado }}
                        >
                          <LuCheck size={18} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {r.approvalStatus === "pendente" && (
                      <Tooltip title="Recusar (não sai)">
                        <IconButton
                          size="small"
                          aria-label="Recusar"
                          onClick={() => acao(r, "reject", "Comunicado recusado — não vai para os clientes.")}
                          style={{ color: COR_SITUACAO.recusado }}
                        >
                          <LuX size={18} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {r.approvalStatus !== "arquivado" && r.approvalStatus !== "pendente" && (
                      <Tooltip title="Arquivar">
                        <IconButton
                          size="small"
                          aria-label="Arquivar"
                          onClick={() => setConfirmar({ registro: r, tipo: "arquivar" })}
                        >
                          <LuArchive size={18} />
                        </IconButton>
                      </Tooltip>
                    )}
                    {r.approvalStatus !== "aprovado" && (
                      <Tooltip title="Excluir">
                        <IconButton
                          size="small"
                          aria-label="Excluir"
                          onClick={() => setConfirmar({ registro: r, tipo: "excluir" })}
                        >
                          <LuTrash2 size={18} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            {!loading && registros.length === 0 && (
              <EmptyState
                colSpan={5}
                icon={<LuSparkles />}
                title={
                  aba === "pendente"
                    ? "Nenhum comunicado aguardando aprovação"
                    : "Nada por aqui"
                }
                description={
                  aba === "pendente"
                    ? "Cada novidade do CRM chega aqui como rascunho. Crie um agora ou espere o próximo deploy."
                    : "Os comunicados desta situação aparecem aqui."
                }
              />
            )}
          </TableBody>
        </Table>
      </Paper>
    </MainContainer>
  );
};

export default Comunicados;
