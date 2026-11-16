import React, { useEffect, useState } from "react";

import Autocomplete from "@material-ui/lab/Autocomplete";
import TextField from "@material-ui/core/TextField";

import api from "../../services/api";
import { enderecoDoContato } from "../../helpers/aparelhosUsados";

/**
 * Busca um contato do CRM para preencher vendedor/comprador. Opcional: quem
 * vende um aparelho no balcão nem sempre é contato. Mesma régua do botão
 * Novo — a busca começa com 3 letras.
 */
const ContatoPicker = ({ label, onPick }) => {
  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState([]);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    if (busca.trim().length < 3) {
      setOpcoes([]);
      return undefined;
    }
    let ativo = true;
    const t = setTimeout(async () => {
      setCarregando(true);
      try {
        const { data } = await api.get("contacts", { params: { searchParam: busca } });
        if (ativo) setOpcoes((data.contacts || []).filter((c) => !c.isGroup));
      } catch {
        if (ativo) setOpcoes([]);
      } finally {
        if (ativo) setCarregando(false);
      }
    }, 400);
    return () => {
      ativo = false;
      clearTimeout(t);
    };
  }, [busca]);

  return (
    <Autocomplete
      options={opcoes}
      loading={carregando}
      filterOptions={(x) => x}
      getOptionLabel={(c) => (c.name ? `${c.name} · ${c.number}` : c.number || "")}
      onInputChange={(e, valor, motivo) => {
        if (motivo === "input") setBusca(valor);
      }}
      onChange={(e, c) => onPick(c ? { ...c, enderecoTexto: enderecoDoContato(c) } : null)}
      noOptionsText={busca.trim().length < 3 ? "Digite 3 letras" : "Nenhum contato"}
      renderInput={(params) => (
        <TextField {...params} label={label} variant="outlined" margin="dense" size="small" />
      )}
    />
  );
};

export default ContatoPicker;
