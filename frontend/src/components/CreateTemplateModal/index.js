import React, { useState, useEffect, useMemo, useContext } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { limparCacheDeTemplates } from "../TemplatePicker";
import { AuthContext } from "../../context/Auth/AuthContext";
import { MODELOS_DE_TEMPLATE, aplicarModelo } from "../../helpers/modelosDeTemplate";
import {
  formatoDoArquivo,
  erroDoArquivoDeCabecalho,
  rotuloDoFormato,
} from "../../helpers/midiaDeTemplate";
import {
  MAX_BOTOES,
  MAX_CARACTERES_BOTAO,
  normalizarTextoDoBotao,
  erroDosBotoes,
  montarComponenteDeBotoes,
} from "../../helpers/botoesDeTemplate";
import { erroDoCarrossel, montarComponentesDoCarrossel } from "../../helpers/carrosselDeTemplate";
import CarrosselEditor, { carrosselVazio } from "./CarrosselEditor";

const useStyles = makeStyles((theme) => ({
  field: {
    marginBottom: theme.spacing(2),
  },
  secao: {
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(1),
  },
  linhaDoBotao: {
    display: "flex",
    alignItems: "flex-start",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  hint: {
    display: "block",
    marginTop: -theme.spacing(1),
    marginBottom: theme.spacing(2),
    color: theme.palette.text.secondary,
  },
  /**
   * A linha do anexo: botão e nome do arquivo lado a lado, centrados.
   * O nome do arquivo ia num `marginLeft` solto e subia pela linha de base do
   * botão; e a dica usava a classe `hint`, que tem margem superior NEGATIVA
   * (existe para colar a dica no campo de cima) — dentro deste bloco ela puxava
   * o texto para CIMA do botão. Por isso a dica daqui tem classe própria.
   */
  linhaDoArquivo: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: theme.spacing(1),
  },
  dicaDoArquivo: {
    display: "block",
    marginTop: theme.spacing(1),
    color: theme.palette.text.secondary,
  },
}));

const LANGUAGES = [
  { code: "pt_BR", label: "Português (BR)" },
  { code: "en_US", label: "English (US)" },
  { code: "es_ES", label: "Español (ES)" },
  { code: "es", label: "Español" },
];

// nome do template: minúsculas, apenas letras/números/underscore
const normalizeName = (v) =>
  v.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_");

// `initialWhatsappId`: a tela de Templates já sabe a conexão que a pessoa
// está olhando; sem isso ela escolheria de novo no modal.
const CreateTemplateModal = ({ open, onClose, onCreated, initialWhatsappId }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  // Modelo pronto escolhido ("" = em branco). Só PREENCHE o formulário: tudo
  // continua editável, e o que vai para a Meta é o que estiver nos campos.
  const [modelo, setModelo] = useState("");
  const [connections, setConnections] = useState([]);
  const [whatsappId, setWhatsappId] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("UTILITY");
  const [language, setLanguage] = useState("pt_BR");
  // Cabeçalho: nenhum, texto, ou mídia (foto/vídeo/PDF). Mídia exige upload
  // prévio na Meta — ver helpers/midiaDeTemplate e o upload-sample no backend.
  const [headerTipo, setHeaderTipo] = useState("none");
  const [headerText, setHeaderText] = useState("");
  const [arquivo, setArquivo] = useState(null);
  const [body, setBody] = useState("");
  const [footer, setFooter] = useState("");
  const [examples, setExamples] = useState({});
  // Botões de resposta rápida ("Aceitar", "Encerrar"…). Lista de textos; vazio
  // = template sem botão, que é como era antes desta seção existir.
  const [buttons, setButtons] = useState([]);
  // "padrao" = cabeçalho/corpo/rodapé/botões; "carrossel" = texto principal +
  // 2 a 10 cards com imagem ou vídeo (ver helpers/carrosselDeTemplate).
  const [formato, setFormato] = useState("padrao");
  const [carrossel, setCarrossel] = useState(carrosselVazio);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setWhatsappId(initialWhatsappId || "");
    setModelo("");
    setName("");
    setCategory("UTILITY");
    setLanguage("pt_BR");
    setHeaderTipo("none");
    setHeaderText("");
    setArquivo(null);
    setBody("");
    setFooter("");
    setExamples({});
    setButtons([]);
    setFormato("padrao");
    setCarrossel(carrosselVazio());

    const fetchConnections = async () => {
      try {
        const { data } = await api.get("/official-connections");
        // a rota já devolve só os canais que suportam template (official e iaSolution)
        const conns = data || [];
        setConnections(conns);
        if (conns.length === 1) setWhatsappId(conns[0].id);
      } catch (err) {
        toastError(err);
      }
    };
    fetchConnections();
  }, [open, initialWhatsappId]);

  // variáveis {{1}}, {{2}} ... presentes no corpo
  const variables = useMemo(() => {
    const found = [...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1]);
    return [...new Set(found)].sort((a, b) => Number(a) - Number(b));
  }, [body]);

  // `amostra` = { handle, format, fileName } devolvido pelo upload; só existe
  // quando o cabeçalho é de mídia.
  // O cabeçalho de mídia depende da Resumable Upload API da Meta, que existe no
  // canal OFICIAL. No `iasolution` a criação passa pelo Hub do parceiro e não
  // está verificado que ele aceita o handle — oferecer ali daria template
  // reprovado (ou erro na cara do cliente) sem explicação. Quando o Hub for
  // confirmado, é só tirar esta guarda.
  const canalDaConexao = (connections.find((c) => c.id === whatsappId) || {}).channel;
  const permiteMidia = canalDaConexao !== "iasolution";

  const buildComponents = (amostra) => {
    const components = [];

    if (headerTipo === "media" && amostra) {
      components.push({
        type: "HEADER",
        format: amostra.format,
        example: { header_handle: [amostra.handle] },
      });
    } else if (headerTipo === "text" && headerText.trim()) {
      components.push({
        type: "HEADER",
        format: "TEXT",
        text: headerText.trim(),
      });
    }

    const bodyComp = { type: "BODY", text: body.trim() };
    if (variables.length) {
      bodyComp.example = {
        body_text: [variables.map((v) => (examples[v] || "").trim() || `exemplo${v}`)],
      };
    }
    components.push(bodyComp);

    if (footer.trim()) {
      components.push({ type: "FOOTER", text: footer.trim() });
    }

    // BUTTONS vai por último, como a Meta espera; sem botão, o componente nem
    // entra (um BUTTONS vazio a Graph API recusa).
    const botoes = montarComponenteDeBotoes(buttons);
    if (botoes) components.push(botoes);

    return components;
  };

  // O carrossel só tem mídia, e a mídia depende da Resumable Upload API do canal
  // oficial: na iasolution ele não é oferecido, pelo mesmo motivo do cabeçalho.
  useEffect(() => {
    if (!permiteMidia && formato === "carrossel") setFormato("padrao");
  }, [permiteMidia, formato]);

  const escolherFormato = (f) => {
    setFormato(f);
    // A Meta só aceita carrossel em Marketing.
    if (f === "carrossel") setCategory("MARKETING");
  };

  const criarCarrossel = async () => {
    const erro = erroDoCarrossel(carrossel, formatoDoArquivo);
    if (erro) {
      toast.warn(erro);
      return;
    }
    setSaving(true);
    try {
      // Um upload por card, em série: a Meta só cria o template com os handles
      // em mãos, e em paralelo uma falha no meio deixaria a ordem incerta.
      const amostras = [];
      for (const card of carrossel.cards) {
        const form = new FormData();
        form.append("file", card.arquivo);
        const { data } = await api.post("/official-templates/upload-sample", form);
        amostras.push(data);
      }
      await api.post("/official-templates/create", {
        whatsappId,
        name: normalizeName(name),
        category: "MARKETING",
        language,
        components: montarComponentesDoCarrossel(carrossel, amostras),
        // A mídia de cada card, na ordem, para o ENVIO reusar (a amostra não é
        // recuperável da Meta).
        cardFileNames: amostras.map((a) => a.fileName),
      });
      toast.success("Carrossel criado! Aguarde a aprovação da Meta.");
      limparCacheDeTemplates();
      if (onCreated) onCreated();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!permiteMidia && headerTipo === "media") {
      setHeaderTipo("none");
      setArquivo(null);
    }
  }, [permiteMidia, headerTipo]);

  // Escolher um modelo SOBRESCREVE os campos que ele define (nome, categoria,
  // idioma, corpo, exemplos) e zera cabeçalho, rodapé e botões — o modelo foi
  // escrito para passar na revisão do jeito que está. "Em branco" limpa tudo.
  const escolherModelo = (id) => {
    setModelo(id);
    const f = aplicarModelo(id, user?.company?.name);
    setName(f ? f.name : "");
    setCategory(f ? f.category : "UTILITY");
    setLanguage(f ? f.language : "pt_BR");
    setBody(f ? f.body : "");
    setExamples(f ? f.examples : {});
    // O modelo de campanha com mídia abre o cabeçalho já como "Foto, vídeo ou
    // PDF" (se a conexão permite); os outros zeram, como sempre.
    setHeaderTipo(f?.cabecalho === "media" && permiteMidia ? "media" : "none");
    setHeaderText("");
    setArquivo(null);
    setFooter("");
    setButtons(f?.buttons || []);
  };

  const setBotao = (i, texto) =>
    setButtons((bs) => bs.map((b, idx) => (idx === i ? normalizarTextoDoBotao(texto) : b)));
  const removerBotao = (i) => setButtons((bs) => bs.filter((_, idx) => idx !== i));

  const handleCreate = async () => {
    if (formato === "carrossel") {
      if (!whatsappId || !name.trim()) {
        toast.warn("Selecione a conexão e preencha o nome do template.");
        return;
      }
      await criarCarrossel();
      return;
    }
    if (!whatsappId || !name.trim() || !body.trim()) {
      toast.warn("Selecione a conexão e preencha o nome e o corpo do template.");
      return;
    }
    if (variables.some((v) => !(examples[v] || "").trim())) {
      toast.warn("Preencha um exemplo para cada variável do corpo.");
      return;
    }
    // Os modelos que dependem de dado da loja (endereço, link) trazem o campo
    // entre colchetes. Mandar assim para a Meta é reprovação certa — e o
    // texto ainda iria para o cliente com o colchete.
    if (/\[[^\]]+\]/.test(body)) {
      toast.warn("Troque o trecho entre [colchetes] pelo dado real da loja antes de enviar.");
      return;
    }
    // Erro de botão a Meta só devolve DEPOIS de mandar para aprovação, e como
    // erro genérico de `components` — avisar aqui é o que dá para consertar.
    const erroBotao = erroDosBotoes(buttons);
    if (erroBotao) {
      toast.warn(erroBotao);
      return;
    }

    if (headerTipo === "media") {
      const erroArquivo = erroDoArquivoDeCabecalho(arquivo);
      if (erroArquivo) {
        toast.warn(erroArquivo);
        return;
      }
    }

    setSaving(true);
    try {
      // 1) A mídia sobe ANTES: a Meta só cria o template com o handle em mãos, e
      // o arquivo é revisado junto com o template.
      let amostra = null;
      if (headerTipo === "media" && arquivo) {
        const form = new FormData();
        form.append("file", arquivo);
        const { data } = await api.post("/official-templates/upload-sample", form);
        amostra = data;
      }

      await api.post("/official-templates/create", {
        whatsappId,
        name: normalizeName(name),
        category,
        language,
        components: buildComponents(amostra),
        // O backend guarda este arquivo como a mídia do ENVIO (a amostra não é
        // recuperável da Meta).
        headerFileName: amostra?.fileName,
      });
      toast.success("Template criado! Aguarde a aprovação da Meta.");
      limparCacheDeTemplates();
      if (onCreated) onCreated();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Criar template</DialogTitle>
      <DialogContent dividers>
        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Conexão</InputLabel>
          <Select
            value={whatsappId}
            onChange={(e) => setWhatsappId(e.target.value)}
            label="Conexão"
          >
            {connections.length === 0 && (
              <MenuItem value="" disabled>
                Nenhuma conexão com suporte a template encontrada
              </MenuItem>
            )}
            {connections.map((conn) => (
              <MenuItem key={conn.id} value={conn.id}>
                {conn.name}
                {conn.displayPhoneNumber ? ` — ${conn.displayPhoneNumber}` : ""}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Começar de um modelo pronto</InputLabel>
          <Select
            value={modelo}
            onChange={(e) => escolherModelo(e.target.value)}
            label="Começar de um modelo pronto"
          >
            <MenuItem value="">Em branco</MenuItem>
            {MODELOS_DE_TEMPLATE.map((m) => (
              <MenuItem key={m.id} value={m.id}>
                {m.rotulo}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {modelo && (
          <Typography variant="caption" className={classes.hint}>
            {(MODELOS_DE_TEMPLATE.find((m) => m.id === modelo) || {}).descricao} Confira o
            nome da loja no texto antes de criar — dá para editar tudo abaixo.
          </Typography>
        )}

        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Formato</InputLabel>
          <Select
            value={formato}
            onChange={(e) => escolherFormato(e.target.value)}
            label="Formato"
          >
            <MenuItem value="padrao">Mensagem (texto, foto, vídeo ou PDF)</MenuItem>
            <MenuItem value="carrossel" disabled={!permiteMidia}>
              Carrossel (2 a 10 cards com imagem ou vídeo)
              {permiteMidia ? "" : " — indisponível nesta conexão"}
            </MenuItem>
          </Select>
        </FormControl>

        <TextField
          label="Nome do template"
          variant="outlined"
          fullWidth
          className={classes.field}
          value={name}
          onChange={(e) => setName(normalizeName(e.target.value))}
          helperText="Apenas minúsculas, números e _ (ex: confirmacao_pedido)"
        />

        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Categoria</InputLabel>
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            label="Categoria"
            disabled={formato === "carrossel"}
          >
            <MenuItem value="UTILITY">Utilidade (UTILITY)</MenuItem>
            <MenuItem value="MARKETING">Marketing (MARKETING)</MenuItem>
          </Select>
        </FormControl>

        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Idioma</InputLabel>
          <Select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            label="Idioma"
          >
            {LANGUAGES.map((l) => (
              <MenuItem key={l.code} value={l.code}>
                {l.label} ({l.code})
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {formato === "carrossel" && (
          <CarrosselEditor valor={carrossel} onChange={setCarrossel} />
        )}

        {formato === "padrao" && (
        <>
        <FormControl variant="outlined" fullWidth className={classes.field}>
          <InputLabel>Cabeçalho</InputLabel>
          <Select
            value={headerTipo}
            onChange={(e) => setHeaderTipo(e.target.value)}
            label="Cabeçalho"
          >
            <MenuItem value="none">Nenhum</MenuItem>
            <MenuItem value="text">Texto</MenuItem>
            <MenuItem value="media" disabled={!permiteMidia}>
              Foto, vídeo ou PDF
              {permiteMidia ? "" : " — indisponível nesta conexão"}
            </MenuItem>
          </Select>
        </FormControl>

        {headerTipo === "text" && (
          <TextField
            label="Texto do cabeçalho"
            variant="outlined"
            fullWidth
            className={classes.field}
            value={headerText}
            onChange={(e) => setHeaderText(e.target.value)}
            inputProps={{ maxLength: 60 }}
            helperText="Máximo 60 caracteres."
          />
        )}

        {headerTipo === "media" && (
          <div className={classes.field}>
            <div className={classes.linhaDoArquivo}>
              <Button variant="outlined" component="label">
                {arquivo ? "Trocar arquivo" : "Escolher arquivo"}
                <input
                  type="file"
                  hidden
                  accept="image/jpeg,image/png,video/mp4,application/pdf"
                  onChange={(e) => setArquivo(e.target.files?.[0] || null)}
                />
              </Button>
              {arquivo && (
                <Typography variant="caption" noWrap>
                  {arquivo.name} ({rotuloDoFormato(formatoDoArquivo(arquivo))})
                </Typography>
              )}
            </div>
            <Typography variant="caption" className={classes.dicaDoArquivo}>
              JPG/PNG até 5 MB, MP4 até 16 MB, PDF até 100 MB. Este arquivo é
              revisado pela Meta junto com o template e é o que sai nos envios —
              suba o definitivo, não um rascunho. O cabeçalho de mídia não aceita
              variável.
            </Typography>
          </div>
        )}

        <TextField
          label="Corpo da mensagem"
          variant="outlined"
          fullWidth
          multiline
          minRows={3}
          className={classes.field}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          helperText="Use {{1}}, {{2}}... para variáveis dinâmicas."
        />

        {variables.map((v) => (
          <TextField
            key={v}
            label={`Exemplo para a variável {{${v}}}`}
            variant="outlined"
            fullWidth
            className={classes.field}
            value={examples[v] || ""}
            onChange={(e) =>
              setExamples((prev) => ({ ...prev, [v]: e.target.value }))
            }
          />
        ))}

        <TextField
          label="Rodapé (opcional)"
          variant="outlined"
          fullWidth
          className={classes.field}
          value={footer}
          onChange={(e) => setFooter(e.target.value)}
        />

        <Typography variant="subtitle2" className={classes.secao}>
          Botões de resposta rápida (opcional)
        </Typography>
        <Typography variant="caption" className={classes.hint}>
          Até {MAX_BOTOES} botões, de {MAX_CARACTERES_BOTAO} caracteres cada (ex.: “Aceitar”,
          “Encerrar”). O clique do cliente chega como uma mensagem normal — reabre a janela de
          24h e o atendimento segue. Botão de link ou telefone é outro formato e a Meta não
          deixa misturar com estes; para esses, use o Gerenciador da Meta.
        </Typography>

        {buttons.map((texto, i) => (
          <div key={i} className={classes.linhaDoBotao}>
            <TextField
              label={`Botão ${i + 1}`}
              variant="outlined"
              fullWidth
              value={texto}
              onChange={(e) => setBotao(i, e.target.value)}
              inputProps={{ maxLength: MAX_CARACTERES_BOTAO }}
              helperText={`${texto.length}/${MAX_CARACTERES_BOTAO}`}
            />
            <Button color="secondary" onClick={() => removerBotao(i)}>
              Remover
            </Button>
          </div>
        ))}

        {buttons.length < MAX_BOTOES && (
          <Button
            color="primary"
            onClick={() => setButtons((bs) => [...bs, ""])}
            className={classes.field}
          >
            + Adicionar botão
          </Button>
        )}
        </>
        )}

        <Typography variant="caption" className={classes.hint}>
          O template é enviado para aprovação da Meta e só poderá ser usado após
          aprovado (pode levar de minutos a algumas horas).
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={saving}>
          Cancelar
        </Button>
        <Button
          onClick={handleCreate}
          color="primary"
          variant="contained"
          disabled={
            saving ||
            !whatsappId ||
            !name.trim() ||
            (formato === "padrao" && !body.trim())
          }
        >
          {saving ? <CircularProgress size={20} color="inherit" /> : "Criar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default CreateTemplateModal;
