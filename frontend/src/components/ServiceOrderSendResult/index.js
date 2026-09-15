import React, { useContext } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogContentText from "@material-ui/core/DialogContentText";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import copiarTexto from "../../helpers/copiarTexto";
import ServiceOrderTemplateCreate from "../ServiceOrderTemplateCreate";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  link: {
    marginTop: theme.spacing(1),
  },
  dica: {
    marginTop: theme.spacing(1),
    color: theme.palette.tintaSuave,
  },
}));

/**
 * O que fazer quando a O.S. NÃO saiu pelo WhatsApp.
 *
 * ## Por que um diálogo, e não um toast
 *
 * O motivo mais comum não é defeito: **o cliente não escreveu nas últimas 24
 * horas**, e fora dessa janela a Meta só entrega template. Medido na produção em
 * 2026-09-10, nas 15 O.S. da Leo Cell, a janela estava fechada em 13 no instante
 * em que a O.S. foi criada — o balcão atende quem entrou na loja, não quem
 * acabou de mandar mensagem.
 *
 * Nesses casos o próximo passo de quem clicou é **copiar o link público da
 * O.S.** e mandar por onde der. Um toast de dois segundos com uma URL longa
 * dentro não permite copiar nada, e foi por um caminho parecido que a chave
 * `ERR_SERVICE_ORDER_NO_TICKET_TO_SEND` ficou dois meses aparecendo crua na
 * tela.
 *
 * O componente é o mesmo para os dois botões de enviar (o do modal e o ícone da
 * lista): duas versões divergiriam justamente na frase, e o atendente veria
 * explicações diferentes para a mesma coisa.
 */
const ServiceOrderSendResult = ({ resultado, onClose }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const aberto = !!resultado && resultado.ok === false;
  const link = resultado?.link;

  /*
   * A oferta de criar o template aparece só no motivo em que ela resolve — a
   * janela fechada sem template configurado — e só para admin, porque criar um
   * template cria um artefato na conta da Meta da loja e mexe na configuração da
   * empresa. Mesma régua dos Avisos e da logo.
   *
   * Nos outros motivos ela seria ruído: telefone pela metade não se conserta com
   * um template, e `template_em_analise` quer dizer que já existe um — na fila
   * da Meta, esperando. Criar de novo com o mesmo nome falha.
   *
   * `template_reprovado` é o caso em que criar OUTRO é justamente o próximo
   * passo, então a oferta volta.
   */
  const podeCriarTemplate =
    ["janela_fechada", "template_reprovado"].includes(resultado?.motivo) &&
    user?.profile === "admin";

  const copiar = async () => {
    const deuCerto = await copiarTexto(link);
    if (deuCerto) {
      toast.success("Link copiado.");
      return;
    }
    // `navigator.clipboard` não existe em contexto inseguro; falhar calado faria
    // a pessoa colar o valor anterior sem perceber.
    window.prompt("Copie o link:", link);
  };

  return (
    <Dialog open={aberto} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>A O.S. não foi enviada pelo WhatsApp</DialogTitle>

      <DialogContent dividers>
        <DialogContentText variant="body2">
          {resultado?.mensagem}
        </DialogContentText>

        {link && (
          <>
            <TextField
              className={classes.link}
              value={link}
              variant="outlined"
              margin="dense"
              fullWidth
              label="Link de acompanhamento"
              InputProps={{ readOnly: true }}
              onFocus={(e) => e.target.select()}
            />
            <Typography variant="caption" className={classes.dica}>
              O cliente acompanha a situação, o orçamento e o prazo por este
              link — e aprova ou reprova o orçamento nele.
            </Typography>
          </>
        )}

        {podeCriarTemplate && <ServiceOrderTemplateCreate />}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose}>Fechar</Button>
        {link && (
          <>
            <Button
              color="primary"
              onClick={() => window.open(link, "_blank", "noopener")}
            >
              Abrir
            </Button>
            <Button color="primary" variant="contained" onClick={copiar}>
              Copiar link
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderSendResult;
