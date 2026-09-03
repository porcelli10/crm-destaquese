import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useContext,
} from "react";
import { useHistory } from "react-router-dom";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Dialog from "@material-ui/core/Dialog";
import Select from "@material-ui/core/Select";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import { Grid, ListItemText, Typography, makeStyles } from "@material-ui/core";

import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Autocomplete, {
  createFilterOptions,
} from "@material-ui/lab/Autocomplete";
import CircularProgress from "@material-ui/core/CircularProgress";

import { toast } from "react-toastify";

import { i18n } from "../../translate/i18n";
import api from "../../services/api";
import ButtonWithSpinner from "../ButtonWithSpinner";
import toastError from "../../errors/toastError";
import useQueues from "../../hooks/useQueues";
import UserAvatar from "../UserAvatar";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  maxWidth: {
    width: "100%",
  },
  online: {
    fontSize: 11,
    color: "#25d366",
  },
  offline: {
    fontSize: 11,
    color: "#e1306c",
  },
  opcao: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    minWidth: 0,
  },
  nomeDaOpcao: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  situacao: {
    flexShrink: 0,
    fontSize: 11,
    fontWeight: 600,
  },
  pontoOnline: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    flexShrink: 0,
    background: "#25d366",
  },
  pontoOffline: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    flexShrink: 0,
    background: theme.palette.tintaFraca,
  },
}));

const filterOptions = createFilterOptions({
  trim: true,
});

/**
 * Transferir o atendimento para outro atendente.
 *
 * ## Por que isto não funcionava (2026-08-19)
 *
 * O envio começava com `if (!selectedQueue || selectedQueue === "") return;`
 * — **fila obrigatória, e um `return` mudo**: sem toast, sem log, sem
 * requisição. Clicar em Transferir não fazia absolutamente nada.
 *
 * E não havia como escolher fila: medido na produção em 2026-08-19, a tabela
 * `Queues` tem **zero linhas no banco inteiro** e `UserQueues` também. Nesta
 * operação quem atende primeiro é o agente de IA e o ticket nasce sem fila —
 * as 12 empresas ativas somam 2.209 atendimentos em aberto, **todos sem
 * fila**. O seletor nascia vazio, `selectedQueue` nunca saía de `""`, e a
 * transferência era impossível para todo mundo, em todas as empresas.
 *
 * Agora **o atendente é o obrigatório** (é o que "transferir" quer dizer) e a
 * fila é opcional. Onde não houver fila cadastrada, o campo nem aparece:
 * seletor vazio na tela é o que fazia parecer que faltava preencher alguma
 * coisa.
 */
const TransferTicketModalCustom = ({ modalOpen, onClose, ticketid }) => {
  const history = useHistory();
  const [options, setOptions] = useState([]);
  const [queues, setQueues] = useState([]);
  const [allQueues, setAllQueues] = useState([]);
  const [loading, setLoading] = useState(false);
  // Separado do `loading` do envio de propósito: com um estado só, buscar a
  // lista deixava o botão Transferir girando antes de alguém ter escolhido
  // qualquer coisa.
  const [carregandoUsuarios, setCarregandoUsuarios] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedQueue, setSelectedQueue] = useState("");
  const classes = useStyles();
  const { findAll: findAllQueues } = useQueues();
  const isMounted = useRef(true);
  const [whatsapps, setWhatsapps] = useState([]);
  const [selectedWhatsapp, setSelectedWhatsapp] = useState("");
  const { user } = useContext(AuthContext);
  const { companyId } = user;

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      const fetchConexoes = async () => {
        api
          .get(`/whatsapp`, { params: { companyId, session: 0 } })
          .then(({ data }) => setWhatsapps(Array.isArray(data) ? data : []))
          .catch(() => {
            // Conexão é opcional aqui; falhar em listar não pode travar a
            // transferência, que é sobre o ATENDENTE.
          });
      };

      /*
       * A conexão NÃO nasce preenchida com a do usuário logado, como nascia
       * antes (`user.whatsappId`). Ela não é a conexão do ticket: para os 4
       * usuários que têm conexão padrão, transferir movia a conversa para
       * OUTRO número, calado. Em branco quer dizer "não mexer na conexão".
       */
      if (user.queues?.length === 1) {
        setSelectedQueue(user.queues[0].id);
      }
      fetchConexoes();
    }, 500);
    return () => clearTimeout(delayDebounceFn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isMounted.current) {
      const loadQueues = async () => {
        /*
         * Só lista entra no estado. Em 2026-09-03 uma atendente (perfil
         * comum, FortMax) abriu o modal pelo Kanban e a resposta de `/queue`
         * chegou como TEXTO — a rede dela devolvia `ERR_CONTENT_DECODING_FAILED`
         * nas chamadas à API. Texto tem `.length > 0`, passou pelo `queues.length`
         * do render e estourou em `queues.map` — derrubando a tela inteira
         * ("Algo deu errado nesta tela"). Resposta ruim vira lista vazia: o
         * modal abre sem o seletor de fila, e a transferência por atendente
         * continua funcionando.
         */
        let list = [];
        try {
          const data = await findAllQueues();
          if (Array.isArray(data)) list = data;
        } catch (err) {
          // Fila é acessória aqui — a transferência é sobre o ATENDENTE.
        }
        setAllQueues(list);
        setQueues(list);
      };
      loadQueues();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * A lista chega INTEIRA quando o modal abre, e não a cada 3 letras digitadas.
   *
   * Antes era `GET /users?searchParam=` com mínimo de 3 caracteres e debounce
   * de 500 ms: quem não soubesse o nome de cor não tinha como descobrir para
   * quem transferir — o campo abria vazio e continuava vazio. Uma lista de
   * pessoas curta é para ser LIDA, não adivinhada.
   *
   * `/users/list` e não `/users`: aquele **pagina de 20 em 20** ordenado por
   * `createdAt DESC`, então numa empresa com mais gente a tela mostraria os 20
   * mais recentes e esconderia o resto sem dizer nada. Este devolve todos,
   * ordenados por nome. O custo é trivial e foi medido: a maior empresa tem
   * **10 usuários** e o CRM inteiro tem 65.
   *
   * Com todas as opções em memória, quem filtra ao digitar é o próprio
   * `Autocomplete` (`filterOptions`), sem ida ao servidor.
   */
  useEffect(() => {
    if (!modalOpen) return;

    setCarregandoUsuarios(true);
    api
      .get("/users/list")
      .then(({ data }) => {
        if (!isMounted.current) return;
        setOptions(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!isMounted.current) return;
        toastError(err);
      })
      .finally(() => {
        if (isMounted.current) setCarregandoUsuarios(false);
      });
  }, [modalOpen]);

  /**
   * Quem está no painel agora vem primeiro; o resto em ordem de nome.
   *
   * Transferir para quem está online é o caso que resolve o atendimento
   * agora, e é a pergunta que traz alguém a este campo. Offline continua
   * **selecionável** de propósito: a pessoa vê o atendimento quando entrar, e
   * o aviso de atribuição a espera lá.
   *
   * A ordem é calculada uma vez por abertura (a lista não é recarregada
   * enquanto o modal está aberto), então nenhum nome pula de lugar embaixo do
   * cursor de quem está escolhendo.
   */
  const atendentes = useMemo(() => {
    return [...options].sort((a, b) => {
      if (!!a.online !== !!b.online) return a.online ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR");
    });
  }, [options]);

  const quantosOnline = atendentes.filter((u) => u.online).length;

  const handleClose = () => {
    onClose();
    setSelectedUser(null);
  };

  const handleSaveTicket = async (e) => {
    e.preventDefault();
    if (!ticketid) return;

    /*
     * Nada de `return` mudo: era ele que fazia o botão não responder. Quem não
     * escolheu ninguém precisa ler o motivo, senão clica de novo.
     */
    if (!selectedUser && !selectedQueue) {
      toast.warn("Escolha o atendente que vai receber o atendimento.");
      return;
    }

    setLoading(true);
    try {
      const data = {};

      if (selectedUser) {
        data.userId = selectedUser.id;
      }

      if (selectedQueue) {
        data.queueId = selectedQueue;

        // Fila sem atendente é devolver para a espera daquela fila, não
        // transferir para alguém.
        if (!selectedUser) {
          data.status = "pending";
          data.userId = null;
        }
      }

      // Só vai quando alguém escolheu de propósito — mandar sempre moveria a
      // conversa de número sem ninguém ter pedido.
      if (selectedWhatsapp) {
        data.whatsappId = selectedWhatsapp;
      }

      await api.put(`/tickets/${ticketid}`, data);

      toast.success(
        selectedUser
          ? `Atendimento transferido para ${selectedUser.name}.`
          : "Atendimento devolvido para a fila."
      );

      history.push(`/tickets`);
    } catch (err) {
      setLoading(false);
      toastError(err);
    }
  };

  return (
    <Dialog open={modalOpen} onClose={handleClose} maxWidth="lg" scroll="paper">
      <form onSubmit={handleSaveTicket}>
        <DialogTitle id="form-dialog-title">
          {i18n.t("transferTicketModal.title")}
        </DialogTitle>
        <DialogContent dividers>
          <Autocomplete
            style={{ width: 300, marginBottom: 20 }}
            getOptionLabel={(option) =>
              typeof option === "string" ? option : `${option.name}`
            }
            onChange={(e, newValue) => {
              /*
               * O campo era `freeSolo`, e com ele o `newValue` podia ser a
               * STRING digitada em vez de um usuário. Aí `selectedUser.id`
               * saía `undefined`, o Sequelize descartava o campo no update e
               * o PUT respondia 200 sem transferir nada — o segundo jeito de
               * "clicar e não acontecer nada". Só objeto vale.
               */
              const escolhido =
                newValue && typeof newValue === "object" ? newValue : null;
              setSelectedUser(escolhido);
              if (escolhido != null && Array.isArray(escolhido.queues)) {
                setQueues(escolhido.queues);
              } else {
                setQueues(allQueues);
                setSelectedQueue("");
              }
            }}
            options={atendentes}
            value={selectedUser}
            getOptionSelected={(option, value) => option.id === value?.id}
            filterOptions={filterOptions}
            autoHighlight
            // Sem isto a lista só aparece depois de digitar ou de clicar na
            // setinha — que é justamente o que fazia o campo parecer vazio.
            openOnFocus
            noOptionsText={i18n.t("transferTicketModal.noOptions")}
            loading={carregandoUsuarios}
            renderOption={(option) => (
              <div className={classes.opcao}>
                <UserAvatar user={option} size={28} />
                <span className={classes.nomeDaOpcao}>{option.name}</span>
                <span
                  className={
                    option.online ? classes.pontoOnline : classes.pontoOffline
                  }
                />
                <span
                  className={`${classes.situacao} ${
                    option.online ? classes.online : classes.offline
                  }`}
                >
                  {option.online ? "no painel" : "fora"}
                </span>
              </div>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                label={i18n.t("transferTicketModal.fieldLabel")}
                variant="outlined"
                autoFocus
                helperText={
                  carregandoUsuarios
                    ? "Carregando os atendentes…"
                    : `${atendentes.length} atendente${
                        atendentes.length === 1 ? "" : "s"
                      } · ${quantosOnline} no painel agora`
                }
                InputProps={{
                  ...params.InputProps,
                  endAdornment: (
                    <React.Fragment>
                      {carregandoUsuarios ? (
                        <CircularProgress color="inherit" size={20} />
                      ) : null}
                      {params.InputProps.endAdornment}
                    </React.Fragment>
                  ),
                }}
              />
            )}
          />

          {/*
            * Fila e conexão só aparecem quando existe o que escolher. Um
            * seletor vazio na tela lê como campo faltando — e foi exatamente
            * isso que a fila obrigatória fez durante todo o tempo em que não
            * havia nenhuma fila cadastrada.
            */}
          {queues.length > 0 && (
            <FormControl variant="outlined" className={classes.maxWidth}>
              <InputLabel>
                {i18n.t("transferTicketModal.fieldQueueLabel")}
              </InputLabel>
              <Select
                value={selectedQueue}
                onChange={(e) => setSelectedQueue(e.target.value)}
                label={i18n.t("transferTicketModal.fieldQueuePlaceholder")}
              >
                <MenuItem value="">
                  <em>Não alterar a fila</em>
                </MenuItem>
                {queues.map((queue) => (
                  <MenuItem key={queue.id} value={queue.id}>
                    {queue.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {whatsapps.length > 0 && (
            <Grid container spacing={2} style={{ marginTop: "15px" }}>
              <Grid xs={12} item>
                <Select
                  fullWidth
                  displayEmpty
                  variant="outlined"
                  value={selectedWhatsapp}
                  onChange={(e) => setSelectedWhatsapp(e.target.value)}
                  MenuProps={{
                    anchorOrigin: { vertical: "bottom", horizontal: "left" },
                    transformOrigin: { vertical: "top", horizontal: "left" },
                    getContentAnchorEl: null,
                  }}
                  renderValue={() => {
                    if (selectedWhatsapp === "") {
                      return "Não alterar a conexão";
                    }
                    const whatsapp = whatsapps.find(
                      (w) => w.id === selectedWhatsapp
                    );
                    return whatsapp ? whatsapp.name : "Não alterar a conexão";
                  }}
                >
                  <MenuItem value="">
                    <em>Não alterar a conexão</em>
                  </MenuItem>
                  {whatsapps.map((whatsapp, key) => (
                    <MenuItem dense key={key} value={whatsapp.id}>
                      <ListItemText
                        primary={
                          <Typography
                            component="span"
                            style={{
                              fontSize: 14,
                              marginLeft: "10px",
                              display: "inline-flex",
                              alignItems: "center",
                              lineHeight: "2",
                            }}
                          >
                            {whatsapp.name} &nbsp;
                            <p
                              className={
                                whatsapp.status === "CONNECTED"
                                  ? classes.online
                                  : classes.offline
                              }
                            >
                              ({whatsapp.status})
                            </p>
                          </Typography>
                        }
                      />
                    </MenuItem>
                  ))}
                </Select>
              </Grid>
            </Grid>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={handleClose}
            color="secondary"
            disabled={loading}
            variant="outlined"
          >
            {i18n.t("transferTicketModal.buttons.cancel")}
          </Button>
          <ButtonWithSpinner
            variant="contained"
            type="submit"
            color="primary"
            loading={loading}
            disabled={!selectedUser && !selectedQueue}
          >
            {i18n.t("transferTicketModal.buttons.ok")}
          </ButtonWithSpinner>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default TransferTicketModalCustom;
