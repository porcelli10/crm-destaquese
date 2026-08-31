import React, { useCallback, useEffect, useState } from "react";

import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import MenuItem from "@material-ui/core/MenuItem";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import TableRowSkeleton from "../TableRowSkeleton";

const useStyles = makeStyles((theme) => ({
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  cartoes: {
    display: "flex",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    marginBottom: theme.spacing(2),
  },
  cartao: {
    background: theme.palette.superficie2,
    borderRadius: 6,
    padding: theme.spacing(1.5, 2),
    minWidth: 120,
  },
  numero: { fontSize: "1.5rem", fontWeight: 700, lineHeight: 1.2 },
  rotulo: { fontSize: "0.75rem", color: theme.palette.tintaSuave },
  filtros: {
    display: "flex",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    marginBottom: theme.spacing(2),
  },
  estreito: { minWidth: 150 },
  canal: { marginRight: 4, marginBottom: 2 },
  rodape: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(2),
    marginTop: theme.spacing(2),
  },
}));

/**
 * As frases dos motivos, e não o código cru.
 *
 * O que faz alguém AGIR é o motivo: "janela_fechada" pede um template,
 * "sem_email" pede cadastro do cliente, "sem_integracao" pede conectar a conta.
 * São ações diferentes atrás do mesmo "não saiu".
 */
const MOTIVO = {
  sem_contato: "sem cliente vinculado",
  sem_numero: "sem número válido",
  sem_email: "contato sem e-mail",
  sem_conexao: "sem conexão de WhatsApp",
  sem_integracao: "conta de e-mail não conectada",
  janela_fechada: "janela de 24h fechada (precisa de template)",
  descadastrado: "descadastrado",
  sem_saldo: "sem saldo de SMS",
  recusado: "recusado",
  erro: "erro",
};

const NOME_DO_CANAL = { email: "E-mail", whatsapp: "WhatsApp", sms: "SMS" };

const dinheiro = (v) =>
  Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

const quando = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString("pt-BR") : "—";
};

/**
 * O que o CRM mandou, e o que falhou.
 *
 * É a face OPERACIONAL da cobrança: a régua e a conta de e-mail são
 * configuração, e uma área de menu chamada "Cobranças" que abrisse só
 * configuração não seria uma área de cobranças.
 */
const HistoricoDeCobrancas = () => {
  const classes = useStyles();

  const [dados, setDados] = useState(null);
  const [origem, setOrigem] = useState("");
  const [entregue, setEntregue] = useState("");
  const [pagina, setPagina] = useState(1);
  const [carregando, setCarregando] = useState(true);

  const buscar = useCallback(async () => {
    setCarregando(true);

    try {
      const { data } = await api.get("/finance/charge-dispatches", {
        params: {
          origem: origem || undefined,
          entregue: entregue || undefined,
          pagina,
        },
      });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [origem, entregue, pagina]);

  useEffect(() => {
    buscar();
  }, [buscar]);

  const disparos = dados?.disparos || [];
  const resumo = dados?.resumo;
  const paginas = Math.ceil((dados?.total || 0) / (dados?.porPagina || 25)) || 1;

  return (
    <Box>
      <Typography className={classes.legenda}>
        Cada linha é uma cobrança que o CRM tentou enviar — pela régua ou pelo
        botão. O resultado é <strong>por canal</strong>: uma cobrança pode ter
        saído por e-mail e falhado no WhatsApp, e é o motivo que diz o que
        fazer.
      </Typography>

      {resumo && (
        <div className={classes.cartoes}>
          <div className={classes.cartao}>
            <div className={classes.numero}>{resumo.total}</div>
            <div className={classes.rotulo}>tentativas</div>
          </div>
          <div className={classes.cartao}>
            <div className={classes.numero}>{resumo.entregues}</div>
            <div className={classes.rotulo}>entregues</div>
          </div>
          <div className={classes.cartao}>
            <div className={classes.numero}>{resumo.falharam}</div>
            <div className={classes.rotulo}>sem entregar</div>
          </div>
        </div>
      )}

      <div className={classes.filtros}>
        <TextField
          select
          size="small"
          variant="outlined"
          label="Origem"
          className={classes.estreito}
          value={origem}
          onChange={(e) => {
            setOrigem(e.target.value);
            setPagina(1);
          }}
        >
          <MenuItem value="">Todas</MenuItem>
          <MenuItem value="regua">Régua automática</MenuItem>
          <MenuItem value="manual">Enviada à mão</MenuItem>
        </TextField>

        <TextField
          select
          size="small"
          variant="outlined"
          label="Resultado"
          className={classes.estreito}
          value={entregue}
          onChange={(e) => {
            setEntregue(e.target.value);
            setPagina(1);
          }}
        >
          <MenuItem value="">Todos</MenuItem>
          <MenuItem value="sim">Entregues</MenuItem>
          <MenuItem value="nao">Sem entregar</MenuItem>
        </TextField>
      </div>

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Quando</TableCell>
            <TableCell>Cliente</TableCell>
            <TableCell>Cobrança</TableCell>
            <TableCell>Origem</TableCell>
            <TableCell>Canais</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {carregando && <TableRowSkeleton columns={5} />}

          {!carregando &&
            disparos.map((d) => (
              <TableRow key={d.id}>
                <TableCell>{quando(d.em)}</TableCell>

                <TableCell>{d.cliente?.nome || "—"}</TableCell>

                <TableCell>
                  {d.lancamento ? (
                    <Tooltip title={d.mensagem || ""}>
                      <span>
                        {dinheiro(d.lancamento.valor)}
                        {d.lancamento.descricao
                          ? ` — ${d.lancamento.descricao}`
                          : ""}
                      </span>
                    </Tooltip>
                  ) : (
                    "—"
                  )}
                </TableCell>

                <TableCell>
                  {d.origem === "regua"
                    ? d.etapa || "Régua"
                    : d.usuario?.nome || "À mão"}
                </TableCell>

                <TableCell>
                  {/*
                    Um chip por canal, verde ou vermelho, com o motivo na dica.
                    Um "falhou" único esconderia que o e-mail saiu e só o
                    WhatsApp foi recusado.
                  */}
                  {Object.entries(d.canais || {}).map(([canal, r]) => (
                    <Tooltip
                      key={canal}
                      title={
                        r?.ok
                          ? "entregue"
                          : r?.detalhe || MOTIVO[r?.motivo] || "falhou"
                      }
                    >
                      <Chip
                        size="small"
                        className={classes.canal}
                        label={NOME_DO_CANAL[canal] || canal}
                        style={
                          r?.ok
                            ? {
                                background: "#E7F5EC",
                                color: "#1A5B33",
                                border: "1px solid #BFE3CC",
                              }
                            : {
                                background: "#FDECEA",
                                color: "#8A1C10",
                                border: "1px solid #F5C6C0",
                              }
                        }
                      />
                    </Tooltip>
                  ))}
                </TableCell>
              </TableRow>
            ))}

          {!carregando && !disparos.length && (
            <TableRow>
              <TableCell colSpan={5}>
                <Typography className={classes.legenda}>
                  Nenhuma cobrança enviada ainda. Elas aparecem aqui assim que a
                  régua disparar, ou quando alguém cobrar pelo botão no Caixa ou
                  na conversa.
                </Typography>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {paginas > 1 && (
        <div className={classes.rodape}>
          <Button
            size="small"
            disabled={pagina <= 1}
            onClick={() => setPagina((p) => p - 1)}
          >
            Anterior
          </Button>
          <Typography className={classes.legenda} style={{ margin: 0 }}>
            página {pagina} de {paginas}
          </Typography>
          <Button
            size="small"
            disabled={pagina >= paginas}
            onClick={() => setPagina((p) => p + 1)}
          >
            Próxima
          </Button>
        </div>
      )}
    </Box>
  );
};

export default HistoricoDeCobrancas;
