import React, { useState } from "react";
import { makeStyles } from "@material-ui/core/styles";
import { Button, Divider, IconButton, Tooltip } from "@material-ui/core";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";
import { toast } from "react-toastify";

import UserAvatar from "../UserAvatar";

/**
 * O contato que alguém compartilhou pelo WhatsApp, desenhado como card.
 *
 * Antes disto a conversa mostrava o JSON cru da Cloud API — chaves, base64 do
 * vCard e tudo. Quem lê o payload é `helpers/contatoCompartilhado`; aqui só o
 * desenho.
 *
 * ## Quantos aparecem de uma vez
 *
 * Três mensagens em produção trazem **257 contatos numa mensagem só** (medido
 * em 2026-08-28). Desenhar os 257 dentro de um balão é uma parede que empurra
 * a conversa inteira para fora da tela, então o card mostra os primeiros e
 * deixa o resto atrás de um botão. **Nada é escondido para sempre** — a
 * contagem está à vista e o botão diz quantos faltam.
 */

const MOSTRADOS_DE_INICIO = 3;

const useStyles = makeStyles((theme) => ({
  cartao: {
    minWidth: 240,
    maxWidth: 320,
    // Fio em vez de fundo sólido: o card mora DENTRO do balão, que já tem cor
    // própria e é diferente nos dois lados da conversa. Um fundo fixo brigaria
    // com um dos dois.
    border: `1px solid ${theme.palette.bordaSuave}`,
    borderRadius: 8,
    padding: "8px 10px",
    marginBottom: 4,
  },

  linhaDoContato: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "4px 0",
  },

  identidade: {
    minWidth: 0,
    flex: 1,
  },

  nome: {
    fontWeight: 600,
    color: theme.palette.tinta,
    fontSize: 14,
    // O nome vem do aparelho de outra pessoa e pode ser longo; sem isto ele
    // estica o balão e empurra a hora para fora.
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },

  organizacao: {
    color: theme.palette.tintaSuave,
    fontSize: 12,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },

  telefone: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    color: theme.palette.tintaSuave,
    fontSize: 13,
  },

  numero: {
    // O número é para ser lido dígito a dígito e ditado em voz alta.
    fontVariantNumeric: "tabular-nums",
  },

  tipo: {
    color: theme.palette.tintaFraca,
    fontSize: 11,
  },

  copiar: {
    padding: 2,
    color: theme.palette.tintaFraca,
  },

  maisContatos: {
    marginTop: 4,
    fontSize: 12,
  },

  separador: {
    margin: "6px 0",
  },
}));

/**
 * Copiar sem depender do `navigator.clipboard`, que **não existe em contexto
 * inseguro** — e a segunda VPS já serviu o painel por http. Falhar calado faria
 * o atendente colar o número anterior sem perceber.
 */
const copiarTexto = async (texto) => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch (e) {
    // cai no caminho antigo abaixo
  }

  try {
    const campo = document.createElement("textarea");
    campo.value = texto;
    campo.setAttribute("readonly", "");
    campo.style.position = "absolute";
    campo.style.left = "-9999px";
    document.body.appendChild(campo);
    campo.select();
    const deuCerto = document.execCommand("copy");
    document.body.removeChild(campo);
    return deuCerto;
  } catch (e) {
    return false;
  }
};

const Telefone = ({ telefone }) => {
  const classes = useStyles();

  const copiar = async () => {
    // O `waId` é só dígitos; é ele que se cola numa busca ou num discador. O
    // formatado tem espaços e hífens que a maioria dos campos recusa.
    const paraCopiar = telefone.waId || telefone.numero;

    if (await copiarTexto(paraCopiar)) {
      toast.success("Número copiado");
    } else {
      toast.error("Não consegui copiar o número");
    }
  };

  return (
    <div className={classes.telefone}>
      <span className={classes.numero}>{telefone.numero}</span>
      {telefone.tipo && <span className={classes.tipo}>{telefone.tipo}</span>}
      <Tooltip title="Copiar número">
        <IconButton
          size="small"
          className={classes.copiar}
          aria-label={`Copiar o número ${telefone.numero}`}
          onClick={copiar}
        >
          <FileCopyOutlinedIcon style={{ fontSize: 14 }} />
        </IconButton>
      </Tooltip>
    </div>
  );
};

const SharedContactCard = ({ contatos }) => {
  const classes = useStyles();
  const [mostrarTodos, setMostrarTodos] = useState(false);

  if (!contatos || !contatos.length) return null;

  const visiveis = mostrarTodos
    ? contatos
    : contatos.slice(0, MOSTRADOS_DE_INICIO);

  const escondidos = contatos.length - visiveis.length;

  return (
    <div className={classes.cartao}>
      {visiveis.map((contato, i) => (
        <React.Fragment key={`${contato.nome}-${i}`}>
          {i > 0 && <Divider className={classes.separador} />}
          <div className={classes.linhaDoContato}>
            {/*
              O MESMO avatar do atendente: iniciais, cor derivada e contraste
              já calculado nos dois modos. Uma segunda paleta aqui
              envelheceria separado da do resto do sistema.

              A semente é o `wa_id` quando existe — o nome de um contato
              compartilhado muda conforme quem o salvou, e a cor não deve
              mudar junto.
            */}
            <UserAvatar
              user={{
                id: contato.telefones[0]?.waId || null,
                name: contato.nome,
              }}
              size={34}
            />
            <div className={classes.identidade}>
              <div className={classes.nome} title={contato.nome}>
                {contato.nome}
              </div>
              {contato.organizacao && (
                <div
                  className={classes.organizacao}
                  title={contato.organizacao}
                >
                  {contato.organizacao}
                </div>
              )}
              {contato.telefones.map((telefone) => (
                <Telefone
                  key={telefone.waId || telefone.numero}
                  telefone={telefone}
                />
              ))}
            </div>
          </div>
        </React.Fragment>
      ))}

      {escondidos > 0 && (
        <Button
          fullWidth
          size="small"
          color="primary"
          className={classes.maisContatos}
          onClick={() => setMostrarTodos(true)}
        >
          {`Ver os outros ${escondidos}`}
        </Button>
      )}
    </div>
  );
};

export default SharedContactCard;
