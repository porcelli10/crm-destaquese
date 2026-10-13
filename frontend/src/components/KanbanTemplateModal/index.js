import React, { useCallback, useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import ArrowForwardIcon from "@material-ui/icons/ArrowForwardIosOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import Tag from "../Tag";

const useStyles = makeStyles((theme) => ({
  intro: {
    marginBottom: theme.spacing(2),
    color: theme.palette.text.secondary,
    fontSize: "0.8125rem",
    lineHeight: 1.5,
  },
  modelo: {
    width: "100%",
    display: "block",
    textAlign: "left",
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 12,
    padding: theme.spacing(1.5, 2),
    marginBottom: theme.spacing(1.5),
    backgroundColor: theme.palette.superficie,
    cursor: "pointer",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
    font: "inherit",
    "&:hover:not(:disabled)": {
      borderColor: theme.palette.primary.main,
      backgroundColor: theme.palette.marcaSuave,
    },
    "&:focus-visible": {
      outline: `2px solid ${theme.palette.primary.main}`,
      outlineOffset: 2,
    },
    "&:disabled": {
      cursor: "default",
      opacity: 0.6,
    },
  },
  linhaTopo: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
  },
  nome: {
    fontWeight: 700,
    fontSize: "0.9375rem",
    color: theme.palette.text.primary,
    flex: 1,
  },
  descricao: {
    fontSize: "0.75rem",
    lineHeight: 1.5,
    color: theme.palette.text.secondary,
    margin: theme.spacing(0.5, 0, 1.25),
  },
  // A previa mostra as colunas na ordem e na cor em que vao nascer. Sem ela o
  // usuario so descobriria o que o modelo faz depois de aplicar.
  previa: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  seta: {
    fontSize: 9,
    color: theme.palette.tintaFraca,
  },
  jaExiste: {
    // A coluna que o quadro ja tem aparece apagada: o modelo nao vai recria-la.
    opacity: 0.45,
  },
  legenda: {
    marginTop: theme.spacing(1),
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
    display: "flex",
    alignItems: "center",
    gap: 4,
  },
  vazio: {
    padding: theme.spacing(3, 0),
    textAlign: "center",
    color: theme.palette.text.secondary,
    fontSize: "0.8125rem",
  },
}));

/**
 * Modelos de pipeline: um clique cria as colunas que faltam.
 *
 * O catalogo vem do backend (`GET /kanban/templates`) — e ele quem aplica, e
 * duas listas da mesma coisa divergiriam.
 *
 * O modelo ACRESCENTA e nunca apaga: coluna cujo nome ja existe e pulada, e
 * por isso a previa marca de antemao o que ja esta no quadro. Aplicar duas
 * vezes nao duplica nada.
 */
const KanbanTemplateModal = ({
  open,
  onClose,
  tags = [],
  pipelineId,
  onApplied,
}) => {
  const classes = useStyles();

  const [modelos, setModelos] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [aplicando, setAplicando] = useState(null);

  useEffect(() => {
    if (!open) return undefined;

    let ativo = true;
    setCarregando(true);

    (async () => {
      try {
        const { data } = await api.get("/kanban/templates");
        if (ativo) setModelos(Array.isArray(data) ? data : []);
      } catch (err) {
        if (ativo) toastError(err);
      } finally {
        if (ativo) setCarregando(false);
      }
    })();

    return () => {
      ativo = false;
    };
  }, [open]);

  // Mesma normalizacao do backend (`nomeComparavel`): espaco e maiuscula nao
  // contam, acento conta.
  const jaNoQuadro = useCallback(
    (nome) => {
      const alvo = String(nome || "").trim().toLowerCase();
      return tags.some(
        (tag) => String(tag.name || "").trim().toLowerCase() === alvo
      );
    },
    [tags]
  );

  const aplicar = async (modelo) => {
    setAplicando(modelo.id);
    try {
      const { data } = await api.post(
        `/kanban/templates/${modelo.id}/apply`,
        pipelineId ? { pipelineId } : {}
      );

      const criadas = data?.criadas?.length || 0;
      const puladas = data?.puladas?.length || 0;

      /*
       * O aviso conta o que aconteceu de verdade. "Modelo aplicado!" depois de
       * nao criar coluna nenhuma — porque o quadro ja tinha todas — leria como
       * sucesso e deixaria o usuario procurando o que mudou.
       */
      const automacoes = data?.automacoesCriadas?.length || 0;
      let automacoesTexto = automacoes
        ? ` ${automacoes} ${
            automacoes > 1 ? "automações criadas" : "automação criada"
          }.`
        : "";

      // Templates da Meta que o modelo leva (13/10): enviados para aprovação
      // agora, e os que ficaram de fora com o motivo (sem conexão oficial,
      // falta dado da loja, Meta recusou).
      const templates = data?.templatesCriados?.length || 0;
      const pendentes = data?.templatesPendentes || [];
      if (templates) {
        automacoesTexto += ` ${templates} ${
          templates > 1 ? "templates enviados" : "template enviado"
        } para aprovação da Meta.`;
      }
      if (pendentes.length) {
        toast.warn(
          `${pendentes.length} ${
            pendentes.length > 1 ? "templates não foram enviados" : "template não foi enviado"
          }: ${pendentes.map(p => `${p.name} (${p.motivo})`).join("; ")}`,
          { autoClose: 12000 }
        );
      }

      if (!criadas && !automacoes && !templates) {
        toast.info(
          puladas
            ? "Nada novo: o quadro já tem todas as etapas e automações deste modelo."
            : "O modelo não tem colunas para criar."
        );
      } else if (!criadas) {
        toast.success(
          `O quadro já tinha as colunas.${automacoesTexto}`
        );
      } else {
        const plural = criadas > 1 ? "colunas criadas" : "coluna criada";
        toast.success(
          (puladas
            ? `${criadas} ${plural}. ${puladas} já existiam e foram mantidas.`
            : `${criadas} ${plural}.`) + automacoesTexto
        );
      }

      if (onApplied) await onApplied();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setAplicando(null);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Modelos de pipeline</DialogTitle>
      <DialogContent dividers>
        <Typography className={classes.intro}>
          Um clique cria as colunas do modelo no seu quadro, com as automações
          de cada uma quando o modelo as traz. As etapas e automações que você
          já tem são mantidas como estão — nada é apagado, e aplicar de novo não
          duplica.
        </Typography>

        {carregando && (
          <div className={classes.vazio}>
            <CircularProgress size={22} />
          </div>
        )}

        {!carregando && !modelos.length && (
          <div className={classes.vazio}>Nenhum modelo disponível.</div>
        )}

        {!carregando &&
          modelos.map((modelo) => {
            const existentes = modelo.columns.filter((coluna) =>
              jaNoQuadro(coluna.name)
            ).length;
            const novas = modelo.columns.length - existentes;

            return (
              <button
                type="button"
                key={modelo.id}
                className={classes.modelo}
                onClick={() => aplicar(modelo)}
                disabled={Boolean(aplicando)}
              >
                <div className={classes.linhaTopo}>
                  <span className={classes.nome}>{modelo.name}</span>
                  {aplicando === modelo.id && <CircularProgress size={16} />}
                </div>

                <div className={classes.descricao}>{modelo.description}</div>

                <div className={classes.previa}>
                  {modelo.columns.map((coluna, indice) => (
                    <React.Fragment key={coluna.name}>
                      {indice > 0 && (
                        <ArrowForwardIcon
                          className={classes.seta}
                          aria-hidden="true"
                        />
                      )}
                      <Tag
                        color={coluna.color}
                        className={
                          jaNoQuadro(coluna.name) ? classes.jaExiste : undefined
                        }
                        title={
                          jaNoQuadro(coluna.name)
                            ? `${coluna.name} — já existe no quadro, será mantida`
                            : `${coluna.name} — será criada`
                        }
                      >
                        {coluna.name}
                      </Tag>
                    </React.Fragment>
                  ))}
                </div>

                <div className={classes.legenda}>
                  {existentes > 0 && <CheckCircleOutlineIcon style={{ fontSize: 13 }} />}
                  {novas === 0
                    ? "Você já tem todas estas etapas."
                    : existentes === 0
                    ? `${novas} ${novas > 1 ? "colunas serão criadas" : "coluna será criada"}.`
                    : `${novas} ${novas > 1 ? "colunas novas" : "coluna nova"}; ${existentes} você já tem.`}
                </div>

                {modelo.automations?.length > 0 && (
                  <div className={classes.legenda}>
                    Automações ao entrar na coluna:{" "}
                    {modelo.automations
                      .map((a) => `${a.coluna} → ${a.templateName}`)
                      .join(" · ")}
                    . O template precisa estar aprovado na Meta.
                  </div>
                )}
              </button>
            );
          })}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={Boolean(aplicando)}>
          Fechar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default KanbanTemplateModal;
