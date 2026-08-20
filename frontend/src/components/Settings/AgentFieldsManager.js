import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

const useStyles = makeStyles((theme) => ({
  raiz: { width: "100%" },
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  linhaDeCadastro: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    marginBottom: theme.spacing(2),
  },
  fichas: {
    display: "flex",
    flexWrap: "wrap",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  vazio: {
    padding: theme.spacing(3),
    textAlign: "center",
    color: theme.palette.tintaSuave,
    fontSize: "0.875rem",
  },
}));

/**
 * Os campos da FICHA do cliente — a segunda memória, dividida com o agente de IA.
 *
 * A lista é por empresa porque o vocabulário muda com o ramo: uma assistência
 * guarda "Aparelho/modelo", uma distribuidora guarda "CNPJ". Ela também é o
 * limite do que o agente pode gravar — sem lista fechada, o modelo inventa meia
 * dúzia de nomes para a mesma coisa ("endereço", "endereco de entrega", "onde
 * mora") e a ficha vira algo que ninguém consegue ler.
 */
const AgentFieldsManager = () => {
  const classes = useStyles();

  const [lista, setLista] = useState([]);
  const [sugeridos, setSugeridos] = useState([]);
  const [novo, setNovo] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/agent-fields/list");
        setLista(data.lista || []);
        setSugeridos(data.sugeridos || []);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    })();
  }, []);

  const gravar = async (nova) => {
    setSalvando(true);
    try {
      const { data } = await api.put("/agent-fields/list", { lista: nova });
      setLista(data.lista || []);
      toast.success("Campos da ficha atualizados");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const acrescentar = () => {
    const nome = novo.trim();
    if (!nome) return;
    const repetido = lista.some(
      (c) => c.trim().toLowerCase() === nome.toLowerCase()
    );
    if (repetido) {
      toast.error("Já existe um campo com esse nome");
      return;
    }
    setNovo("");
    gravar([...lista, nome]);
  };

  return (
    <div className={classes.raiz}>
      <Typography className={classes.legenda}>
        A ficha aparece no atendimento, na gaveta do contato. O agente de IA lê
        estes campos e pode preencher os que estiverem vazios; o que a equipe
        salvar por lá fica <b>fixado</b> e o agente não altera mais. Tirar um
        campo daqui não apaga o que já foi preenchido nos contatos.
      </Typography>

      <div className={classes.linhaDeCadastro}>
        <TextField
          label="Novo campo"
          value={novo}
          onChange={(e) => setNovo(e.target.value)}
          onKeyPress={(e) => e.key === "Enter" && acrescentar()}
          variant="outlined"
          size="small"
          placeholder="Ex.: Placa do veículo"
        />
        <ButtonWithSpinner
          variant="contained"
          color="primary"
          loading={salvando}
          onClick={acrescentar}
        >
          Adicionar
        </ButtonWithSpinner>
      </div>

      {!carregando && lista.length === 0 && (
        <div className={classes.vazio}>
          Nenhum campo cadastrado — o agente de IA não vai gravar nada na ficha.
          <br />
          <Button
            color="primary"
            variant="outlined"
            style={{ marginTop: 12 }}
            onClick={() => gravar(sugeridos)}
          >
            Usar campos sugeridos
          </Button>
        </div>
      )}

      <div className={classes.fichas}>
        {lista.map((campo) => (
          <Chip
            key={campo}
            label={campo}
            onDelete={() => gravar(lista.filter((c) => c !== campo))}
            disabled={salvando}
          />
        ))}
      </div>
    </div>
  );
};

export default AgentFieldsManager;
