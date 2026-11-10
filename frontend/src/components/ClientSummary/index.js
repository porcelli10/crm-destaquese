import React, { Suspense, lazy, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";

import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import Tag from "../Tag";
import { statusLabel } from "../../helpers/serviceOrders";
import { prazoCurto } from "../../helpers/tarefas";

// Sob demanda pelo mesmo motivo do TaskItem: o modal do card importa a lista
// de tarefas, que importa o TaskModal, que importa este resumo.
const CardDetailsModal = lazy(() => import("../CardDetailsModal"));

const useStyles = makeStyles((theme) => ({
  caixa: {
    fontSize: 12.5,
    color: theme.palette.tinta,
    padding: "10px 12px",
    borderRadius: 8,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie2,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  nome: { fontSize: 13.5, fontWeight: 700 },
  fraco: { color: theme.palette.tintaSuave, fontSize: 12 },
  linha: { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" },
  rotulo: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
    marginTop: 4,
  },
  ficha: {
    display: "grid",
    gridTemplateColumns: "auto 1fr",
    columnGap: 10,
    rowGap: 2,
    "& dt": { color: theme.palette.tintaSuave },
    "& dd": { margin: 0, overflowWrap: "anywhere" },
  },
  nota: {
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    display: "-webkit-box",
    "-webkit-line-clamp": 3,
    "-webkit-box-orient": "vertical",
    overflow: "hidden",
  },
}));

const reais = (v) =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * O resumo do cliente escolhido no modal da tarefa, antes de criá-la: etapa,
 * valor, responsável, etiquetas, ficha, O.S. em andamento, tarefas pendentes
 * e a última nota. Sai da mesma rota que a extensão do Chrome usa
 * (`/extensao/conversa?contactId=`), que junta tudo numa ida só e escopa pela
 * empresa do token.
 */
const ClientSummary = ({ contactId }) => {
  const classes = useStyles();
  const history = useHistory();
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);
  const [detalhes, setDetalhes] = useState(false);

  useEffect(() => {
    if (!contactId) {
      setDados(null);
      return undefined;
    }
    let vivo = true;
    setCarregando(true);
    setErro(false);
    api
      .get("/extensao/conversa", { params: { contactId } })
      .then(({ data }) => vivo && setDados(data))
      .catch(() => vivo && setErro(true))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [contactId]);

  if (!contactId) return null;

  if (carregando && !dados) {
    return (
      <div className={classes.caixa}>
        <span className={classes.fraco}>
          <CircularProgress size={12} style={{ marginRight: 6 }} />
          Carregando o cliente…
        </span>
      </div>
    );
  }
  if (erro || !dados?.encontrado) {
    return (
      <div className={classes.caixa}>
        <span className={classes.fraco}>Não foi possível carregar os dados deste cliente.</span>
      </div>
    );
  }

  const { contato, atendimento, ficha, notas, tarefas, os } = dados;
  const campos = (ficha?.campos || []).filter((c) => (c.value || "").trim());
  const ultimaNota = notas?.[0];
  const aparelho = os ? [os.equipmentType, os.brand, os.model].filter(Boolean).join(" · ") : "";

  return (
    <div className={classes.caixa} aria-label="Dados do cliente">
      <div>
        <div className={classes.nome}>{contato.name || contato.number}</div>
        <div className={classes.fraco}>
          {[contato.number, contato.email].filter(Boolean).join(" · ")}
        </div>
      </div>

      {atendimento ? (
        <div className={classes.linha}>
          {atendimento.coluna ? (
            <Tag color={atendimento.coluna.color} title="Etapa no Kanban">
              {atendimento.coluna.name}
            </Tag>
          ) : (
            <Tag color="#9CA3AF" title="Etapa no Kanban">Em aberto</Tag>
          )}
          {atendimento.value > 0 && <span>{reais(atendimento.value)}</span>}
          {atendimento.dono && (
            <span className={classes.fraco}>com {atendimento.dono}</span>
          )}
          {(atendimento.etiquetas || []).map((e) => (
            <Tag key={e.id} color={e.color}>
              {e.name}
            </Tag>
          ))}
        </div>
      ) : (
        <span className={classes.fraco}>Sem atendimento: a tarefa fica só com o contato.</span>
      )}

      {campos.length > 0 && (
        <>
          <div className={classes.rotulo}>Ficha</div>
          <dl className={classes.ficha} style={{ margin: 0 }}>
            {campos.map((c) => (
              <React.Fragment key={c.name}>
                <dt>{c.name}</dt>
                <dd>{c.value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </>
      )}

      {os && (
        <>
          <div className={classes.rotulo}>O.S. em andamento</div>
          <span>
            O.S. {String(os.number).padStart(4, "0")} · {statusLabel(os.status)}
            {aparelho ? ` · ${aparelho}` : ""}
            {os.emAndamento > 1 ? ` (+${os.emAndamento - 1})` : ""}
          </span>
        </>
      )}

      {tarefas?.length > 0 && (
        <>
          <div className={classes.rotulo}>Tarefas pendentes</div>
          {tarefas.map((t) => (
            <span key={t.id}>
              {t.title}
              {t.dueAt ? <span className={classes.fraco}> · {prazoCurto(t.dueAt)}</span> : null}
            </span>
          ))}
        </>
      )}

      {ultimaNota && (
        <>
          <div className={classes.rotulo}>Última nota</div>
          <Typography component="span" className={classes.nota} style={{ fontSize: 12.5 }}>
            {ultimaNota.note}
          </Typography>
          {ultimaNota.autor && <span className={classes.fraco}>{ultimaNota.autor}</span>}
        </>
      )}

      {atendimento && (
        <div>
          <Button size="small" color="primary" onClick={() => setDetalhes(true)}>
            Ver detalhes completos
          </Button>
        </div>
      )}

      {atendimento && detalhes && (
        <Suspense fallback={null}>
          <CardDetailsModal
            open={detalhes}
            onClose={() => setDetalhes(false)}
            ticket={{ id: atendimento.id, uuid: atendimento.uuid, contact: contato }}
            onOpenTicket={(uuid) => uuid && history.push(`/tickets/${uuid}`)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default ClientSummary;
