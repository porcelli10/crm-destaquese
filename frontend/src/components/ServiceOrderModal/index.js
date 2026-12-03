import React, { useState, useEffect, useCallback } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import Typography from "@material-ui/core/Typography";
import MenuItem from "@material-ui/core/MenuItem";
import Checkbox from "@material-ui/core/Checkbox";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import CircularProgress from "@material-ui/core/CircularProgress";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import AddIcon from "@material-ui/icons/Add";
import PictureAsPdfIcon from "@material-ui/icons/PictureAsPdf";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";
import SendIcon from "@material-ui/icons/Send";
import ServiceOrderChecklist from "../ServiceOrderChecklist";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import useMediaQuery from "@material-ui/core/useMediaQuery";

import { toast } from "react-toastify";
import Autocomplete from "@material-ui/lab/Autocomplete";
import Chip from "@material-ui/core/Chip";
import LinkOutlinedIcon from "@material-ui/icons/LinkOutlined";
import ProductPicker from "../ProductPicker";
import StockPartPicker from "../StockPartPicker";
import ServiceOrderSendResult from "../ServiceOrderSendResult";
import ServiceOrderLabelModal from "../ServiceOrderLabelModal";
import NfseDaOs from "../NfseDaOs";
import {
  parseChecklist,
  serializeChecklist,
} from "../../helpers/serviceOrderChecklist";
import api from "../../services/api";
import { buscarCep, digitosDoCep, formatarCep } from "../../helpers/cep";
import { lerDocumento } from "../../helpers/documento";
import redimensionarFoto from "../../helpers/redimensionarFoto";
import ServiceOrderEntregaDialog from "../ServiceOrderEntregaDialog";
import AddAPhotoOutlinedIcon from "@material-ui/icons/AddAPhotoOutlined";
import CloseIcon from "@material-ui/icons/Close";
import toastError from "../../errors/toastError";
import {
  formatMoney,
  fetchSituacoes,
  opcoesDeSituacao,
  openServiceOrderPdf,
  fetchNotifiedStatuses,
  enviarOrdemDeServico,
  garantiaRestante,
  textoDaGarantia,
  quemAbriuAOs,
} from "../../helpers/serviceOrders";
import { comDdiDoBrasil } from "../../helpers/numeroBrasileiro";

/*
 * Campos do CLIENTE sem o preenchimento automático do aparelho (2026-11-30,
 * Rapha Tech: "ao abrir nova O.S., procurando cliente no CRM, abriu a procura
 * na minha agenda pessoal"). O tablet reconhece "Nome"/"Telefone" e sobrepõe
 * os contatos do aparelho à lista do CRM. `autoComplete="off"` sozinho o
 * Chrome e o Safari ignoram nesses campos; um valor que não é de nenhum tipo
 * conhecido, mais um `name` sem "name"/"tel", tira o campo da heurística.
 */
const semAutofill = (nome) => ({
  autoComplete: "nope-crm",
  name: `crm-os-${nome}`,
  "data-lpignore": "true",
  "data-form-type": "other",
});

const useStyles = makeStyles((theme) => ({
  // No celular as quatro ações secundárias (PDF, etiqueta, link, enviar) com
  // rótulo ocupavam quatro linhas do rodapé (~200px, um quarto da tela). Lá
  // elas ficam só com o ícone — a dica e o aria-label dizem o que é cada uma
  // — e tudo cabe numa linha com Cancelar e Salvar.
  acoesDaOs: {
    [theme.breakpoints.down("xs")]: {
      flexWrap: "nowrap",
      "& $acaoSecundaria": {
        minWidth: 0,
        padding: 8,
        "& .MuiButton-startIcon": { margin: 0 },
      },
      "& $textoAcao": { display: "none" },
    },
  },
  acaoSecundaria: {},
  textoAcao: {},
  sectionTitle: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
  itemRow: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
    // No celular a linha somava 450px fixos (tipo, qtd, valor, total,
    // lixeira) numa tela de ~340: a descrição encolhia a zero e a linha
    // estourava. Lá a descrição ocupa a linha de cima e o resto divide a de
    // baixo; um fio separa um item do outro.
    [theme.breakpoints.down("xs")]: {
      flexWrap: "wrap",
      columnGap: 6,
      rowGap: 0,
      paddingBottom: 8,
      borderBottom: `1px solid ${theme.palette.bordaSuave}`,
      // Tipo, Qtd e Valor dividem o que sobra (o valor pede mais que a
      // quantidade); o total fica do tamanho do número.
      // A lixeira sobe para a linha da descrição (order), liberando a de
      // baixo para Tipo, Qtd e Valor — senão "Serviço" virava "S...".
      "& > *": { order: 2 },
      "& > .MuiIconButton-root": { order: 1, marginTop: "14px !important" },
      "& > .MuiFormControl-root": { flex: "1 1 0", minWidth: 56 },
      "& > .MuiFormControl-root:nth-of-type(2)": { flexGrow: 1.4 },
      "& > .MuiFormControl-root:nth-of-type(3)": { flexGrow: 0.6 },
      "& > .MuiFormControl-root:nth-of-type(4)": { flexGrow: 1.1 },
      "& .MuiSelect-outlined": { paddingLeft: 10, paddingRight: 26 },
      "& .MuiInputLabel-root": { whiteSpace: "nowrap" },
      "& > $itemTotal": { flex: "none", width: "auto !important" },
    },
  },
  // Fora do celular divide a linha com os campos; no celular fica sozinha na
  // linha de cima. Era `style={{ flex: 1 }}` no elemento, que vencia a regra
  // do celular e deixava a descrição espremida a zero.
  itemDescricao: {
    flex: 1,
    minWidth: 0,
    [theme.breakpoints.down("xs")]: {
      flex: "1 1 calc(100% - 40px)",
      order: "0 !important",
    },
  },
  itemTotal: {},
  totals: {
    textAlign: "right",
    marginTop: theme.spacing(1),
  },
  total: {
    fontSize: 18,
    fontWeight: 700,
    color: theme.palette.primary.main,
  },
}));

const CAMPOS_DO_ENDERECO = [
  "addressZip",
  "addressStreet",
  "addressNumber",
  "addressComplement",
  "addressDistrict",
  "addressCity",
  "addressState",
  "addressCityCode",
];

const emptyOrder = {
  status: "aberto",
  // Situação criada pela empresa (2026-12-03); nula = só a etapa fixa.
  situationId: null,
  /*
   * O vínculo com o contato do CRM.
   *
   * Ele existe no banco desde que a O.S. nasceu, e nenhuma tela o preenchia —
   * por isso 27 das 30 O.S. da base estão sem contato, e nenhuma delas conseguia
   * ser enviada nem avisava o cliente na mudança de status. O nome e o telefone
   * continuam sendo campos da O.S. (é um documento, e o PDF imprime o que foi
   * digitado no dia); o `contactId` é o que amarra a O.S. à CONVERSA.
   */
  contactId: null,
  customerName: "",
  customerPhone: "",
  customerDocument: "",
  customerEmail: "",
  // Nascimento (2026-11-06): vai para o contato, e é por ele que o aviso de
  // aniversariantes do dia e a felicitação alcançam o cliente.
  customerBirthDate: "",
  address: "",
  // Endereço em campos próprios (2026-11-05): é o que a NFS-e exige. O texto
  // de `address` passa a ser montado pelo servidor a partir deles.
  addressZip: "",
  addressStreet: "",
  addressNumber: "",
  addressComplement: "",
  addressDistrict: "",
  addressCity: "",
  addressState: "",
  addressCityCode: "",
  equipmentType: "",
  brand: "",
  model: "",
  serialNumber: "",
  color: "",
  accessories: "",
  condition: "",
  devicePassword: "",
  reportedIssue: "",
  needsPart: false,
  partDescription: "",
  urgent: false,
  // Tipo da O.S. (2026-11-27): "assistencia" | "pelicula". Na de assistência,
  // filmApplied diz se a película foi aplicada junto.
  kind: "assistencia",
  filmApplied: false,
  filmType: "",
  diagnosis: "",
  solution: "",
  internalNotes: "",
  entryNotes: "",
  discount: 0,
  paymentMethod: "",
  installments: "",
  warrantyDays: 0,
  deliveryForecast: "",
  closedAt: "",
  retiradoEm: "",
};

// Sugestões do seletor de tipo de equipamento. É Autocomplete freeSolo: abre a
// lista, mas dá para digitar um tipo fora dela (caixa de som, controle...).
const TIPOS_DE_EQUIPAMENTO = [
  "Celular",
  "iPad",
  "Tablet",
  "Notebook",
  "Apple Watch",
  "Fone",
];
// Sugestões do tipo de película (freeSolo: dá para digitar outro).
const TIPOS_DE_PELICULA = [
  "Vidro",
  "Vidro 3D",
  "Privacidade",
  "Hidrogel",
  "Cerâmica",
  "Fosca",
];
const FORMAS_DE_PAGAMENTO = ["Dinheiro", "PIX", "Débito", "Crédito"];
// Parcelas do crédito (1x a 18x). Só aparece quando "Crédito" está escolhido.
const MAX_PARCELAS = 18;
const PARCELAS = Array.from({ length: MAX_PARCELAS }, (_, i) => i + 1);
// A forma de pagamento que habilita o parcelamento (os atalhos gravam "Crédito").
const ehCredito = (forma) => /cr[ée]dito/i.test(forma || "");

// <input type="datetime-local"> quer "YYYY-MM-DDTHH:mm" em horário LOCAL.
const paraInputDataHora = (valor) => {
  if (!valor) return "";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};

const lerFotos = (bruto) => {
  try {
    const lista = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    return Array.isArray(lista) ? lista.filter((f) => typeof f === "string") : [];
  } catch {
    return [];
  }
};

const lerFotosReparo = (bruto) => {
  try {
    const lista = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    return Array.isArray(lista) ? lista.filter((f) => f && typeof f.arquivo === "string") : [];
  } catch {
    return [];
  }
};

const urlDaFoto = (nome) =>
  `${process.env.REACT_APP_BACKEND_URL}/public/${encodeURIComponent(nome)}`;

const emptyItem = {
  productId: null,
  description: "",
  type: "servico",
  quantity: 1,
  unitPrice: 0,
};

/*
 * O "Valor do serviço" é um item como os outros — mesma tabela, mesmo total,
 * mesma linha no PDF —, só que escrito num campo próprio no topo do orçamento.
 * Não há coluna nova: ao salvar vira o item "Serviço" (quantidade 1, tipo
 * serviço, sem produto), e ao abrir uma O.S. o primeiro item assim sai da lista
 * e volta para o campo. Assim o PDF, a Margem e o Caixa seguem lendo o que
 * sempre leram.
 */
const DESCRICAO_DO_SERVICO = "Serviço";

const ehItemDoValorDeServico = (item) =>
  item.type === "servico" &&
  !item.productId &&
  String(item.description || "").trim() === DESCRICAO_DO_SERVICO &&
  Number(item.quantity) === 1;

const toNumber = (value) => {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const ServiceOrderModal = ({
  open,
  onClose,
  serviceOrderId,
  // Pré-preenchimento quando a O.S. nasce de um atendimento.
  initialData,
  onSaved,
}) => {
  const classes = useStyles();
  // Linha de ajuda vazia (" ") só serve para alinhar campos lado a lado no
  // computador; no celular, com um campo por linha, ela virava um buraco
  // embaixo de CPF, CEP, Rua e Número.
  const celular = useMediaQuery(useTheme().breakpoints.down("xs"));
  const alinhar = celular ? undefined : " ";

  const [order, setOrder] = useState(emptyOrder);
  const [situacoes, setSituacoes] = useState([]);
  const [checklist, setChecklist] = useState({});
  const [fotos, setFotos] = useState([]);
  // Fotos do reparo: [{ arquivo, status, em, enviada }] (2026-11-30).
  const [fotosReparo, setFotosReparo] = useState([]);
  const [enviandoFotoReparo, setEnviandoFotoReparo] = useState(false);
  const [entregando, setEntregando] = useState(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const [tecnicos, setTecnicos] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [savedId, setSavedId] = useState(null);
  const [savedNumber, setSavedNumber] = useState(null);
  // Status como está no banco — serve para saber se o salvamento vai mudar de
  // status (e, com isso, disparar o aviso automático ao cliente).
  const [savedStatus, setSavedStatus] = useState(null);
  const [notifiedStatuses, setNotifiedStatuses] = useState([]);
  // Busca de contato do CRM, para a O.S. nascer amarrada à conversa.
  const [contatos, setContatos] = useState([]);
  const [buscaDeContato, setBuscaDeContato] = useState("");
  const [buscandoContatos, setBuscandoContatos] = useState(false);
  const [contatoVinculado, setContatoVinculado] = useState(null);
  // Quando o envio não deu: a frase e o link público, num diálogo.
  const [resultadoDoEnvio, setResultadoDoEnvio] = useState(null);
  // O.S. cuja etiqueta está sendo impressa (null = diálogo fechado).
  const [etiquetaOrder, setEtiquetaOrder] = useState(null);

  const [valorServico, setValorServico] = useState("");

  // O.S. só de película: esconde o que é de conserto (senha, defeito, laudo,
  // checklist e fotos de entrada). O que já estava gravado nesses campos não é
  // apagado — só não aparece.
  const ehPelicula = order.kind === "pelicula";

  const campoTipoDePelicula = () => (
    <Autocomplete
      freeSolo
      fullWidth
      options={TIPOS_DE_PELICULA}
      inputValue={order.filmType || ""}
      onInputChange={(e, valor, motivo) => {
        if (motivo === "input") {
          setOrder((prev) => ({ ...prev, filmType: valor }));
        }
      }}
      onChange={(e, valor) => {
        setOrder((prev) => ({ ...prev, filmType: valor || "" }));
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="Tipo de película"
          variant="outlined"
          margin="dense"
        />
      )}
    />
  );

  const fetchOrder = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/service-orders/${serviceOrderId}`);
      setOrder({
        ...emptyOrder,
        ...data,
        discount: toNumber(data.discount),
        warrantyDays: data.warrantyDays || 0,
        installments: data.installments || "",
        deliveryForecast: data.deliveryForecast
          ? String(data.deliveryForecast).slice(0, 10)
          : "",
        closedAt: paraInputDataHora(data.closedAt),
        retiradoEm: paraInputDataHora(data.retiradoEm),
        addressZip: formatarCep(data.addressZip || ""),
      });
      setChecklist(parseChecklist(data.checklist));
      setFotos(lerFotos(data.entryPhotos));
      setFotosReparo(lerFotosReparo(data.fotosManutencao));
      const itensDaOs = (data.items || []).map((item) => ({
        productId: item.productId || null,
        description: item.description,
        type: item.type || "servico",
        quantity: toNumber(item.quantity),
        unitPrice: toNumber(item.unitPrice),
      }));
      // O primeiro item "Serviço" volta para o campo próprio.
      const posicao = itensDaOs.findIndex(ehItemDoValorDeServico);
      if (posicao >= 0) {
        setValorServico(itensDaOs[posicao].unitPrice || "");
        itensDaOs.splice(posicao, 1);
      } else {
        setValorServico("");
      }
      setItems(itensDaOs);
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      // O `contact` vem do include do ShowServiceOrderService; é ele que dá nome
      // à ficha do vínculo, em vez de só um id.
      setContatoVinculado(data.contact || null);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [serviceOrderId]);

  // Só para o aviso "o cliente será avisado" — se a busca falhar, o modal
  // continua funcionando, apenas sem a dica.
  useEffect(() => {
    if (!open) return;

    fetchNotifiedStatuses()
      .then(setNotifiedStatuses)
      .catch(() => setNotifiedStatuses([]));

    fetchSituacoes()
      .then(setSituacoes)
      .catch(() => setSituacoes([]));

    api
      .get("/users", { params: { pageNumber: 1 } })
      .then(({ data }) => setTecnicos(data.users || []))
      .catch(() => setTecnicos([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (serviceOrderId) {
      fetchOrder();
      return;
    }

    setOrder({ ...emptyOrder, ...(initialData || {}) });
    setChecklist({});
    setFotos([]);
    setFotosReparo([]);
    setItems([]);
    setValorServico("");
    setSavedId(null);
    setSavedNumber(null);
    setSavedStatus(null);
    setBuscaDeContato("");
    /*
     * A O.S. aberta a partir de um atendimento (menu do ticket, ou a ficha do
     * contato) já vem com `contactId` — e é a maioria dos casos que dão certo
     * hoje. Sem isto ela mostraria o seletor vazio como se não houvesse vínculo,
     * convidando a escolher OUTRO contato por cima do certo.
     */
    setContatoVinculado(
      initialData?.contactId
        ? {
            id: initialData.contactId,
            name: initialData.customerName,
            number: initialData.customerPhone,
          }
        : null
    );
    // Aberta de uma conversa: o que o contato já tem guardado (CPF/CNPJ,
    // e-mail, endereço) vem junto, sem a pessoa digitar de novo.
    if (initialData?.contactId) preencherTomadorDoContato(initialData.contactId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, serviceOrderId, fetchOrder]);

  /*
   * Busca de contatos já cadastrados — mesma régua do NewTicketModal e do
   * SendTemplateModal (3 letras e meio segundo), para não disparar uma
   * requisição por tecla digitada.
   */
  useEffect(() => {
    if (!open || buscaDeContato.length < 3) {
      setContatos([]);
      setBuscandoContatos(false);
      return undefined;
    }

    setBuscandoContatos(true);
    const timer = setTimeout(() => {
      api
        .get("contacts", { params: { searchParam: buscaDeContato } })
        .then(({ data }) => setContatos(data.contacts || []))
        .catch(() => setContatos([]))
        .finally(() => setBuscandoContatos(false));
    }, 500);

    return () => clearTimeout(timer);
  }, [buscaDeContato, open]);

  // Endereço pelo CEP: o ViaCEP traz rua, bairro, cidade, UF e o código IBGE;
  // o número e o complemento são do atendente. Cada parte vai para o próprio
  // campo da O.S. (é o que a NFS-e exige), e o servidor monta o texto que o
  // PDF imprime.
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [erroDoCep, setErroDoCep] = useState("");

  useEffect(() => {
    if (!open) return;
    setErroDoCep("");
  }, [open]);

  const mudarCep = async (valor) => {
    const formatado = formatarCep(valor);
    setOrder((prev) => ({ ...prev, addressZip: formatado }));
    setErroDoCep("");
    if (digitosDoCep(formatado).length !== 8) return;
    setBuscandoCep(true);
    try {
      const base = await buscarCep(formatado);
      if (!base) {
        setErroDoCep("CEP não encontrado");
        return;
      }
      setOrder((prev) => ({
        ...prev,
        addressStreet: base.logradouro || prev.addressStreet,
        addressDistrict: base.bairro || prev.addressDistrict,
        addressCity: base.localidade || prev.addressCity,
        addressState: base.uf || prev.addressState,
        addressCityCode: base.ibge || prev.addressCityCode,
      }));
    } catch (err) {
      setErroDoCep("Não deu para consultar; preencha os campos");
    } finally {
      setBuscandoCep(false);
    }
  };

  /*
   * Ao escolher um contato, o que ele já tem guardado (CPF/CNPJ, e-mail,
   * endereço) preenche os campos VAZIOS da O.S. Nunca por cima do que a pessoa
   * digitou; e o endereço vem inteiro ou não vem — misturar campo a campo
   * montaria um endereço que não existe.
   */
  const preencherTomadorDoContato = async (contatoId) => {
    try {
      const { data } = await api.get(`/contacts/${contatoId}`);
      setOrder((prev) => {
        const vazio = (v) => !String(v ?? "").trim();
        const novo = { ...prev };
        if (vazio(prev.customerDocument) && data.document) novo.customerDocument = data.document;
        if (vazio(prev.customerEmail) && data.email) novo.customerEmail = data.email;
        if (vazio(prev.customerBirthDate) && data.birthDate) novo.customerBirthDate = data.birthDate;
        const digitouEndereco = CAMPOS_DO_ENDERECO.some((c) => !vazio(prev[c]));
        if (!digitouEndereco && data.addressStreet) {
          CAMPOS_DO_ENDERECO.forEach((c) => {
            novo[c] = c === "addressZip" ? formatarCep(data[c] || "") : data[c] || "";
          });
        }
        return novo;
      });
    } catch {
      // Cosmético: sem o cadastro, a pessoa digita.
    }
  };

  const handleChange = (field) => (event) => {
    setOrder((prev) => ({ ...prev, [field]: event.target.value }));
  };

  /*
   * Escolher o contato do CRM preenche nome e telefone e amarra a O.S. à
   * conversa. É o caminho rápido do balcão: em vez de digitar os dois campos,
   * três letras acham quem já é cliente.
   *
   * O nome só é sobrescrito quando o campo está VAZIO — a mesma régua do
   * `CreateOrUpdateContactService`. Quem já digitou "Jackson (irmão do Léo)" não
   * perde isso por escolher o contato depois; o telefone, sim, é substituído: é
   * ele que o WhatsApp usa, e o do cadastro é o que funciona.
   */
  const vincularContato = (contato) => {
    setContatoVinculado(contato);
    preencherTomadorDoContato(contato.id);
    setOrder((prev) => ({
      ...prev,
      contactId: contato.id,
      customerName: prev.customerName?.trim() || contato.name || "",
      customerPhone: contato.number || prev.customerPhone,
    }));
  };

  /*
   * Escolher a sugestão do campo NOME: aqui a pessoa já está digitando o nome do
   * cliente, então ao escolher o contato o nome vira o do cadastro (era o
   * "digitado pela metade" que ela quis completar) e o telefone vem junto. É o
   * contrário do `vincularContato`, que preserva um nome já escrito — lá o
   * contato é escolhido DEPOIS de o nome estar pronto.
   */
  const escolherClienteNoNome = (contato) => {
    setContatoVinculado(contato);
    preencherTomadorDoContato(contato.id);
    setOrder((prev) => ({
      ...prev,
      contactId: contato.id,
      customerName: contato.name || prev.customerName,
      customerPhone: contato.number || prev.customerPhone,
    }));
  };

  const desvincularContato = () => {
    setContatoVinculado(null);
    setBuscaDeContato("");
    // Nome e telefone FICAM: eles são o registro do documento, e apagá-los
    // faria a pessoa redigitar por causa de um clique em "desvincular".
    setOrder((prev) => ({ ...prev, contactId: null }));
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  /*
   * Escolher do catálogo preenche a linha inteira: descrição, preço de venda e
   * tipo. O preço continua editável — desconto e negociação acontecem, e
   * travar o valor no cadastro obrigaria a mexer no produto para dar um
   * abatimento numa O.S.
   */
  const handlePickProduct = (index, produto) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? {
              ...item,
              productId: produto.id,
              description: produto.name,
              type: produto.type || item.type,
              unitPrice: toNumber(produto.salePrice) || item.unitPrice,
            }
          : item
      )
    );
  };

  const handleAddItem = () => setItems((prev) => [...prev, { ...emptyItem }]);

  /*
   * "Puxar peça do estoque": a peça já escolhida soma uma unidade na linha
   * dela em vez de abrir uma segunda — duas linhas da mesma peça somariam a
   * baixa igual, mas o orçamento sairia repetido no PDF.
   *
   * Peça zerada entra SEM aviso. Havia um toast "o estoque tem 0" e ele era
   * lido como recusa (a linha entrava, mas quem olhava o aviso desistia). O
   * saldo já está em vermelho na lista, e a baixa pela O.S. aceita negativo.
   */
  const handlePullFromStock = (produto) => {
    setItems((prev) =>
      prev.some((item) => item.productId === produto.id)
        ? prev.map((item) =>
            item.productId === produto.id
              ? { ...item, quantity: toNumber(item.quantity) + 1 }
              : item
          )
        : [
            ...prev,
            {
              productId: produto.id,
              description: produto.name,
              type: "peca",
              quantity: 1,
              unitPrice: toNumber(produto.salePrice),
            },
          ]
    );
  };

  const handleRemoveItem = (index) =>
    setItems((prev) => prev.filter((_, i) => i !== index));

  const subtotal =
    toNumber(valorServico) +
    items.reduce(
      (acc, item) => acc + toNumber(item.quantity) * toNumber(item.unitPrice),
      0
    );
  const total = Math.max(subtotal - toNumber(order.discount), 0);

  // A NFS-e sai só sobre a mão de obra; as peças pedem nota de produto.
  const subtotalPecas = items
    .filter((item) => item.type === "peca")
    .reduce((acc, item) => acc + toNumber(item.quantity) * toNumber(item.unitPrice), 0);
  const subtotalServicos = subtotal - subtotalPecas;

  const documentoDigitado = lerDocumento(order.customerDocument);
  const erroDoDocumento =
    String(order.customerDocument || "").trim() && !documentoDigitado.valido
      ? "CPF/CNPJ inválido — confira os números (a O.S. salva assim mesmo)."
      : undefined;

  const enderecoLegado =
    !String(order.addressStreet || "").trim() && Boolean(String(order.address || "").trim());

  const buildPayload = () => ({
    ...order,
    situationId: order.situationId || null,
    contactId: order.contactId || null,
    /*
     * O `customerPhone` vai como foi DIGITADO, de propósito.
     *
     * Normalizá-lo aqui seria o reflexo (é o que o ContactModal faz), e está
     * errado neste campo: ele é impresso no PDF que vai para a mão do cliente, e
     * "5583998573477" no lugar de "(83) 99857-3477" piora o documento. Quem
     * normaliza para enviar é o servidor, no `telefoneDaOs` — e a tela mostra o
     * número que ele vai usar embaixo do campo, em vez de reescrever o que a
     * pessoa digitou.
     */
    checklist: serializeChecklist(checklist),
    entryNotes: order.entryNotes || "",
    entryPhotos: JSON.stringify(fotos),
    fotosManutencao: JSON.stringify(fotosReparo),
    technicianId: order.technicianId || null,
    discount: toNumber(order.discount),
    warrantyDays: parseInt(order.warrantyDays, 10) || 0,
    // Parcelas só valem no crédito; em qualquer outra forma vai null (limpa um
    // valor que tenha ficado de quando "Crédito" estava escolhido).
    installments: ehCredito(order.paymentMethod)
      ? parseInt(order.installments, 10) || null
      : null,
    deliveryForecast: order.deliveryForecast || null,
    // Horário local digitado → ISO absoluto, sem ambiguidade de fuso no servidor.
    closedAt: order.closedAt ? new Date(order.closedAt).toISOString() : null,
    retiradoEm: order.retiradoEm ? new Date(order.retiradoEm).toISOString() : null,
    items: [
      ...(toNumber(valorServico) > 0
        ? [
            {
              productId: null,
              description: DESCRICAO_DO_SERVICO,
              type: "servico",
              quantity: 1,
              unitPrice: toNumber(valorServico),
            },
          ]
        : []),
      ...items
        .filter((item) => item.description && item.description.trim())
        .map((item) => ({
          productId: item.productId || null,
          description: item.description.trim(),
          type: item.type || "servico",
          quantity: toNumber(item.quantity) || 1,
          unitPrice: toNumber(item.unitPrice),
        })),
    ],
  });

  const handleFotos = async (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = "";
    if (!arquivos.length) return;

    setEnviandoFoto(true);
    try {
      for (const arquivo of arquivos) {
        const reduzida = await redimensionarFoto(arquivo);
        const form = new FormData();
        form.append("file", reduzida, "foto-aparelho.jpg");
        const { data } = await api.post("/service-orders/photo", form);
        setFotos((atual) => [...atual, data.fileName]);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setEnviandoFoto(false);
    }
  };

  const handleFotosReparo = async (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = "";
    if (!arquivos.length) return;
    setEnviandoFotoReparo(true);
    try {
      for (const arquivo of arquivos) {
        const reduzida = await redimensionarFoto(arquivo);
        const form = new FormData();
        form.append("file", reduzida, "foto-reparo.jpg");
        const { data } = await api.post("/service-orders/photo", form);
        setFotosReparo((atual) => [
          ...atual,
          { arquivo: data.fileName, status: order.status, em: new Date().toISOString() },
        ]);
      }
    } catch (err) {
      toastError(err);
    } finally {
      setEnviandoFotoReparo(false);
    }
  };

  const persist = async () => {
    const payload = buildPayload();

    if (savedId) {
      const { data } = await api.put(`/service-orders/${savedId}`, payload);
      return data;
    }

    const { data } = await api.post("/service-orders", payload);
    return data;
  };

  const handleSave = async () => {
    if (!order.customerName || !order.customerName.trim()) {
      toast.error("Informe o nome do cliente.");
      return;
    }

    setSaving(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      toast.success(
        `Ordem de serviço nº ${String(data.number).padStart(4, "0")} salva.`
      );
      if (onSaved) onSaved(data);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Salva antes de gerar/enviar: o PDF sai do que está no banco, então o
  // usuário nunca recebe um PDF diferente do que está vendo na tela.
  const copiarLink = async () => {
    const url = `${window.location.origin}/os/${order.publicToken}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado. O cliente acompanha a O.S. por ele.");
    } catch {
      // Navegador sem permissao de area de transferencia (ou http): mostrar o
      // link e melhor do que uma falha silenciosa.
      window.prompt("Copie o link:", url);
    }
  };

  const handlePdf = async () => {
    setSaving(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      if (onSaved) onSaved(data);
      await openServiceOrderPdf(data.id, data.number);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Salva (como o PDF) para a etiqueta sair com o número e o token do banco —
  // uma O.S. recém-criada ainda não tem número nem link antes do persist.
  const handleEtiqueta = async () => {
    setSaving(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      if (onSaved) onSaved(data);
      setEtiquetaOrder({ ...order, ...data });
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Só o vínculo, não o formulário inteiro: recarregar tudo apagaria o que a
  // pessoa tenha editado depois de mandar.
  const recarregarVinculo = async (id) => {
    try {
      const { data } = await api.get(`/service-orders/${id}`);
      setContatoVinculado(data.contact || null);
      setOrder((prev) => ({ ...prev, contactId: data.contactId || null }));
    } catch {
      // Vínculo é cosmético aqui; a mensagem já foi entregue ao cliente.
    }
  };

  const handleSend = async () => {
    setSending(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      if (onSaved) onSaved(data);

      /*
       * A rota responde 200 mesmo quando não deu — janela de 24h fechada,
       * telefone pela metade. Olhar só o `catch` era o que fazia esta tela
       * anunciar "enviada ao cliente" para uma O.S. que não saiu.
       */
      const resultado = await enviarOrdemDeServico(data.id);

      if (resultado.ok) {
        toast.success(
          resultado.via === "template"
            ? "O.S. enviada por template — o cliente estava fora da janela de 24h."
            : "Ordem de serviço enviada ao cliente."
        );
        // O contato pode ter sido descoberto (ou criado) durante o envio; relê
        // só o vínculo, para ele aparecer na ficha em vez de existir apenas no
        // banco. NÃO usa o `fetchOrder`: numa O.S. recém-criada o
        // `serviceOrderId` da prop ainda é nulo, e ele buscaria
        // `/service-orders/null`.
        await recarregarVinculo(data.id);
        return;
      }

      setResultadoDoEnvio(resultado);
    } catch (err) {
      toastError(err);
    } finally {
      setSending(false);
    }
  };

  /*
   * O número que o servidor vai usar, quando ele difere do que está no campo.
   *
   * Em vez de reescrever o telefone digitado (que é o que sai impresso no PDF),
   * a tela MOSTRA a normalização. É o que resolve o caso mais comum sem
   * destruir nada: quem colou "83 99857-3477" vê que a mensagem vai para
   * 5583998573477, e quem digitou só "994013297" vê o aviso de que falta o DDD
   * antes de tentar enviar e levar a recusa.
   */
  const telefoneParaEnvio = (() => {
    const digitado = String(order.customerPhone || "").trim();
    if (!digitado) return undefined;

    const normalizado = comDdiDoBrasil(digitado);

    if (normalizado.length < 12) {
      return "Falta o DDD — a O.S. não poderá ser enviada por WhatsApp.";
    }

    return normalizado === digitado
      ? undefined
      : `A mensagem vai para ${normalizado}.`;
  })();

  // Só uma O.S. já salva dispara aviso, e só quando o status muda de fato.
  const willNotifyCustomer =
    !!savedId &&
    order.status !== savedStatus &&
    notifiedStatuses.includes(order.status);

  const field = (label, key, extra = {}) => (
    <TextField
      label={label}
      value={order[key] === null || order[key] === undefined ? "" : order[key]}
      onChange={handleChange(key)}
      variant="outlined"
      margin="dense"
      fullWidth
      {...extra}
    />
  );

  // Atalhos de preenchimento: clicar joga o valor no campo (que segue editável).
  const atalhos = (key, opcoes) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
      {opcoes.map((opcao) => (
        <Chip
          key={opcao}
          label={opcao}
          size="small"
          variant={order[key] === opcao ? "default" : "outlined"}
          color={order[key] === opcao ? "primary" : "default"}
          onClick={() => setOrder((prev) => ({ ...prev, [key]: opcao }))}
        />
      ))}
    </div>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>
        {savedNumber
          ? `${ehPelicula ? "O.S. de película" : "Ordem de Serviço"} nº ${String(savedNumber).padStart(4, "0")}`
          : ehPelicula
            ? "Nova O.S. de película"
            : "Nova Ordem de Serviço"}
        {savedNumber && (quemAbriuAOs(order) || order.createdAt) && (
          <Typography variant="body2" color="textSecondary" component="div">
            Aberta
            {quemAbriuAOs(order) ? ` por ${quemAbriuAOs(order)}` : ""}
            {order.createdAt
              ? ` em ${new Date(order.createdAt).toLocaleString("pt-BR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}`
              : ""}
          </Typography>
        )}
      </DialogTitle>

      <DialogContent dividers>
        {loading ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <CircularProgress />
          </div>
        ) : (
          <>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                {/* Etapa fixa ou situação da empresa (s:<id>, 2026-12-03). A
                    situação leva a O.S. para a etapa a que equivale. */}
                <TextField
                  label="Situação"
                  select
                  value={order.situationId ? `s:${order.situationId}` : order.status || "aberto"}
                  onChange={(e) => {
                    const v = String(e.target.value);
                    if (v.startsWith("s:")) {
                      const sit = situacoes.find((x) => `s:${x.id}` === v);
                      if (!sit) return;
                      setOrder((prev) => ({ ...prev, situationId: sit.id, status: sit.baseStatus }));
                    } else {
                      setOrder((prev) => ({ ...prev, situationId: null, status: v }));
                    }
                  }}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  helperText={
                    willNotifyCustomer
                      ? "Ao salvar, o cliente será avisado por WhatsApp."
                      : undefined
                  }
                >
                  {opcoesDeSituacao(situacoes).map((op) => (
                    <MenuItem
                      key={op.value}
                      value={op.value}
                      style={op.situacao ? { paddingLeft: 32 } : undefined}
                    >
                      {op.situacao && (
                        <span
                          style={{
                            display: "inline-block",
                            width: 10,
                            height: 10,
                            borderRadius: "50%",
                            backgroundColor: op.cor,
                            marginRight: 8,
                          }}
                        />
                      )}
                      {op.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Previsão de entrega", "deliveryForecast", {
                  type: "date",
                  InputLabelProps: { shrink: true },
                })}
              </Grid>
            </Grid>

            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <Typography variant="body2" color="textSecondary">
                Tipo da O.S.:
              </Typography>
              {[
                ["assistencia", "Assistência técnica"],
                ["pelicula", "Película"],
              ].map(([valor, rotulo]) => (
                <Chip
                  key={valor}
                  label={rotulo}
                  clickable
                  size="small"
                  variant={order.kind === valor ? "default" : "outlined"}
                  color={order.kind === valor ? "primary" : "default"}
                  onClick={() => setOrder((prev) => ({ ...prev, kind: valor }))}
                />
              ))}
            </div>

            <Typography className={classes.sectionTitle}>Cliente</Typography>
            <Grid container spacing={1}>
              <Grid item xs={12}>
                {/*
                  O vínculo com a conversa.

                  Sem ele a O.S. não tem por onde falar com o cliente: o envio
                  precisa de um ticket, e é o contato que leva até ele. Era esse
                  o buraco — 27 das 30 O.S. da base nasceram sem contato porque
                  aqui só havia nome e telefone como texto livre.

                  Não é `freeSolo`, ao contrário do SendTemplateModal: ali o
                  campo É o destino, e digitar um número é uma escolha legítima.
                  Aqui o telefone tem campo próprio logo abaixo, e um número
                  digitado neste seletor não viraria vínculo nenhum — só
                  pareceria que virou.
                */}
                {contatoVinculado ? (
                  <Chip
                    label={`${contatoVinculado.name || "Contato"} — ${
                      contatoVinculado.number || ""
                    }`}
                    onDelete={desvincularContato}
                    color="primary"
                    variant="outlined"
                    size="small"
                    style={{ marginTop: 8, marginBottom: 4 }}
                  />
                ) : (
                  <Autocomplete
                    fullWidth
                    options={contatos}
                    loading={buscandoContatos}
                    filterOptions={(x) => x}
                    getOptionLabel={(c) => c.name || c.number || ""}
                    noOptionsText={
                      buscaDeContato.length < 3
                        ? "Digite 3 letras para buscar"
                        : "Nenhum contato encontrado"
                    }
                    renderOption={(opcao) => (
                      <Typography component="span" style={{ fontSize: 14 }}>
                        {opcao.name} — {opcao.number}
                      </Typography>
                    )}
                    onInputChange={(e, valor, motivo) => {
                      if (motivo === "input") setBuscaDeContato(valor);
                    }}
                    onChange={(e, valor) => {
                      if (valor && typeof valor === "object") {
                        vincularContato(valor);
                      }
                    }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Contato do CRM (opcional)"
                        variant="outlined"
                        margin="dense"
                        inputProps={{ ...params.inputProps, ...semAutofill("busca") }}
                        helperText="Escolha para preencher nome e telefone e poder enviar a O.S. pelo WhatsApp. Sem contato, o envio usa o telefone digitado abaixo."
                        InputProps={{
                          ...params.InputProps,
                          endAdornment: (
                            <>
                              {buscandoContatos ? (
                                <CircularProgress color="inherit" size={20} />
                              ) : null}
                              {params.InputProps.endAdornment}
                            </>
                          ),
                        }}
                      />
                    )}
                  />
                )}
              </Grid>
              <Grid item xs={12} sm={6}>
                {/*
                  O nome é a busca: conforme se digita (3 letras), o CRM sugere
                  os contatos que batem e, escolhendo um, o telefone entra
                  sozinho e a O.S. fica amarrada ao contato. `freeSolo` porque
                  cliente novo é o caso comum no balcão — digitar um nome que
                  ninguém tem continua valendo, sem vínculo, como sempre.
                */}
                <Autocomplete
                  freeSolo
                  fullWidth
                  options={contatos}
                  loading={buscandoContatos}
                  filterOptions={(x) => x}
                  inputValue={order.customerName || ""}
                  getOptionLabel={(c) =>
                    typeof c === "string" ? c : c.name || c.number || ""
                  }
                  renderOption={(opcao) => (
                    <Typography component="span" style={{ fontSize: 14 }}>
                      {opcao.name} — {opcao.number}
                    </Typography>
                  )}
                  onInputChange={(e, valor, motivo) => {
                    if (motivo !== "input") return;
                    setOrder((prev) => ({ ...prev, customerName: valor }));
                    setBuscaDeContato(valor);
                  }}
                  onChange={(e, valor) => {
                    if (valor && typeof valor === "object") {
                      escolherClienteNoNome(valor);
                    }
                  }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Cliente *"
                      variant="outlined"
                      margin="dense"
                      inputProps={{ ...params.inputProps, ...semAutofill("cliente") }}
                      helperText={
                        contatoVinculado
                          ? "Cliente do CRM vinculado."
                          : "Digite 3 letras para buscar entre os clientes do CRM."
                      }
                      InputProps={{
                        ...params.InputProps,
                        endAdornment: (
                          <>
                            {buscandoContatos ? (
                              <CircularProgress color="inherit" size={20} />
                            ) : null}
                            {params.InputProps.endAdornment}
                          </>
                        ),
                      }}
                    />
                  )}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Telefone", "customerPhone", {
                  inputProps: semAutofill("fone"),
                  helperText: telefoneParaEnvio,
                })}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("CPF / CNPJ", "customerDocument", {
                  error: Boolean(erroDoDocumento),
                  helperText: erroDoDocumento || alinhar,
                })}
              </Grid>
              <Grid item xs={12} sm={5}>
                {field("E-mail do cliente", "customerEmail", {
                  type: "email",
                  helperText: "Opcional. O portal pode mandar a nota para ele.",
                })}
              </Grid>
              <Grid item xs={12} sm={3}>
                {field("Data de nascimento", "customerBirthDate", {
                  type: "date",
                  InputLabelProps: { shrink: true },
                  inputProps: { max: new Date().toISOString().slice(0, 10) },
                  helperText: "Opcional. Avisa a equipe no aniversário.",
                })}
              </Grid>
              {/* CEP preenche rua, bairro, cidade, UF e o código IBGE (ViaCEP);
                  o atendente completa número e complemento. Cada parte vai para
                  um campo próprio, que é o que a nota fiscal exige. */}
              <Grid item xs={12} sm={3}>
                <TextField
                  label="CEP"
                  value={order.addressZip || ""}
                  onChange={(e) => mudarCep(e.target.value)}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  inputProps={{ inputMode: "numeric" }}
                  error={Boolean(erroDoCep)}
                  helperText={buscandoCep ? "Buscando..." : erroDoCep || alinhar}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Rua", "addressStreet", { helperText: alinhar })}
              </Grid>
              <Grid item xs={4} sm={3}>
                {field("Número", "addressNumber", { helperText: alinhar })}
              </Grid>
              <Grid item xs={8} sm={4}>
                {field("Complemento", "addressComplement")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Bairro", "addressDistrict")}
              </Grid>
              <Grid item xs={8} sm={3}>
                {field("Cidade", "addressCity")}
              </Grid>
              <Grid item xs={4} sm={1}>
                {field("UF", "addressState", { inputProps: { maxLength: 2 } })}
              </Grid>
              {enderecoLegado && (
                <Grid item xs={12}>
                  {field("Endereço (texto antigo)", "address", {
                    helperText:
                      "Esta O.S. tem o endereço só em texto. Preencha pelo CEP para ele ir na nota fiscal.",
                  })}
                </Grid>
              )}
            </Grid>

            <Typography className={classes.sectionTitle}>
              Equipamento
            </Typography>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={4}>
                {/*
                  Lista das opções comuns, mas `freeSolo`: dá para digitar um
                  tipo fora da lista (caixa de som, controle...), como o campo
                  de texto fazia antes.
                */}
                <Autocomplete
                  freeSolo
                  fullWidth
                  options={TIPOS_DE_EQUIPAMENTO}
                  inputValue={order.equipmentType || ""}
                  onInputChange={(e, valor, motivo) => {
                    if (motivo === "input") {
                      setOrder((prev) => ({ ...prev, equipmentType: valor }));
                    }
                  }}
                  onChange={(e, valor) => {
                    setOrder((prev) => ({ ...prev, equipmentType: valor || "" }));
                  }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Tipo de equipamento"
                      variant="outlined"
                      margin="dense"
                    />
                  )}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Marca", "brand")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Modelo", "model")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Cor", "color")}
              </Grid>
              {ehPelicula ? (
                <Grid item xs={12} sm={8}>
                  {campoTipoDePelicula()}
                </Grid>
              ) : (
                <>
                  <Grid item xs={12} sm={4}>
                    {field("Nº de série / IMEI", "serialNumber")}
                  </Grid>
                  <Grid item xs={12} sm={4}>
                    {field("Senha do aparelho", "devicePassword")}
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    {field("Acessórios entregues", "accessories", {
                      multiline: true,
                      minRows: 2,
                    })}
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    {field("Estado de conservação", "condition", {
                      multiline: true,
                      minRows: 2,
                    })}
                  </Grid>
                </>
              )}
            </Grid>

            {!ehPelicula && (
            <>
            {/*
              Checklist de entrada: texto livre descreve o que o atendente
              lembrou de escrever; passar item a item obriga a conferir. É o
              que responde "meu celular não estava riscado" na entrega, e vai
              impresso no PDF junto da assinatura.
            */}
            <Typography className={classes.sectionTitle}>
              Estado do aparelho na entrada
            </Typography>
            <ServiceOrderChecklist
              value={checklist}
              onChange={(chave, valor) =>
                setChecklist((atual) => ({ ...atual, [chave]: valor }))
              }
            />

            <Grid container spacing={1}>
              <Grid item xs={12}>
                <TextField
                  label="Observações do estado na entrada"
                  value={order.entryNotes || ""}
                  onChange={handleChange("entryNotes")}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  multiline
                  minRows={2}
                  helperText="riscos, amassados, peças faltando... sai impresso no PDF"
                />
              </Grid>
              <Grid item xs={12}>
                <Typography variant="caption" color="textSecondary">
                  Fotos do aparelho
                </Typography>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                  {fotos.map((nome) => (
                    <div key={nome} style={{ position: "relative" }}>
                      <a href={urlDaFoto(nome)} target="_blank" rel="noopener noreferrer">
                        <img
                          src={urlDaFoto(nome)}
                          alt="Foto do aparelho"
                          style={{ width: 88, height: 88, objectFit: "cover", borderRadius: 6 }}
                        />
                      </a>
                      <IconButton
                        size="small"
                        aria-label="Remover foto"
                        onClick={() => setFotos((atual) => atual.filter((f) => f !== nome))}
                        style={{ position: "absolute", top: -6, right: -6, background: "#fff" }}
                      >
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </div>
                  ))}
                  <Button
                    variant="outlined"
                    component="label"
                    disabled={enviandoFoto}
                    startIcon={
                      enviandoFoto ? <CircularProgress size={16} /> : <AddAPhotoOutlinedIcon />
                    }
                  >
                    Adicionar foto
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={handleFotos}
                    />
                  </Button>
                </div>
              </Grid>
            </Grid>

            </>
            )}

            <Typography className={classes.sectionTitle}>Serviço</Typography>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                <TextField
                  select
                  label="Técnico responsável"
                  value={order.technicianId || ""}
                  onChange={handleChange("technicianId")}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  helperText="quem está com o aparelho na bancada"
                >
                  <MenuItem value="">—</MenuItem>
                  {tecnicos.map((t) => (
                    <MenuItem key={t.id} value={t.id}>
                      {t.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            </Grid>
            <Grid container spacing={1}>
              {!ehPelicula && (
                <Grid item xs={12}>
                  {field("Problema relatado pelo cliente", "reportedIssue", {
                    multiline: true,
                    minRows: 2,
                  })}
                </Grid>
              )}
              {!ehPelicula && (
                <Grid item xs={12} sm={order.filmApplied ? 5 : 12}>
                  <FormControlLabel
                    control={
                      <Checkbox
                        color="primary"
                        checked={!!order.filmApplied}
                        onChange={(e) =>
                          setOrder((prev) => ({
                            ...prev,
                            filmApplied: e.target.checked,
                          }))
                        }
                      />
                    }
                    label="Película aplicada"
                  />
                </Grid>
              )}
              {!ehPelicula && order.filmApplied && (
                <Grid item xs={12} sm={7}>
                  {campoTipoDePelicula()}
                </Grid>
              )}
              <Grid item xs={12}>
                <FormControlLabel
                  control={
                    <Checkbox
                      color="primary"
                      checked={!!order.urgent}
                      onChange={(e) =>
                        setOrder((prev) => ({ ...prev, urgent: e.target.checked }))
                      }
                    />
                  }
                  label="Urgente (destaca no quadro e no Modo TV)"
                />
              </Grid>
              {!ehPelicula && (
              <Grid item xs={12} sm={order.needsPart ? 5 : 12}>
                <FormControlLabel
                  control={
                    <Checkbox
                      color="primary"
                      checked={!!order.needsPart}
                      onChange={(e) =>
                        setOrder((prev) => ({
                          ...prev,
                          needsPart: e.target.checked,
                          partDescription: e.target.checked
                            ? prev.partDescription
                            : "",
                        }))
                      }
                    />
                  }
                  label="Aguardando peça (precisa pedir)"
                />
              </Grid>
              )}
              {!ehPelicula && order.needsPart && (
                <Grid item xs={12} sm={7}>
                  {field("Qual peça", "partDescription", {
                    placeholder: "Ex.: tela iPhone 11, bateria G22...",
                  })}
                </Grid>
              )}
              {!ehPelicula && (
                <>
                  <Grid item xs={12} sm={6}>
                    {field("Laudo técnico / avaliação", "diagnosis", {
                      multiline: true,
                      minRows: 2,
                    })}
                  </Grid>
                  <Grid item xs={12} sm={6}>
                    {field("Serviço executado", "solution", {
                      multiline: true,
                      minRows: 2,
                    })}
                  </Grid>
                </>
              )}
              <Grid item xs={12}>
                {field("Observações internas (não saem no PDF)", "internalNotes", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
            </Grid>

            {savedId && (
              <>
                <Typography className={classes.sectionTitle}>Fotos do reparo</Typography>
                <Typography variant="caption" color="textSecondary">
                  Fotos tiradas durante o serviço. Se a loja ligou "fotos no aviso", elas vão ao cliente junto com o próximo
                  aviso de situação (com a janela de 24h aberta).
                </Typography>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "6px 0 12px" }}>
                  {fotosReparo.map((f) => (
                    <div key={f.arquivo} style={{ position: "relative" }}>
                      <a href={urlDaFoto(f.arquivo)} target="_blank" rel="noopener noreferrer">
                        <img
                          src={urlDaFoto(f.arquivo)}
                          alt="Foto do reparo"
                          style={{ width: 88, height: 88, objectFit: "cover", borderRadius: 6, opacity: f.enviada ? 0.6 : 1 }}
                        />
                      </a>
                      <div style={{ fontSize: 10, textAlign: "center" }}>{f.enviada ? "enviada" : "a enviar"}</div>
                      {!f.enviada && (
                        <IconButton
                          size="small"
                          aria-label="Remover foto do reparo"
                          onClick={() => setFotosReparo((atual) => atual.filter((x) => x.arquivo !== f.arquivo))}
                          style={{ position: "absolute", top: -6, right: -6, background: "#fff" }}
                        >
                          <CloseIcon fontSize="small" />
                        </IconButton>
                      )}
                    </div>
                  ))}
                  <Button
                    variant="outlined"
                    component="label"
                    disabled={enviandoFotoReparo}
                    startIcon={enviandoFotoReparo ? <CircularProgress size={16} /> : <AddAPhotoOutlinedIcon />}
                  >
                    Foto do reparo
                    <input type="file" accept="image/*" multiple hidden onChange={handleFotosReparo} />
                  </Button>
                </div>
              </>
            )}

            <Typography className={classes.sectionTitle}>Orçamento</Typography>

            <Grid container spacing={1}>
              <Grid item xs={12} sm={4}>
                <TextField
                  label="Valor do serviço (R$)"
                  type="number"
                  value={valorServico}
                  onChange={(e) => setValorServico(e.target.value)}
                  inputProps={{ min: 0, step: "0.01" }}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  helperText="Mão de obra. Peças e outros itens entram abaixo."
                />
              </Grid>
            </Grid>

            <StockPartPicker onPick={handlePullFromStock} />

            {items.map((item, index) => (
              // eslint-disable-next-line react/no-array-index-key
              <div className={classes.itemRow} key={index}>
                <div className={classes.itemDescricao}>
                  <ProductPicker
                    value={item.productId}
                    description={item.description}
                    onType={(texto) => {
                      // Digitar por cima DESFAZ o vínculo: o item passou a ser
                      // outra coisa, e manter o productId daria baixa numa peça
                      // que ninguém escolheu.
                      handleItemChange(index, "description", texto);
                      if (item.productId) handleItemChange(index, "productId", null);
                    }}
                    onPick={(produto) => handlePickProduct(index, produto)}
                  />
                </div>
                <TextField
                  label="Tipo"
                  select
                  value={item.type}
                  onChange={(e) =>
                    handleItemChange(index, "type", e.target.value)
                  }
                  variant="outlined"
                  margin="dense"
                  style={{ width: 110 }}
                >
                  <MenuItem value="servico">Serviço</MenuItem>
                  <MenuItem value="peca">Peça</MenuItem>
                </TextField>
                <TextField
                  label="Qtd"
                  type="number"
                  value={item.quantity}
                  onChange={(e) =>
                    handleItemChange(index, "quantity", e.target.value)
                  }
                  variant="outlined"
                  margin="dense"
                  style={{ width: 80 }}
                />
                <TextField
                  label="Valor unit."
                  type="number"
                  value={item.unitPrice}
                  onChange={(e) =>
                    handleItemChange(index, "unitPrice", e.target.value)
                  }
                  variant="outlined"
                  margin="dense"
                  style={{ width: 120 }}
                />
                <div className={classes.itemTotal} style={{ width: 110, paddingTop: 16, textAlign: "right" }}>
                  {formatMoney(
                    toNumber(item.quantity) * toNumber(item.unitPrice)
                  )}
                </div>
                <IconButton aria-label="Remover item"
                  size="small"
                  onClick={() => handleRemoveItem(index)}
                  style={{ marginTop: 10 }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </div>
            ))}

            <Button
              size="small"
              startIcon={<AddIcon />}
              onClick={handleAddItem}
              color="primary"
            >
              Adicionar item
            </Button>

            <Grid container spacing={1} style={{ marginTop: 8 }}>
              <Grid item xs={12} sm={4}>
                {field("Desconto (R$)", "discount", { type: "number" })}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Forma de pagamento", "paymentMethod")}
                {atalhos("paymentMethod", FORMAS_DE_PAGAMENTO)}
                {/* Parcelas só no crédito. */}
                {ehCredito(order.paymentMethod) && (
                  <TextField
                    select
                    label="Parcelas"
                    value={order.installments || ""}
                    onChange={handleChange("installments")}
                    variant="outlined"
                    margin="dense"
                    fullWidth
                    style={{ marginTop: 8 }}
                  >
                    {PARCELAS.map((n) => (
                      <MenuItem key={n} value={n}>
                        {n}x
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Garantia (dias)", "warrantyDays", {
                  type: "number",
                  // Quanto falta: conta da conclusão da O.S.
                  helperText: textoDaGarantia(garantiaRestante(order.closedAt, order.warrantyDays)) || " ",
                })}
              </Grid>
            </Grid>

            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                {field("Data de saída (entrega ao cliente)", "closedAt", {
                  type: "datetime-local",
                  InputLabelProps: { shrink: true },
                  helperText:
                    "Preenche sozinho ao concluir a O.S.; a garantia conta a partir daqui.",
                })}
              </Grid>
              {/*
                Retirada (2026-11-30): a data de saída nasce sozinha ao concluir,
                então ela não diz se o cliente JÁ levou o aparelho. "Cliente
                retirou" é o que para os lembretes de retirada da régua.
              */}
              {["concluido", "garantia", "reprovado", "sem_reparo"].includes(order.status) && (
                <Grid item xs={12} sm={6}>
                  {field("Cliente retirou em", "retiradoEm", {
                    type: "datetime-local",
                    InputLabelProps: { shrink: true },
                    helperText: order.retiradoEm
                      ? "Retirado: os lembretes de retirada param."
                      : "Vazio = aguardando retirada (recebe os lembretes, se ligados).",
                    InputProps: order.retiradoEm || !savedId
                      ? undefined
                      : {
                          endAdornment: (
                            <Button
                              size="small"
                              color="primary"
                              style={{ whiteSpace: "nowrap" }}
                              onClick={() => setEntregando({ ...order, id: savedId, number: savedNumber || order.number })}
                            >
                              Registrar entrega
                            </Button>
                          ),
                        },
                  })}
                </Grid>
              )}
              {order.retiradoEm && order.conferidoPor?.name && (
                <Grid item xs={12}>
                  <Typography variant="body2" color="textSecondary">
                    Conferido na entrega por {order.conferidoPor.name}
                    {order.conferidoEm ? ` em ${new Date(order.conferidoEm).toLocaleString("pt-BR")}` : ""}.
                  </Typography>
                </Grid>
              )}
              {order.abandonadoEm && !order.retiradoEm && (
                <Grid item xs={12}>
                  <Typography variant="body2" style={{ color: "#B91C1C", fontWeight: 700 }}>
                    Abandonada em {new Date(order.abandonadoEm).toLocaleDateString("pt-BR")}: pronta e não retirada no prazo.
                  </Typography>
                </Grid>
              )}
            </Grid>

            <div className={classes.totals}>
              <Typography variant="body2">
                Serviços (mão de obra): {formatMoney(subtotalServicos)} · Peças:{" "}
                {formatMoney(subtotalPecas)}
              </Typography>
              <Typography variant="body2">
                Subtotal: {formatMoney(subtotal)}
              </Typography>
              {toNumber(order.discount) > 0 && (
                <Typography variant="body2">
                  Desconto: - {formatMoney(order.discount)}
                </Typography>
              )}
              <Typography className={classes.total}>
                Total: {formatMoney(total)}
              </Typography>
            </div>

            {/* NFS-e: só aparece onde a empresa tem a configuração fiscal. */}
            {serviceOrderId && <NfseDaOs serviceOrderId={serviceOrderId} />}
          </>
        )}
      </DialogContent>

      <DialogActions className={classes.acoesDaOs}>
        <Button
          className={classes.acaoSecundaria}
          title="Gerar PDF"
          aria-label="Gerar PDF"
          onClick={handlePdf}
          disabled={saving || sending || loading}
          startIcon={<PictureAsPdfIcon />}
        >
          <span className={classes.textoAcao}>Gerar PDF</span>
        </Button>
        <Button
          className={classes.acaoSecundaria}
          title="Imprimir etiqueta"
          aria-label="Imprimir etiqueta"
          onClick={handleEtiqueta}
          disabled={saving || sending || loading}
          startIcon={<PrintOutlinedIcon />}
        >
          <span className={classes.textoAcao}>Imprimir etiqueta</span>
        </Button>
        {/*
          O link publico e o mesmo que vai na mensagem automatica ({{link}}).
          Copiar aqui serve para quem quer mandar a mao — por outro canal, ou
          de novo.
        */}
        {!!order.publicToken && (
          <Button
            className={classes.acaoSecundaria}
            title="Copiar link do cliente"
            aria-label="Copiar link do cliente"
            onClick={copiarLink}
            disabled={loading}
            startIcon={<LinkOutlinedIcon />}
          >
            <span className={classes.textoAcao}>Copiar link do cliente</span>
          </Button>
        )}
        <Button
          className={classes.acaoSecundaria}
          title="Enviar ao cliente"
          aria-label="Enviar ao cliente"
          onClick={handleSend}
          disabled={saving || sending || loading}
          startIcon={
            sending ? <CircularProgress size={16} /> : <SendIcon />
          }
        >
          <span className={classes.textoAcao}>Enviar ao cliente</span>
        </Button>
        <div style={{ flex: 1 }} />
        <Button onClick={onClose} disabled={saving || sending} color="secondary">
          Cancelar
        </Button>
        <Button
          onClick={handleSave}
          disabled={saving || sending || loading}
          color="primary"
          variant="contained"
        >
          {saving ? <CircularProgress size={20} /> : "Salvar"}
        </Button>
      </DialogActions>

      <ServiceOrderSendResult
        resultado={resultadoDoEnvio}
        onClose={() => setResultadoDoEnvio(null)}
      />

      <ServiceOrderLabelModal
        order={etiquetaOrder}
        onClose={() => setEtiquetaOrder(null)}
      />
      <ServiceOrderEntregaDialog
        order={entregando}
        onClose={() => setEntregando(null)}
        onEntregue={(data) => {
          setOrder((prev) => ({
            ...prev,
            retiradoEm: paraInputDataHora(data.retiradoEm),
            conferidoPor: data.conferidoPor || null,
            conferidoEm: data.conferidoEm || null,
          }));
          if (onSaved) onSaved(data);
        }}
      />
    </Dialog>
  );
};

export default ServiceOrderModal;
