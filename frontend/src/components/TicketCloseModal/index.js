import React, { useEffect, useRef, useState } from "react";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import MenuItem from "@material-ui/core/MenuItem";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import ButtonWithSpinner from "../ButtonWithSpinner";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  campo: {
    marginTop: theme.spacing(1),
  },
  aviso: {
    fontSize: "0.8125rem",
    lineHeight: 1.45,
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(1),
  },
}));

/**
 * Pergunta POR QUE o atendimento está sendo finalizado — quando há o que
 * perguntar.
 *
 * Ele só coleta: quem chama é que manda o `PUT /tickets/:id`, porque os dois
 * botões de finalizar montam corpos diferentes (o do card leva a fila, o do
 * cabeçalho zera a integração). Um modal que fizesse a requisição sozinho
 * obrigaria a unificar aqueles dois corpos, e a diferença entre eles é real.
 *
 * ## Quem não usa motivo não vê modal nenhum (2026-08-20)
 *
 * Antes ele abria SEMPRE. Numa empresa sem motivo cadastrado isso era um
 * diálogo com o seletor desabilitado, um aviso dizendo que não havia lista e um
 * clique a mais em toda finalização. Medido na produção: **15 das 19 empresas
 * ativas não têm um único motivo cadastrado**, e três já haviam desligado o
 * interruptor tentando se livrar do modal. A FortMaxx cadastrou os seis motivos
 * sugeridos às 12:47:42 e **desligou o interruptor 32 segundos depois** — e o
 * modal continuou aparecendo, porque desligar só tornava a escolha opcional.
 *
 * Hoje **perguntar e exigir são a mesma decisão**, e ela é do servidor
 * (`required` de `GET /ticket-close-reasons`): interruptor ligado **e** ao
 * menos um motivo ativo. Não é economia de campo — é que o estado do meio
 * ("pergunta, mas pode deixar em branco") produz motivo vazio, e motivo vazio
 * não responde nada no relatório, que é a única razão de a pergunta existir.
 * Quem não quer a pergunta desliga; quem quer o dado cadastra a lista.
 *
 * Enquanto a resposta não chega, `perguntar` é `null` e **nada é desenhado** —
 * um diálogo piscando antes de sumir leria como defeito.
 */
const TicketCloseModal = ({ open, onClose, onConfirm, loading, ticketId }) => {
  const classes = useStyles();

  const [reasons, setReasons] = useState([]);
  // null = ainda não se sabe. É o que evita a piscada.
  const [perguntar, setPerguntar] = useState(null);
  const [naoCarregou, setNaoCarregou] = useState(false);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  // Card ainda na raia "Em aberto" com a trava ligada: `{ raia, colunas }`.
  // Enquanto existir, não se finaliza — primeiro o card vai para uma coluna.
  const [raia, setRaia] = useState(null);
  const [colunaId, setColunaId] = useState("");
  const [movendo, setMovendo] = useState(false);

  // O fechamento direto dispara de dentro de um efeito; sem esta trava, um
  // render a mais mandaria o mesmo PUT duas vezes.
  const jaFinalizou = useRef(false);

  // Finalizar tira o card da lista, e o card leva este componente junto: o
  // `PUT` termina depois que os dois já saíram da tela. Sem esta checagem, o
  // `onClose` de baixo escreveria estado num componente desmontado a cada
  // atendimento finalizado.
  const montado = useRef(true);
  useEffect(() => () => {
    montado.current = false;
  }, []);

  useEffect(() => {
    if (!open) {
      setPerguntar(null);
      jaFinalizou.current = false;
      return undefined;
    }

    // Zera a cada abertura: o motivo é daquele atendimento, e reaproveitar a
    // escolha anterior carimbaria no próximo o motivo do ticket passado.
    setReasonId("");
    setNote("");
    setNaoCarregou(false);
    setRaia(null);
    setColunaId("");

    let vivo = true;
    const carregar = async () => {
      try {
        const { data } = await api.get("/ticket-close-reasons", {
          params: ticketId ? { ticketId } : {},
        });
        if (!vivo) return;
        setRaia(data.raia || null);
        setReasons(data.reasons || []);
        setPerguntar(!!data.required);
      } catch (err) {
        if (!vivo) return;
        // Falhou: PERGUNTA, que é o caminho sem beco. Fechar direto esconderia
        // do atendente que o motivo podia ser obrigatório, e ele levaria a
        // recusa do backend sem ter como escolher nada. Aqui o campo fica
        // vazio, o Finalizar continua liberado, e quem decide é o servidor —
        // ele é o guarda final de qualquer jeito.
        toastError(err);
        setReasons([]);
        setNaoCarregou(true);
        setPerguntar(true);
      }
    };
    carregar();

    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || perguntar !== false || raia || jaFinalizou.current) return;

    jaFinalizou.current = true;
    // `onClose` nos dois desfechos: sem diálogo na tela, deixar `open` em
    // `true` depois de uma falha travaria o botão de finalizar até trocar de
    // ticket — e o erro já apareceu no toast de quem chamou.
    Promise.resolve(onConfirm({ closeReasonId: null, closeNote: null })).finally(
      () => {
        if (montado.current) onClose();
      }
    );
    // `onConfirm`/`onClose` são recriados a cada render de quem chama; incluí-los
    // faria o efeito rodar de novo, e a trava do ref é o que segura isso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, perguntar, raia]);

  // Move o card pelo MESMO caminho do arrastar no Kanban (linha do tempo,
  // automações da coluna). Depois disso a trava some e o fluxo segue: pergunta
  // o motivo, se houver, ou finaliza direto.
  const moverCard = async () => {
    if (!colunaId || !ticketId) return;
    setMovendo(true);
    try {
      await api.put(`/kanban/tickets/${ticketId}/column`, { tagId: colunaId });
      if (montado.current) setRaia(null);
    } catch (err) {
      toastError(err);
    } finally {
      if (montado.current) setMovendo(false);
    }
  };

  // Enquanto a resposta não chega (`null`), e quando não há o que perguntar
  // (`false`), não existe diálogo.
  const aberto = open && perguntar === true && !raia;
  const abertoRaia = open && perguntar !== null && !!raia;
  const faltaEscolher = !naoCarregou && !reasonId;

  if (abertoRaia) {
    return (
      <Dialog
        open
        onClose={onClose}
        maxWidth="xs"
        fullWidth
        aria-labelledby="atualizar-etapa"
      >
        <DialogTitle id="atualizar-etapa">Atualize a etapa no Kanban</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            O card deste atendimento ainda está na coluna{" "}
            <strong>{raia.raia}</strong>. Antes de finalizar, mova-o para a
            etapa em que ele terminou.
          </Typography>
          <TextField
            select
            fullWidth
            size="small"
            variant="outlined"
            label="Mover para a coluna"
            className={classes.campo}
            value={colunaId}
            onChange={(e) => setColunaId(e.target.value)}
            InputLabelProps={{ shrink: true }}
            style={{ marginTop: 16 }}
          >
            {(raia.colunas || []).map((coluna) => (
              <MenuItem key={coluna.id} value={coluna.id}>
                {coluna.name}
              </MenuItem>
            ))}
          </TextField>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} color="default" disabled={movendo}>
            Cancelar
          </Button>
          <ButtonWithSpinner
            loading={movendo}
            variant="contained"
            color="primary"
            onClick={moverCard}
            disabled={!colunaId}
          >
            Mover e continuar
          </ButtonWithSpinner>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={aberto}
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      aria-labelledby="finalizar-atendimento"
    >
      <DialogTitle id="finalizar-atendimento">
        Finalizar atendimento
      </DialogTitle>
      <DialogContent dividers>
        <TextField
          select
          fullWidth
          size="small"
          variant="outlined"
          label="Motivo"
          className={classes.campo}
          value={reasonId}
          onChange={(e) => setReasonId(e.target.value)}
          disabled={naoCarregou}
          required={!naoCarregou}
          InputLabelProps={{ shrink: true }}
          helperText={
            naoCarregou
              ? "Não foi possível carregar a lista."
              : "Escolha o motivo para finalizar."
          }
        >
          {/* Sem opção vazia: o diálogo só existe quando o motivo é
              obrigatório, e um "Sem motivo" na lista seria escolher nada com o
              campo parecendo preenchido. */}
          {reasons.map((reason) => (
            <MenuItem key={reason.id} value={reason.id}>
              {reason.name}
            </MenuItem>
          ))}
        </TextField>

        {naoCarregou && (
          <Typography className={classes.aviso}>
            A lista de motivos não carregou. Você pode finalizar assim mesmo — se
            a empresa exigir motivo, o sistema avisa e você tenta de novo.
          </Typography>
        )}

        <TextField
          fullWidth
          multiline
          rows={3}
          size="small"
          variant="outlined"
          label="Observação"
          placeholder="O que a lista não explica (opcional)"
          className={classes.campo}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          InputLabelProps={{ shrink: true }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="default" disabled={loading}>
          Cancelar
        </Button>
        <ButtonWithSpinner
          loading={loading}
          variant="contained"
          color="primary"
          onClick={() =>
            onConfirm({
              closeReasonId: reasonId || null,
              closeNote: note.trim() || null,
            })
          }
          // Botão travado sem explicação é o pior dos mundos: o `helperText` do
          // campo já diz que o motivo é obrigatório.
          disabled={faltaEscolher}
        >
          Finalizar
        </ButtonWithSpinner>
      </DialogActions>
    </Dialog>
  );
};

export default TicketCloseModal;
