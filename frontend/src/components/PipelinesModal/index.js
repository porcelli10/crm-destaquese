import React, { useState, useEffect } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Chip from "@material-ui/core/Chip";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import CheckIcon from "@material-ui/icons/Check";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  linha: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(1, 0),
    borderBottom: "1px solid " + theme.palette.bordaSuave,
  },
  nome: { flex: 1, minWidth: 0 },
  ajuda: {
    fontSize: 12,
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(0.5),
  },
  bloco: { marginTop: theme.spacing(3) },
  aviso: {
    marginTop: theme.spacing(1),
    fontSize: 12,
    color: theme.palette.tintaSuave,
  },
}));

/**
 * O motivo exato da recusa, que muda o que a pessoa faz em seguida.
 *
 * "Apague as colunas primeiro" e "este é o último funil" pedem ações opostas —
 * um `toastError` genérico diria só "erro" e deixaria os dois iguais.
 */
const chaveDoErro = (err) =>
  err?.response?.data?.error || err?.response?.data?.message || "";

/**
 * Os funis do Kanban da empresa.
 *
 * Criar, renomear, apagar e escolher a coluna que fecha o negócio. O quadro em
 * si continua sendo montado na tela do Kanban — aqui só se decide QUAIS
 * quadros existem.
 */
const PipelinesModal = ({
  open,
  onClose,
  pipelines,
  columns,
  pipelineAtivo,
  onChanged,
}) => {
  const classes = useStyles();
  const [novo, setNovo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [nomes, setNomes] = useState({});

  // Os campos de nome nascem do que veio do servidor, a cada abertura: sem
  // isso, reabrir o modal mostraria o texto que alguém digitou e não salvou.
  useEffect(() => {
    if (!open) return;
    const atual = {};
    (pipelines || []).forEach((p) => {
      atual[p.id] = p.name;
    });
    setNomes(atual);
    setNovo("");
  }, [open, pipelines]);

  const criar = async () => {
    const nome = (novo || "").trim();
    if (!nome) return;
    setSalvando(true);
    try {
      const { data } = await api.post("/pipelines", { name: nome });
      toast.success("Funil criado.");
      setNovo("");
      // Já leva a pessoa para o funil recém-criado: ele nasce VAZIO, e ficar no
      // quadro antigo faria o clique parecer não ter feito nada.
      onChanged(data.id);
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const renomear = async (p) => {
    const nome = (nomes[p.id] || "").trim();
    if (!nome || nome === p.name) return;
    try {
      await api.put("/pipelines/" + p.id, { name: nome });
      toast.success("Funil renomeado.");
      onChanged();
    } catch (err) {
      toastError(err);
    }
  };

  const apagar = async (p) => {
    try {
      await api.delete("/pipelines/" + p.id);
      toast.success("Funil removido.");
      // Se o apagado era o que estava aberto, volta ao padrão — senão o quadro
      // ficaria pedindo um funil que não existe mais.
      onChanged(p.id === pipelineAtivo ? null : undefined);
    } catch (err) {
      const motivo = chaveDoErro(err);
      if (motivo === "ERR_PIPELINE_HAS_COLUMNS") {
        toast.error(
          "Este funil ainda tem colunas. Apague as colunas dele primeiro — " +
            "assim você vê o que acontece com os cards antes de perder o funil."
        );
      } else if (motivo === "ERR_PIPELINE_LAST_ONE") {
        toast.error(
          "Este é o último funil e há atendimentos sem funil próprio. Sem ele, " +
            "esses cards ficariam fora de qualquer quadro."
        );
      } else {
        toastError(err);
      }
    }
  };

  const escolherFechamento = async (p, tagId) => {
    try {
      await api.put("/pipelines/" + p.id, { closedTagId: tagId || null });
      toast.success("Coluna de fechamento atualizada.");
      onChanged();
    } catch (err) {
      toastError(err);
    }
  };

  // O fechamento é do funil ABERTO no quadro, porque as colunas oferecidas são
  // as que estão carregadas na tela. Sem funil escolhido, vale o padrão.
  const doFunilAtivo = (pipelines || []).find((p) => p.id === pipelineAtivo);
  const fechamentoDe = doFunilAtivo || (pipelines || [])[0];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Funis do Kanban</DialogTitle>
      <DialogContent dividers>
        <Typography className={classes.ajuda}>
          Cada funil é um quadro com colunas próprias. Um atendimento fica em um
          funil por vez — mover o card para a coluna de outro funil muda o funil
          dele.
        </Typography>

        <div className={classes.bloco}>
          {(pipelines || []).map((p, indice) => (
            <div className={classes.linha} key={p.id}>
              <TextField
                className={classes.nome}
                size="small"
                variant="outlined"
                value={nomes[p.id] === undefined ? "" : nomes[p.id]}
                onChange={(e) =>
                  setNomes((atual) => ({ ...atual, [p.id]: e.target.value }))
                }
                onBlur={() => renomear(p)}
              />
              {indice === 0 && (
                <Tooltip title="É para cá que vai quem chega sem funil escolhido">
                  <Chip size="small" label="Padrão" icon={<CheckIcon />} />
                </Tooltip>
              )}
              <Chip
                size="small"
                variant="outlined"
                label={p.columns + (p.columns === 1 ? " coluna" : " colunas")}
              />
              <Tooltip title="Apagar funil">
                <span>
                  <IconButton
                    size="small"
                    aria-label="Apagar funil"
                    onClick={() => apagar(p)}
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            </div>
          ))}
        </div>

        <div className={classes.bloco}>
          <TextField
            fullWidth
            size="small"
            variant="outlined"
            label="Nome do novo funil"
            placeholder="Assistência, Vendas, Atacado…"
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            onKeyPress={(e) => {
              if (e.key === "Enter") criar();
            }}
          />
          <Button
            style={{ marginTop: 8 }}
            variant="contained"
            color="primary"
            disabled={salvando || !novo.trim()}
            onClick={criar}
          >
            Criar funil
          </Button>
          <Typography className={classes.aviso}>
            O funil novo nasce vazio. Crie as colunas dele no quadro, ou use um
            modelo.
          </Typography>
        </div>

        {fechamentoDe && (
          <div className={classes.bloco}>
            <TextField
              select
              fullWidth
              size="small"
              variant="outlined"
              label={"Coluna de fechamento — " + fechamentoDe.name}
              value={fechamentoDe.closedTagId || ""}
              onChange={(e) =>
                escolherFechamento(fechamentoDe, Number(e.target.value) || null)
              }
            >
              <MenuItem value="">Nenhuma (desligado)</MenuItem>
              {(columns || []).map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
            <Typography className={classes.aviso}>
              Lançar o valor de um negócio move o card para esta coluna e
              devolve a venda à Meta e ao Google. A lista mostra as colunas do
              funil aberto no quadro. Para ter mais de uma coluna de
              fechamento, marque as outras em Editar coluna → "Esta coluna
              significa: Fechamento" — todas contam como venda.
            </Typography>
          </div>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="default" variant="outlined">
          Fechar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default PipelinesModal;
