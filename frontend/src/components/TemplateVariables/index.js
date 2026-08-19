import React from "react";

import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Paper from "@material-ui/core/Paper";
import { makeStyles } from "@material-ui/core/styles";

import {
  variaveisDoTemplate,
  previaComVariaveis,
} from "../../helpers/variaveisDoTemplate";

const useStyles = makeStyles((theme) => ({
  bloco: {
    marginTop: theme.spacing(1),
  },
  titulo: {
    fontWeight: 600,
    marginBottom: theme.spacing(0.5),
  },
  campo: {
    marginBottom: theme.spacing(1.5),
  },
  previa: {
    padding: theme.spacing(1.5),
    marginTop: theme.spacing(1),
    whiteSpace: "pre-wrap",
    fontSize: "0.85rem",
  },
  legenda: {
    display: "block",
    marginBottom: theme.spacing(0.5),
  },
}));

/**
 * Os campos das variáveis de um message template, mais a prévia do que o
 * cliente vai receber.
 *
 * Uma implementação para os dois lugares que disparam template — a lista
 * dentro do atendimento (`TemplateModal`) e o envio para um número novo
 * (`SendTemplateModal`). Com duas, uma delas acabaria mandando o valor sem
 * normalizar ou na ordem errada, e o cliente receberia a frase trocada sem
 * ninguém ver erro nenhum.
 *
 * `valores` é `{ "1": "iPhone 13 Pro" }`, chaveado pelo NÚMERO do marcador.
 */
const TemplateVariables = ({ template, valores, onChange, mostrarPrevia = true }) => {
  const classes = useStyles();
  const variaveis = variaveisDoTemplate(template);

  if (!template) return null;

  return (
    <div className={classes.bloco}>
      {variaveis.length > 0 && (
        <>
          <Typography variant="body2" className={classes.titulo}>
            Preencha as variáveis do modelo
          </Typography>
          <Typography variant="caption" color="textSecondary" className={classes.legenda}>
            {/* A Meta recusa o envio quando falta parâmetro (erro 132000), por
                isso todos são obrigatórios e o botão Enviar espera. */}
            Todas são obrigatórias — a Meta recusa o modelo se faltar alguma.
          </Typography>

          {variaveis.map((v) => (
            <TextField
              key={v.indice}
              className={classes.campo}
              variant="outlined"
              size="small"
              fullWidth
              label={`Variável {{${v.indice}}}`}
              // A dica é o exemplo que a própria Meta guarda no modelo. Sem
              // ela o campo diria só "Variável 2", e caberia ao atendente
              // deduzir o que entra ali lendo o texto do template.
              placeholder={v.exemplo || undefined}
              helperText={v.exemplo ? `Exemplo do modelo: ${v.exemplo}` : undefined}
              value={valores[String(v.indice)] || ""}
              onChange={(e) =>
                onChange({ ...valores, [String(v.indice)]: e.target.value })
              }
            />
          ))}
        </>
      )}

      {mostrarPrevia && (
        <Paper variant="outlined" className={classes.previa}>
          {/* Variável ainda em branco continua aparecendo como {{n}}: apagar o
              marcador deixaria uma frase que parece pronta e não está. */}
          {previaComVariaveis(template, valores)}
        </Paper>
      )}
    </div>
  );
};

export default TemplateVariables;
