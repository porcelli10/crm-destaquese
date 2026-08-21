import { Box, Chip, TextField } from "@material-ui/core";
import Autocomplete from "@material-ui/lab/Autocomplete";
import React, { useContext, useState } from "react";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";
import { i18n } from "../../translate/i18n";
import tagTones from "../../helpers/tagTones";

/**
 * Filtro por conexão da lista de atendimentos.
 *
 * A lista vem do `WhatsAppsContext`, que o `WhatsAppsProvider` já carrega uma
 * vez para toda a sessão — **sem requisição nova**. Buscar aqui custaria uma
 * chamada a `/whatsapp` a cada abertura da tela de atendimentos, e aquela rota
 * devolve a linha inteira da conexão (inclusive `session` e tokens) para
 * qualquer usuário logado.
 *
 * Espelha o `UsersFilter` de propósito: os dois moram na mesma faixa, e um
 * Autocomplete ao lado de um Select se leria como dois controles diferentes
 * fazendo a mesma coisa.
 */
export function ConnectionsFilter({ onFiltered }) {
  const { whatsApps } = useContext(WhatsAppsContext);
  const [selecteds, setSelecteds] = useState([]);

  // Só o que a tela usa. O objeto do contexto carrega o token e a sessão da
  // conexão, e nada disso tem por que circular por um seletor.
  const conexoes = (whatsApps || []).map((w) => ({ id: w.id, name: w.name }));

  const onChange = (value) => {
    setSelecteds(value);
    onFiltered(value);
  };

  return (
    <Box style={{ padding: "0px 10px 10px" }}>
      <Autocomplete
        multiple
        size="small"
        options={conexoes}
        value={selecteds}
        onChange={(e, v) => onChange(v)}
        getOptionLabel={(option) => option.name}
        getOptionSelected={(option, value) => option?.id === value?.id}
        renderTags={(value, getTagProps) =>
          value.map((option, index) => (
            <Chip
              variant="outlined"
              style={{
                backgroundColor: tagTones("#BFBFBF").background,
                color: tagTones("#BFBFBF").text,
                borderColor: tagTones("#BFBFBF").border,
              }}
              label={option.name}
              {...getTagProps({ index })}
              size="small"
            />
          ))
        }
        renderInput={(params) => (
          <TextField
            {...params}
            variant="outlined"
            placeholder={i18n.t("tickets.filters.connection")}
          />
        )}
      />
    </Box>
  );
}
