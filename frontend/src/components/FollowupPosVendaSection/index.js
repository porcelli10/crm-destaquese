import React, { useState } from "react";

import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Typography from "@material-ui/core/Typography";
import IconButton from "@material-ui/core/IconButton";
import Button from "@material-ui/core/Button";
import Grid from "@material-ui/core/Grid";
import Tooltip from "@material-ui/core/Tooltip";
import CircularProgress from "@material-ui/core/CircularProgress";
import AddIcon from "@material-ui/icons/Add";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { makeStyles } from "@material-ui/core/styles";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  explicacao: {
    color: theme.palette.tintaSuave,
    display: "block",
    marginBottom: theme.spacing(1),
  },
  linhaVariavel: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  posicao: {
    minWidth: 44,
    fontWeight: 700,
    color: theme.palette.primary.main,
  },
  situacao: {
    display: "block",
    marginBottom: theme.spacing(1),
    fontWeight: 600,
  },
  emAnalise: { color: theme.palette.warning.dark },
  reprovado: { color: theme.palette.error.main },
  aprovado: { color: theme.palette.success.dark },
}));

const situacaoDoTemplate = (status) => {
  switch (status?.situacao) {
    case "em_analise":
      return {
        classe: "emAnalise",
        texto:
          "Template criado e em análise na Meta. Costuma levar alguns minutos, às vezes horas; assim que aprovar, a mensagem de pós-venda passa a sair sozinha.",
      };
    case "reprovado":
      return {
        classe: "reprovado",
        texto: `A Meta reprovou este template${
          status.detalhe ? ` (${status.detalhe})` : ""
        }. Crie outro, com um nome diferente.`,
      };
    case "aprovado":
      return { classe: "aprovado", texto: "Aprovado na Meta." };
    case "nao_existe":
      return {
        classe: "reprovado",
        texto: `Este template não existe na conta da Meta desta loja${
          status.detalhe ? ` (${status.detalhe})` : ""
        }. Crie-o abaixo.`,
      };
    default:
      return null;
  }
};

/**
 * Mensagem automática de pós-venda, N dias após finalizar a O.S.
 *
 * 7 dias depois a janela de 24h está sempre fechada, então ela só sai por
 * template aprovado — e por isso há o botão de criar aqui. Nasce desligada.
 */
const FollowupPosVendaSection = ({
  config,
  variables,
  statusNaMeta,
  padroes,
  onChange,
}) => {
  const classes = useStyles();
  const [corpo, setCorpo] = useState(padroes?.corpo || "");
  const [criando, setCriando] = useState(false);

  const mexer = (campos) => onChange({ ...config, ...campos });

  const trocarVariavel = (indice, nome) => {
    const lista = [...(config.variables || [])];
    lista[indice] = nome;
    mexer({ variables: lista });
  };

  const removerVariavel = (indice) =>
    mexer({
      variables: (config.variables || []).filter((_, i) => i !== indice),
    });

  const status =
    statusNaMeta && statusNaMeta.nome === config.name ? statusNaMeta : null;
  const situacao = situacaoDoTemplate(status);

  const podeCriar = status
    ? ["nao_existe", "reprovado"].includes(status.situacao)
    : !!config.name === false || !status;

  const criarTemplate = async () => {
    setCriando(true);
    try {
      const { data } = await api.post("/service-orders/followup-template/create", {
        nome: config.name || padroes?.nome,
        corpo: corpo || padroes?.corpo,
        variaveis: config.variables?.length ? config.variables : padroes?.variaveis,
        dias: config.dias,
      });
      // Aponta a config para o template recém-criado e LIGADO.
      onChange({
        ...config,
        enabled: true,
        name: data.name,
        variables: config.variables?.length
          ? config.variables
          : padroes?.variaveis || [],
      });
      toast.success(
        "Template criado e enviado para aprovação da Meta. A mensagem começa a sair quando ela aprovar."
      );
    } catch (err) {
      toastError(err);
    } finally {
      setCriando(false);
    }
  };

  return (
    <>
      <FormControlLabel
        control={
          <Switch
            color="primary"
            checked={!!config.enabled}
            onChange={(e) => mexer({ enabled: e.target.checked })}
          />
        }
        label="Enviar mensagem de pós-venda alguns dias após finalizar a O.S."
      />

      <Typography variant="caption" className={classes.explicacao}>
        Alguns dias depois de a O.S. ser concluída, a janela de 24h já fechou —
        então esta mensagem só sai por <strong>template aprovado na Meta</strong>.
        Crie o template abaixo; a mensagem passa a sair sozinha quando a Meta
        aprovar. Vale para o canal oficial do WhatsApp.
      </Typography>

      {config.enabled && (
        <>
          <Grid container spacing={1}>
            <Grid item xs={6} sm={3}>
              <TextField
                label="Dias após finalizar"
                type="number"
                value={config.dias ?? padroes?.dias ?? 7}
                onChange={(e) => mexer({ dias: Number(e.target.value) })}
                variant="outlined"
                margin="dense"
                fullWidth
                inputProps={{ min: 1, max: 90 }}
              />
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                label="Nome do template aprovado"
                value={config.name || ""}
                onChange={(e) => mexer({ name: e.target.value })}
                variant="outlined"
                margin="dense"
                fullWidth
                placeholder={padroes?.nome}
              />
            </Grid>
            <Grid item xs={6} sm={3}>
              <TextField
                label="Idioma"
                value={config.languageCode || ""}
                onChange={(e) => mexer({ languageCode: e.target.value })}
                variant="outlined"
                margin="dense"
                fullWidth
                placeholder="pt_BR"
              />
            </Grid>
          </Grid>

          {situacao && (
            <Typography
              variant="caption"
              className={`${classes.situacao} ${classes[situacao.classe]}`}
            >
              {situacao.texto}
            </Typography>
          )}

          <Typography variant="caption" className={classes.explicacao}>
            As variáveis casam por <strong>posição</strong> ({"{{1}}, {{2}}…"}) com
            o corpo do template. Variável sem valor na O.S. faz a Meta recusar a
            mensagem inteira, então o envio pula a O.S. que estiver sem o dado.
          </Typography>

          {(config.variables || []).map((nome, indice) => (
            // eslint-disable-next-line react/no-array-index-key
            <div className={classes.linhaVariavel} key={indice}>
              <span className={classes.posicao}>{`{{${indice + 1}}}`}</span>
              <TextField
                select
                value={nome || ""}
                onChange={(e) => trocarVariavel(indice, e.target.value)}
                variant="outlined"
                margin="dense"
                style={{ flex: 1 }}
              >
                {(variables || []).map((v) => (
                  <MenuItem key={v} value={v}>
                    {v}
                  </MenuItem>
                ))}
              </TextField>
              <Tooltip title="Remover esta posição">
                <IconButton
                  size="small"
                  aria-label="Remover esta posição"
                  onClick={() => removerVariavel(indice)}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </div>
          ))}

          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={() =>
              mexer({
                variables: [...(config.variables || []), variables?.[0] || ""],
              })
            }
          >
            Acrescentar variável
          </Button>

          {podeCriar && (
            <div style={{ marginTop: 12 }}>
              <TextField
                label="Texto do template (para criar na Meta)"
                value={corpo}
                onChange={(e) => setCorpo(e.target.value)}
                variant="outlined"
                margin="dense"
                fullWidth
                multiline
                minRows={2}
                helperText="Use {{1}}, {{2}}… nas posições. A Meta revisa antes de liberar."
              />
              <Button
                variant="outlined"
                color="primary"
                disabled={criando}
                onClick={criarTemplate}
                startIcon={
                  criando ? <CircularProgress size={16} /> : undefined
                }
              >
                Criar o template do pós-venda
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
};

export default FollowupPosVendaSection;
