import React, { useEffect, useState } from "react";
import { makeStyles } from "@material-ui/core/styles";
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Grid,
  IconButton,
  Radio,
  RadioGroup,
  TextField,
  Tooltip,
  Typography,
} from "@material-ui/core";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { LuImagePlus, LuTrash2, LuEye } from "react-icons/lu";
import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import JanelaDoComunicado from "./JanelaDoComunicado";
import { urlDaImagem } from "./ConteudoDoComunicado";

/*
 * Criar e editar um comunicado do sistema. Salvar NÃO publica: o comunicado
 * fica "aguardando aprovação" até alguém clicar em Aprovar e publicar na
 * lista. A pré-visualização usa a mesma janela que o cliente vai ver.
 */

const LIMITE_TEXTO = 4000;

const useStyles = makeStyles((theme) => ({
  dica: {
    fontSize: 12,
    color: theme.palette.tintaFraca || theme.palette.text.secondary,
    marginTop: 4,
  },
  imagem: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1.5),
  },
  miniatura: {
    width: 96,
    height: 60,
    objectFit: "cover",
    borderRadius: 6,
    border: `1px solid ${theme.palette.borda || theme.palette.divider}`,
  },
  secao: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaSuave || theme.palette.text.secondary,
    marginTop: theme.spacing(1),
  },
}));

const vazio = {
  title: "",
  text: "",
  ctaLabel: "",
  ctaUrl: "",
  companyIds: null,
  onlyAdmins: false,
};

const EditorDoComunicado = ({ open, comunicado, onClose, onSalvo }) => {
  const classes = useStyles();
  const [form, setForm] = useState(vazio);
  const [publico, setPublico] = useState("todas");
  const [empresas, setEmpresas] = useState([]);
  const [podeEscolherEmpresas, setPodeEscolherEmpresas] = useState(true);
  const [arquivo, setArquivo] = useState(null);
  const [previa, setPrevia] = useState(null);
  const [imagemAtual, setImagemAtual] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [mostrarPrevia, setMostrarPrevia] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      ...vazio,
      ...(comunicado || {}),
      ctaLabel: comunicado?.ctaLabel || "",
      ctaUrl: comunicado?.ctaUrl || "",
    });
    setPublico(comunicado?.companyIds?.length ? "escolher" : "todas");
    setArquivo(null);
    setPrevia(null);
    setImagemAtual(comunicado?.mediaPath || null);
  }, [open, comunicado]);

  useEffect(() => {
    if (!open || empresas.length) return;
    api
      .get("/companies/list")
      .then(({ data }) => setEmpresas((data || []).map((c) => ({ id: c.id, name: c.name }))))
      .catch(() => setPodeEscolherEmpresas(false));
  }, [open, empresas.length]);

  useEffect(() => () => previa && URL.revokeObjectURL(previa), [previa]);

  const campo = (nome) => (e) => setForm((f) => ({ ...f, [nome]: e.target.value }));

  const escolherArquivo = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) {
      toast.error("Use uma imagem PNG, JPG, WEBP ou GIF.");
      return;
    }
    if (f.size > 3 * 1024 * 1024) {
      toast.error("A imagem passa de 3 MB.");
      return;
    }
    setArquivo(f);
    setPrevia(URL.createObjectURL(f));
  };

  const removerImagem = async () => {
    if (arquivo) {
      setArquivo(null);
      setPrevia(null);
      return;
    }
    if (!comunicado?.id || !imagemAtual) return;
    try {
      await api.delete(`/announcements/${comunicado.id}/media-upload`);
      setImagemAtual(null);
      onSalvo && onSalvo();
    } catch (err) {
      toastError(err);
    }
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const corpo = {
        title: form.title,
        text: form.text,
        ctaLabel: form.ctaLabel,
        ctaUrl: form.ctaUrl,
        onlyAdmins: form.onlyAdmins,
        companyIds: publico === "escolher" ? form.companyIds || [] : null,
      };
      if (publico === "escolher" && !(form.companyIds || []).length) {
        toast.error("Escolha ao menos uma empresa, ou marque Todas.");
        setSalvando(false);
        return;
      }
      const { data } = comunicado?.id
        ? await api.put(`/announcements/${comunicado.id}`, corpo)
        : await api.post("/announcements", corpo);
      if (arquivo) {
        const fd = new FormData();
        fd.append("file", arquivo);
        await api.post(`/announcements/${data.id}/media-upload`, fd);
      }
      toast.success(
        comunicado?.id ? "Comunicado salvo." : "Comunicado criado — aguardando aprovação."
      );
      onSalvo && onSalvo();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const imagemNaTela = previa || urlDaImagem(imagemAtual);
  const empresasEscolhidas = empresas.filter((e) => (form.companyIds || []).includes(e.id));

  return (
    <>
      <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
        <DialogTitle>{comunicado?.id ? "Editar comunicado" : "Novo comunicado"}</DialogTitle>
        <DialogContent dividers>
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <TextField
                label="Título"
                variant="outlined"
                size="small"
                fullWidth
                value={form.title}
                onChange={campo("title")}
                inputProps={{ maxLength: 120 }}
                placeholder="Ex.: Agora o CRM avisa quando o cliente some no meio do orçamento"
              />
            </Grid>
            <Grid item xs={12}>
              <TextField
                label="Texto"
                variant="outlined"
                fullWidth
                multiline
                minRows={9}
                value={form.text}
                onChange={campo("text")}
                inputProps={{ maxLength: LIMITE_TEXTO }}
                placeholder={
                  "Comece pelo ganho para o cliente, não pela tela.\n\n" +
                  "Como usar:\n- passo 1\n- passo 2\n\n**Dica:** feche com o próximo passo."
                }
              />
              <div className={classes.dica}>
                Linha em branco separa parágrafos · "- " no começo vira lista ·
                **texto** fica em negrito · {form.text.length}/{LIMITE_TEXTO}
              </div>
            </Grid>

            <Grid item xs={12}>
              <div className={classes.secao}>Imagem (opcional)</div>
              <div className={classes.imagem}>
                {imagemNaTela && <img src={imagemNaTela} alt="" className={classes.miniatura} />}
                <Button component="label" variant="outlined" color="primary" startIcon={<LuImagePlus />}>
                  {imagemNaTela ? "Trocar imagem" : "Escolher imagem"}
                  <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={escolherArquivo} />
                </Button>
                {imagemNaTela && (
                  <Tooltip title="Remover imagem">
                    <IconButton aria-label="Remover imagem" onClick={removerImagem}>
                      <LuTrash2 size={18} />
                    </IconButton>
                  </Tooltip>
                )}
              </div>
            </Grid>

            <Grid item xs={12}>
              <div className={classes.secao}>Botão (opcional)</div>
            </Grid>
            <Grid item xs={12} sm={5}>
              <TextField
                label="Texto do botão"
                variant="outlined"
                size="small"
                fullWidth
                value={form.ctaLabel}
                onChange={campo("ctaLabel")}
                inputProps={{ maxLength: 40 }}
                placeholder="Ver como funciona"
              />
            </Grid>
            <Grid item xs={12} sm={7}>
              <TextField
                label="Link"
                variant="outlined"
                size="small"
                fullWidth
                value={form.ctaUrl}
                onChange={campo("ctaUrl")}
                placeholder="/kanban ou https://..."
                helperText="Uma tela do painel (começa com /) ou um endereço https://"
              />
            </Grid>

            <Grid item xs={12}>
              <div className={classes.secao}>Quem recebe</div>
              <RadioGroup row value={publico} onChange={(e) => setPublico(e.target.value)}>
                <FormControlLabel value="todas" control={<Radio color="primary" />} label="Todas as empresas" />
                <FormControlLabel
                  value="escolher"
                  control={<Radio color="primary" />}
                  label="Só algumas empresas"
                  disabled={!podeEscolherEmpresas}
                />
              </RadioGroup>
              {publico === "escolher" && (
                <Autocomplete
                  multiple
                  options={empresas}
                  value={empresasEscolhidas}
                  getOptionLabel={(o) => `${o.name} (${o.id})`}
                  onChange={(e, v) => setForm((f) => ({ ...f, companyIds: v.map((x) => x.id) }))}
                  renderInput={(params) => (
                    <TextField {...params} variant="outlined" size="small" label="Empresas" />
                  )}
                />
              )}
              <FormControlLabel
                control={
                  <Checkbox
                    color="primary"
                    checked={Boolean(form.onlyAdmins)}
                    onChange={(e) => setForm((f) => ({ ...f, onlyAdmins: e.target.checked }))}
                  />
                }
                label="Só para administradores (novidade de configuração)"
              />
            </Grid>
            {comunicado?.approvalStatus === "aprovado" && (
              <Grid item xs={12}>
                <Typography variant="body2" style={{ color: "#B45309" }}>
                  Este comunicado já está publicado: a edição vale na hora para
                  quem abrir de novo. Quem já clicou em "Entendi" não vê a janela
                  outra vez.
                </Typography>
              </Grid>
            )}
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMostrarPrevia(true)} startIcon={<LuEye />} color="primary">
            Pré-visualizar
          </Button>
          <div style={{ flex: 1 }} />
          <Button onClick={onClose} disabled={salvando}>
            Cancelar
          </Button>
          <Button variant="contained" color="primary" onClick={salvar} disabled={salvando}>
            {comunicado?.id ? "Salvar" : "Criar (vai para aprovação)"}
          </Button>
        </DialogActions>
      </Dialog>
      <JanelaDoComunicado
        open={mostrarPrevia}
        comunicado={{ ...form, mediaPath: imagemAtual, previewImage: previa, title: form.title || "(sem título)" }}
        onFechar={() => setMostrarPrevia(false)}
        onEntendi={() => setMostrarPrevia(false)}
        onBotao={() => toast.info(`O botão abriria: ${form.ctaUrl}`)}
        rotuloDoSelo="Pré-visualização"
        textoFechar="Lembrar depois"
      />
    </>
  );
};

export default EditorDoComunicado;
