import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Divider from "@material-ui/core/Divider";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import Switch from "@material-ui/core/Switch";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import CheckOutlinedIcon from "@material-ui/icons/CheckOutlined";
import CloseOutlinedIcon from "@material-ui/icons/CloseOutlined";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";
import {
  RESULTADOS,
  RESULTADO_PADRAO,
  ajudaDoResultado,
} from "../../helpers/resultadoDoMotivo";

const CHAVE_DA_EXIGENCIA = "closeReasonRequired";

const useStyles = makeStyles((theme) => ({
  raiz: {
    width: "100%",
  },
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  aviso: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(0.5),
    marginBottom: theme.spacing(2),
  },
  linhaDeCadastro: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    marginBottom: theme.spacing(2),
  },
  divisor: {
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  inativa: {
    opacity: 0.55,
  },
  vazio: {
    padding: theme.spacing(3),
    textAlign: "center",
    fontSize: "0.875rem",
    color: theme.palette.tintaSuave,
  },
}));

/**
 * A lista de motivos de finalização da empresa, e o interruptor que a torna
 * obrigatória.
 *
 * As duas coisas moram na mesma tela de propósito: a exigência não faz sentido
 * sem a lista, e uma lista que ninguém é obrigado a usar volta vazia no
 * relatório. Separá-las faria o admin ligar o interruptor num lugar e descobrir
 * noutro que ele não tinha efeito.
 */
const CloseReasonsManager = () => {
  const classes = useStyles();

  const [reasons, setReasons] = useState([]);
  const [exigir, setExigir] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [novo, setNovo] = useState("");
  const [emEdicao, setEmEdicao] = useState(null);
  const [nomeEditado, setNomeEditado] = useState("");

  const carregar = async () => {
    setCarregando(true);
    try {
      const [lista, settings] = await Promise.all([
        api.get("/ticket-close-reasons", { params: { all: true } }),
        api.get("/settings"),
      ]);
      setReasons(lista.data.reasons || []);

      // Ausente = ligado. Perguntar nasce ligado, e o interruptor desliga o
      // modal inteiro — perguntar e exigir são a mesma decisão de propósito:
      // motivo opcional na prática vira motivo vazio, e vazio não responde
      // nada no relatório, que é a única razão de a pergunta existir.
      const setting = (settings.data || []).find(
        (s) => s.key === CHAVE_DA_EXIGENCIA
      );
      setExigir(setting?.value !== "disabled");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExigir = async (marcado) => {
    setExigir(marcado);
    try {
      await api.put(`/settings/${CHAVE_DA_EXIGENCIA}`, {
        value: marcado ? "enabled" : "disabled",
      });
    } catch (err) {
      // Volta ao valor anterior: interruptor que fica ligado na tela e
      // desligado no banco é pior do que interruptor que não mexe.
      setExigir(!marcado);
      toastError(err);
    }
  };

  const handleAdicionar = async () => {
    const nome = novo.trim();
    if (!nome) return;

    setSalvando(true);
    try {
      await api.post("/ticket-close-reasons", { name: nome });
      setNovo("");
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const handleSugestoes = async () => {
    setSalvando(true);
    try {
      const { data } = await api.post("/ticket-close-reasons/seed");
      // Diz o que aconteceu de verdade: "pronto!" depois de não criar nada,
      // porque a lista já tinha tudo, deixaria o admin procurando o que mudou.
      toast.success(
        data.criados.length
          ? `${data.criados.length} motivo(s) criado(s).` +
              (data.pulados.length
                ? ` ${data.pulados.length} já existiam e foram mantidos.`
                : "")
          : "Todos os motivos sugeridos já estavam cadastrados."
      );
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const handleAtivo = async (reason, ativo) => {
    try {
      await api.put(`/ticket-close-reasons/${reason.id}`, { active: ativo });
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  /**
   * Marcar o desfecho NÃO reescreve o passado: os atendimentos já fechados
   * continuam vinculados a este motivo, e é justamente por isso que a mudança
   * vale para trás no relatório — corrigir uma classificação errada conserta a
   * taxa histórica em vez de deixar dois períodos medidos com réguas
   * diferentes.
   */
  const handleResultado = async (reason, outcome) => {
    try {
      await api.put(`/ticket-close-reasons/${reason.id}`, { outcome });
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const handleRenomear = async (reason) => {
    const nome = nomeEditado.trim();
    if (!nome || nome === reason.name) {
      setEmEdicao(null);
      return;
    }

    try {
      await api.put(`/ticket-close-reasons/${reason.id}`, { name: nome });
      setEmEdicao(null);
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const ativos = reasons.filter((reason) => reason.active);
  const classificados = reasons.filter(
    (reason) => reason.outcome && reason.outcome !== RESULTADO_PADRAO
  );

  return (
    <div className={classes.raiz}>
      <Typography className={classes.legenda}>
        Ao finalizar um atendimento o atendente escolhe um destes motivos e pode
        escrever uma observação. É por essa lista que o relatório soma: texto
        livre não agrupa, e vinte jeitos de escrever "resolvido" não viram
        número nenhum.
      </Typography>

      <FormControlLabel
        control={
          <Switch
            color="primary"
            checked={exigir}
            disabled={carregando}
            onChange={(e) => handleExigir(e.target.checked)}
          />
        }
        label="Perguntar o motivo ao finalizar"
      />

      <Typography className={classes.aviso}>
        {exigir
          ? ativos.length
            ? "Ao finalizar, o atendente escolhe um motivo desta lista — sem escolher, o botão fica bloqueado."
            : "Enquanto não houver um motivo ativo, nada é perguntado e o atendimento é finalizado direto — ninguém fica com a fila travada por uma lista que ainda não existe."
          : "Desligado, o atendimento é finalizado direto: nenhuma pergunta, nenhum clique a mais."}
      </Typography>

      <Divider className={classes.divisor} />

      <div className={classes.linhaDeCadastro}>
        <TextField
          fullWidth
          size="small"
          variant="outlined"
          label="Novo motivo"
          placeholder="Ex.: Aparelho retirado"
          value={novo}
          onChange={(e) => setNovo(e.target.value)}
          onKeyPress={(e) => {
            if (e.key === "Enter") handleAdicionar();
          }}
          InputLabelProps={{ shrink: true }}
        />
        <ButtonWithSpinner
          loading={salvando}
          variant="contained"
          color="primary"
          onClick={handleAdicionar}
          disabled={!novo.trim()}
        >
          Adicionar
        </ButtonWithSpinner>
      </div>

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Motivo</TableCell>
            <TableCell align="center">Resultado</TableCell>
            <TableCell align="center">Aparece no modal</TableCell>
            <TableCell align="center">Renomear</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {reasons.map((reason) => (
            <TableRow
              key={reason.id}
              className={reason.active ? undefined : classes.inativa}
            >
              <TableCell>
                {emEdicao === reason.id ? (
                  <TextField
                    autoFocus
                    fullWidth
                    size="small"
                    variant="outlined"
                    value={nomeEditado}
                    onChange={(e) => setNomeEditado(e.target.value)}
                    onKeyPress={(e) => {
                      if (e.key === "Enter") handleRenomear(reason);
                    }}
                  />
                ) : (
                  reason.name
                )}
              </TableCell>
              <TableCell align="center">
                {/* É esta marcação que transforma a lista de motivos numa TAXA
                    de fechamento por origem do lead. Sem ela o relatório mostra
                    a repartição e para por aí: a lista é livre por empresa, e o
                    CRM não tem como adivinhar qual desfecho é o bom. */}
                <Tooltip title={ajudaDoResultado(reason.outcome)}>
                  <Select
                    value={reason.outcome || RESULTADO_PADRAO}
                    onChange={(e) => handleResultado(reason, e.target.value)}
                    variant="outlined"
                    margin="dense"
                    inputProps={{
                      "aria-label": `Resultado de ${reason.name}`,
                    }}
                  >
                    {RESULTADOS.map((r) => (
                      <MenuItem key={r.valor} value={r.valor}>
                        {r.rotulo}
                      </MenuItem>
                    ))}
                  </Select>
                </Tooltip>
              </TableCell>
              <TableCell align="center">
                {/* Desativar é o mais perto de apagar que existe aqui, e é de
                    propósito: o motivo continua explicando os atendimentos que
                    já foram fechados por ele, inclusive no filtro do
                    relatório. */}
                <Tooltip
                  title={
                    reason.active
                      ? "Tirar da lista de finalização (o histórico não muda)"
                      : "Voltar a oferecer este motivo"
                  }
                >
                  <span>
                    <Switch
                      color="primary"
                      size="small"
                      checked={reason.active}
                      onChange={(e) => handleAtivo(reason, e.target.checked)}
                      inputProps={{ "aria-label": `Ativar ${reason.name}` }}
                    />
                  </span>
                </Tooltip>
              </TableCell>
              <TableCell align="center">
                {emEdicao === reason.id ? (
                  <>
                    <Tooltip title="Salvar">
                      <IconButton
                        size="small"
                        aria-label="Salvar nome"
                        onClick={() => handleRenomear(reason)}
                      >
                        <CheckOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Cancelar">
                      <IconButton
                        size="small"
                        aria-label="Cancelar edição"
                        onClick={() => setEmEdicao(null)}
                      >
                        <CloseOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </>
                ) : (
                  <Tooltip title="Renomear">
                    <IconButton
                      size="small"
                      aria-label={`Renomear ${reason.name}`}
                      onClick={() => {
                        setEmEdicao(reason.id);
                        setNomeEditado(reason.name);
                      }}
                    >
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </TableCell>
            </TableRow>
          ))}

          {!carregando && reasons.length === 0 && (
            <TableRow>
              <TableCell colSpan={4} className={classes.vazio}>
                <div style={{ marginBottom: 12 }}>
                  Nenhum motivo cadastrado. Comece pelos mais comuns e ajuste
                  depois ao vocabulário da operação.
                </div>
                <Button
                  variant="outlined"
                  color="primary"
                  onClick={handleSugestoes}
                  disabled={salvando}
                >
                  Usar motivos sugeridos
                </Button>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {/* Sem nenhum motivo classificado o relatório não consegue calcular taxa
          nenhuma — e um 0% ali se leria como fracasso, não como configuração
          pendente. O aviso some sozinho assim que o primeiro for marcado. */}
      {!carregando && reasons.length > 0 && classificados.length === 0 && (
        <Typography className={classes.aviso} style={{ marginTop: 16 }}>
          Nenhum motivo está marcado como <b>Ganho</b> ou <b>Perda</b>. Enquanto
          isso, os Relatórios mostram quantos leads vieram de cada anúncio, mas
          não conseguem dizer quantos <b>fecharam</b> — que é o número que
          compara Meta com Google. Marque ao menos o motivo que representa a
          venda concluída.
        </Typography>
      )}

      {/* Renomear NÃO reescreve o passado: o atendimento guarda o nome copiado
          no instante do fechamento. O relatório, esse, agrupa pelo vínculo,
          então corrigir uma digitação junta as duas grafias numa barra só. */}
      <Typography className={classes.aviso} style={{ marginTop: 16 }}>
        Renomear um motivo corrige o nome no relatório e junta o histórico dele
        na mesma linha. Os atendimentos já finalizados continuam mostrando o
        nome que tinham na hora do fechamento.
      </Typography>

      <Typography className={classes.aviso}>
        O <b>Resultado</b> é o que permite cruzar o motivo com a origem do lead:
        é dele que sai a taxa de fechamento por anúncio, nos Relatórios. Use{" "}
        <b>Não conta</b> para o que nunca foi oportunidade de venda — garantia,
        pós-venda, contato duplicado. Esses ficam fora da conta em vez de
        entrarem como perda, senão a taxa de uma campanha boa afundaria por
        causa de atendimentos que nunca foram lead.
      </Typography>
    </div>
  );
};

export default CloseReasonsManager;
