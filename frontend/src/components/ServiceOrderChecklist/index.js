import React from "react";
import { makeStyles } from "@material-ui/core/styles";
import Typography from "@material-ui/core/Typography";
import ToggleButton from "@material-ui/lab/ToggleButton";
import ToggleButtonGroup from "@material-ui/lab/ToggleButtonGroup";

import {
  CHECKLIST_ITENS,
  estadosDoItem,
} from "../../helpers/serviceOrderChecklist";

const useStyles = makeStyles((theme) => ({
  // Duas colunas de linhas a partir do tablet; uma no celular.
  grade: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
    columnGap: theme.spacing(3),
    [theme.breakpoints.down("xs")]: {
      gridTemplateColumns: "1fr",
    },
  },
  linha: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing(1),
    padding: theme.spacing(0.75, 0),
    borderBottom: `1px solid ${theme.palette.bordaSuave}`,
  },
  rotulo: {
    fontSize: "0.875rem",
    lineHeight: 1.3,
    color: theme.palette.tinta,
    minWidth: 0,
  },
  grupo: {
    flex: "none",
  },
  botao: {
    textTransform: "none",
    fontSize: "0.75rem",
    fontWeight: 600,
    lineHeight: 1.2,
    padding: "6px 10px",
    whiteSpace: "nowrap",
    color: theme.palette.tintaSuave,
    borderColor: theme.palette.borda,
    "&.Mui-selected, &.Mui-selected:hover": {
      color: theme.palette.primary.main,
      backgroundColor: theme.palette.marcaSuaveForte,
    },
  },
}));

/**
 * Checklist de entrada da O.S.: uma linha por item, com o nome inteiro e as
 * respostas à vista.
 *
 * Era um seletor fechado por item, em duas colunas de meia largura: no celular
 * o nome não cabia ("Botões funcionan…", "Entrou com cartão" por cima da seta)
 * e cada resposta custava abrir um menu. Aqui é um toque, e tocar na resposta
 * marcada a desfaz — o "—" do seletor antigo, que é o "não preenchido" que o
 * PDF não imprime.
 */
const ServiceOrderChecklist = ({ value, onChange }) => {
  const classes = useStyles();

  return (
    <div className={classes.grade}>
      {CHECKLIST_ITENS.map((item) => {
        const atual = value[item.key] || "";
        const idRotulo = `checklist-${item.key}`;
        return (
          <div className={classes.linha} key={item.key}>
            <Typography id={idRotulo} className={classes.rotulo}>
              {item.label}
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              className={classes.grupo}
              value={atual || null}
              aria-labelledby={idRotulo}
              onChange={(_, novo) => onChange(item.key, novo || "")}
            >
              {estadosDoItem(item)
                .filter((estado) => estado.value)
                .map((estado) => (
                  <ToggleButton
                    key={estado.value}
                    value={estado.value}
                    className={classes.botao}
                  >
                    {estado.label}
                  </ToggleButton>
                ))}
            </ToggleButtonGroup>
          </div>
        );
      })}
    </div>
  );
};

export default ServiceOrderChecklist;
