import React, { useContext, useEffect, useState } from "react";

import Paper from "@material-ui/core/Paper";
import Grid from "@material-ui/core/Grid";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Chip from "@material-ui/core/Chip";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import tagTones from "../../helpers/tagTones";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";

const useStyles = makeStyles((theme) => ({
  paper: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    borderRadius: 14,
    border:
      theme.palette.type === "dark" ? "1px solid #333" : "1px solid #E5E2DA",
  },
  legend: {
    fontSize: "0.6875rem",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.075em",
    color: theme.palette.type === "light" ? "#6B6B6B" : "#A5A5A5",
    marginBottom: theme.spacing(1.5),
  },
}));

/**
 * Autocomplete múltiplo controlado. Os quatro filtros de lista (etiqueta, fila,
 * atendente, conexão) são o mesmo campo com opções diferentes — um componente
 * só evita quatro blocos quase idênticos divergindo com o tempo.
 *
 * `chipColor` existe porque só a etiqueta tem cor escolhida pelo usuário; nos
 * outros o chip usa o cinza neutro que `tagTones` devolve para cor dessaturada.
 */
const MultiSelect = ({ label, placeholder, options, value, onChange }) => (
  <Autocomplete
    multiple
    size="small"
    options={options}
    value={value}
    onChange={(e, selected) => onChange(selected)}
    getOptionLabel={(option) => option.name || ""}
    getOptionSelected={(option, selected) => option.id === selected.id}
    renderTags={(selected, getTagProps) =>
      selected.map((option, index) => {
        const tones = tagTones(option.color || "#BFBFBF");
        return (
          <Chip
            variant="outlined"
            size="small"
            label={option.name}
            style={{
              backgroundColor: tones.background,
              color: tones.text,
              borderColor: tones.border,
            }}
            {...getTagProps({ index })}
          />
        );
      })
    }
    renderInput={(params) => (
      <TextField
        {...params}
        variant="outlined"
        label={label}
        placeholder={value.length ? undefined : placeholder}
        InputLabelProps={{ shrink: true }}
      />
    )}
  />
);

const Filters = ({ values, onChange }) => {
  const classes = useStyles();
  const { whatsApps } = useContext(WhatsAppsContext);

  const [tags, setTags] = useState([]);
  const [queues, setQueues] = useState([]);
  const [users, setUsers] = useState([]);

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [tagList, queueList, userList] = await Promise.all([
          api.get("/tags/list"),
          api.get("/queue"),
          api.get("/users/list"),
        ]);
        setTags(tagList.data || []);
        setQueues(queueList.data || []);
        setUsers(
          (userList.data || []).map((user) => ({
            id: user.id,
            name: user.name,
          }))
        );
      } catch (err) {
        toastError(err);
      }
    };
    loadOptions();
  }, []);

  const set = (field) => (value) => onChange({ ...values, [field]: value });

  const connections = (whatsApps || []).map((whatsApp) => ({
    id: whatsApp.id,
    name: whatsApp.name,
  }));

  return (
    <Paper className={classes.paper} elevation={0}>
      <div className={classes.legend}>Filtros</div>

      <Grid container spacing={2}>
        <Grid item xs={12} sm={6} md={3}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            type="date"
            label="De"
            value={values.dateFrom}
            onChange={(e) => set("dateFrom")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            type="date"
            label="Até"
            value={values.dateTo}
            onChange={(e) => set("dateTo")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Situação"
            value={values.status}
            onChange={(e) => set("status")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value="">Todas</MenuItem>
            <MenuItem value="pending">Aguardando</MenuItem>
            <MenuItem value="open">Em atendimento</MenuItem>
            <MenuItem value="closed">Finalizado</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Combinar etiquetas"
            value={values.tagMode}
            onChange={(e) => set("tagMode")(e.target.value)}
            InputLabelProps={{ shrink: true }}
            // Sem isso o usuário não sabe se marcar duas etiquetas soma ou
            // cruza — e o número muda muito conforme a resposta.
            helperText={
              values.tagMode === "all"
                ? "Só atendimentos com todas as etiquetas marcadas"
                : "Atendimentos com pelo menos uma das etiquetas"
            }
          >
            <MenuItem value="any">Qualquer uma</MenuItem>
            <MenuItem value="all">Todas</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} md={6}>
          <MultiSelect
            label="Etiquetas"
            placeholder="Todas as etiquetas"
            options={tags}
            value={values.tags}
            onChange={set("tags")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Filas"
            placeholder="Todas"
            options={queues}
            value={values.queues}
            onChange={set("queues")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Atendentes"
            placeholder="Todos"
            options={users}
            value={values.users}
            onChange={set("users")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Conexões"
            placeholder="Todas"
            options={connections}
            value={values.whatsapps}
            onChange={set("whatsapps")}
          />
        </Grid>
      </Grid>
    </Paper>
  );
};

export default Filters;
