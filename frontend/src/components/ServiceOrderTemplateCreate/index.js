import React, { useEffect, useMemo, useState } from "react";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  bloco: {
    marginTop: theme.spacing(2),
    paddingTop: theme.spacing(2),
    borderTop: `1px solid ${theme.palette.borda}`,
  },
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
  criado: {
    marginTop: theme.spacing(1),
    color: theme.palette.tintaSuave,
    display: "block",
  },
}));

/** Os `{{n}}` do corpo, na ordem — espelho de `helpers/templateDaOs`. */
const posicoesDoCorpo = (corpo) => {
  const achados = String(corpo || "").match(/\{\{\s*\d+\s*\}\}/g) || [];
  const numeros = achados
    .map((m) => parseInt(m.replace(/\D/g, ""), 10))
    .filter((n) => Number.isFinite(n));
  return [...new Set(numeros)].sort((a, b) => a - b);
};

/**
 * Criar, ali mesmo, o template que leva o PDF da O.S.
 *
 * ## Por que dentro do diálogo de envio
 *
 * É o único passo entre a loja e conseguir mandar a O.S. para quem não escreveu
 * nas últimas 24h — e a pessoa descobre isso exatamente aqui, no momento em que
 * clicou em enviar e não deu. Mandá-la ao Gerenciador da Meta entender
 * `header_handle`, categoria e exemplo de variável, no meio do balcão, é mandá-la
 * desistir.
 *
 * ## Nasce preenchido, de propósito
 *
 * Nome, texto e as duas variáveis vêm prontos do servidor (`padroes`). Um
 * formulário em branco pedindo "o texto do template" é um formulário que ninguém
 * completa — e o texto padrão já é o que a maioria quer dizer.
 */
const ServiceOrderTemplateCreate = ({ onCriado, whatsappId, abertoDeInicio }) => {
  const classes = useStyles();

  // `abertoDeInicio`: na tela de Templates a pessoa já pediu o formulário — o
  // botão "Criar o template da O.S." ali seria um segundo clique para nada.
  const [abriu, setAbriu] = useState(Boolean(abertoDeInicio));
  const [carregando, setCarregando] = useState(false);
  const [criando, setCriando] = useState(false);
  const [criado, setCriado] = useState(null);

  const [nome, setNome] = useState("");
  const [corpo, setCorpo] = useState("");
  const [variaveis, setVariaveis] = useState([]);
  const [nomesDeVariavel, setNomesDeVariavel] = useState([]);

  // Os padrões vêm do servidor para não existirem em dois lugares: o texto que a
  // tela sugere é o MESMO que o backend usa quando ninguém manda nada.
  useEffect(() => {
    if (!abriu || nome) return;

    setCarregando(true);
    api
      .get("/service-orders/template")
      .then(({ data }) => {
        setNome(data.padroes?.nome || "");
        setCorpo(data.padroes?.corpo || "");
        setVariaveis(data.padroes?.variaveis || []);
        setNomesDeVariavel(data.variables || []);
      })
      .catch(toastError)
      .finally(() => setCarregando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abriu]);

  const posicoes = useMemo(() => posicoesDoCorpo(corpo), [corpo]);

  /*
   * O número de campos de variável segue o TEXTO, não o contrário.
   *
   * Quem apaga um `{{2}}` da frase espera que a segunda linha suma; deixá-la ali
   * faria o servidor recusar com "o texto usa 1 e você mapeou 2", o que é
   * verdade e não é o que a pessoa quis dizer.
   */
  const mapeadas = posicoes.map(
    (_, i) => variaveis[i] || nomesDeVariavel[0] || ""
  );

  const trocar = (indice, valor) => {
    const lista = [...mapeadas];
    lista[indice] = valor;
    setVariaveis(lista);
  };

  const criar = async () => {
    setCriando(true);
    try {
      const { data } = await api.post("/service-orders/template/create", {
        nome,
        corpo,
        variaveis: mapeadas,
        // Sem conexão escolhida o servidor usa a oficial mais recente. Na tela
        // de Templates vale a do seletor: a Ritech tem duas WABAs.
        ...(whatsappId ? { whatsappId } : {}),
      });
      setCriado(data);
      toast.success(`Template "${data.nome}" enviado para aprovação da Meta.`);
      if (onCriado) onCriado(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCriando(false);
    }
  };

  if (criado) {
    return (
      <div className={classes.bloco}>
        <Typography variant="body2">
          Template <strong>{criado.nome}</strong> criado e enviado para a Meta.
        </Typography>
        <Typography variant="caption" className={classes.criado}>
          A Meta revisa antes de liberar — costuma levar alguns minutos, e ela
          pode reprovar. Enquanto estiver em análise, a O.S. continua saindo pelo
          link. Assim que aprovar, ela passa a ir por WhatsApp sozinha: já deixei
          a configuração apontando para ele.
        </Typography>
      </div>
    );
  }

  if (!abriu) {
    return (
      <div className={classes.bloco}>
        <Typography variant="caption" className={classes.explicacao}>
          Para a O.S. sair por WhatsApp mesmo fora das 24 horas, a Meta exige um
          modelo de mensagem aprovado com anexo. Dá para criar agora, daqui.
        </Typography>
        <Button color="primary" variant="outlined" onClick={() => setAbriu(true)}>
          Criar o template da O.S.
        </Button>
      </div>
    );
  }

  return (
    <div className={classes.bloco}>
      {carregando ? (
        <div style={{ textAlign: "center", padding: 16 }}>
          <CircularProgress size={22} />
        </div>
      ) : (
        <>
          <TextField
            label="Nome do template"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            helperText="A Meta só aceita minúsculas, números e sublinhado — o resto é ajustado ao salvar."
          />

          <TextField
            label="Texto da mensagem"
            value={corpo}
            onChange={(e) => setCorpo(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            multiline
            minRows={3}
            helperText={`Use {{1}}, {{2}}… onde entram os dados. O PDF vai anexado. ${corpo.length}/1024`}
          />

          {posicoes.map((posicao, indice) => (
            // eslint-disable-next-line react/no-array-index-key
            <div className={classes.linhaVariavel} key={posicao}>
              <span className={classes.posicao}>{`{{${posicao}}}`}</span>
              <TextField
                select
                value={mapeadas[indice] || ""}
                onChange={(e) => trocar(indice, e.target.value)}
                variant="outlined"
                margin="dense"
                style={{ flex: 1 }}
              >
                {nomesDeVariavel.map((v) => (
                  <MenuItem key={v} value={v}>
                    {v}
                  </MenuItem>
                ))}
              </TextField>
            </div>
          ))}

          <Typography variant="caption" className={classes.explicacao}>
            O modelo é criado como <strong>utilidade</strong> (é um documento que o
            cliente está esperando, não propaganda) e vai para a revisão da Meta
            com um PDF de <strong>exemplo</strong> — nenhum dado de cliente sai
            daqui.
          </Typography>

          <Button
            color="primary"
            variant="contained"
            onClick={criar}
            disabled={criando || !nome || !corpo}
            startIcon={criando ? <CircularProgress size={16} /> : null}
          >
            {criando ? "Criando..." : "Criar e enviar para aprovação"}
          </Button>
        </>
      )}
    </div>
  );
};

export default ServiceOrderTemplateCreate;
