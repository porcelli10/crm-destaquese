import React, { useContext, useEffect, useState, useCallback } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import AddIcon from "@material-ui/icons/Add";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { comDdiDoBrasil } from "../../helpers/numeroBrasileiro";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";

const useStyles = makeStyles((theme) => ({
  linha: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "center",
    marginBottom: theme.spacing(1),
  },
  secao: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(2.5),
    marginBottom: theme.spacing(1),
  },
  ajuda: {
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca,
    marginTop: theme.spacing(0.5),
    marginBottom: theme.spacing(1),
  },
  cor: {
    width: 44,
    height: 36,
    padding: 0,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 4,
    cursor: "pointer",
    background: "none",
  },
}));

/**
 * As fatias com que uma roleta nova nasce.
 *
 * Não é enfeite: a alternativa é o admin encarar uma lista vazia e ter de
 * inventar do zero a distribuição de pesos — que é justamente a parte em que
 * errar custa dinheiro. É a mesma ideia dos modelos de pipeline do Kanban.
 *
 * Os pesos contam uma história de propósito: 60% de desconto pequeno, 25% de
 * médio, 10% de brinde, 5% do prêmio bom com estoque limitado.
 */
const FATIAS_SUGERIDAS = [
  { label: "5% de desconto", weight: 60, color: "#682EE3", stock: "" },
  { label: "10% de desconto", weight: 25, color: "#00897B", stock: "" },
  { label: "Brinde surpresa", weight: 10, color: "#EF6C00", stock: "" },
  { label: "15% de desconto", weight: 5, color: "#C62828", stock: "" },
  {
    label: "Não foi dessa vez",
    weight: 0,
    color: "#6B6B6B",
    stock: "",
    isLose: true,
  },
];

/*
 * O texto que a pessoa lê antes de girar — e a base legal do que se faz com o
 * dado depois.
 *
 * A frase original dizia "seus dados não são vendidos a terceiros" e falava só
 * em WhatsApp. Enviar o telefone para um público personalizado da Meta não é
 * venda, mas É compartilhamento com terceiro para publicidade: o texto antigo
 * não cobria isso e chegava a sugerir o contrário. Coletar dizendo uma coisa e
 * usar para outra é o defeito, não a palavra escolhida.
 *
 * "não vendemos" ficou, porque continua verdade e é o que a pessoa quer saber.
 * O que entrou foi o uso real, com nome: anúncios nas plataformas.
 */
const CONSENTIMENTO_PADRAO =
  "Ao girar, você concorda em receber contato e ofertas desta loja pelo WhatsApp " +
  "e que seus dados sejam usados para mostrar anúncios da loja em plataformas " +
  "como Meta (Facebook e Instagram) e Google, sempre de forma criptografada. " +
  "Não vendemos seus dados, e você pode pedir a exclusão a qualquer momento.";

const VAZIO = {
  name: "",
  title: "Gire e ganhe!",
  subtitle: "Preencha seus dados e gire a roleta.",
  consentText: CONSENTIMENTO_PADRAO,
  whatsappMessage:
    "Olá! Ganhei {{premio}} na roleta e quero resgatar. Meu cupom é {{cupom}}",
  redeemPhone: "",
  primaryColor: "#682EE3",
  requireEmail: true,
  googleReviewEnabled: false,
  googleReviewUrl: "",
  googleReviewWaitSeconds: "30",
  cooldownHours: "",
  couponValidityDays: 30,
  pipelineId: "",
  tagId: "",
  whatsappId: "",
  active: true,
};

const RouletteModal = ({ open, onClose, rouletteId, onSaved }) => {
  const classes = useStyles();

  const [dados, setDados] = useState(VAZIO);
  const [fatias, setFatias] = useState(FATIAS_SUGERIDAS);
  const [colunas, setColunas] = useState([]);
  const [funis, setFunis] = useState([]);

  /*
   * As conexões saem do CONTEXTO, que o `WhatsAppsProvider` já carregou uma
   * vez para a sessão inteira. Buscar aqui custaria uma chamada a `/whatsapp`
   * a cada abertura do modal — e aquela rota devolve a LINHA INTEIRA da
   * conexão, `session` e tokens inclusive. O seletor precisa de dois campos.
   */
  const { whatsApps } = useContext(WhatsAppsContext);
  const [salvando, setSalvando] = useState(false);

  const campo = (chave) => (e) =>
    setDados((atual) => ({ ...atual, [chave]: e.target.value }));

  /*
   * As colunas do funil escolhido — e só elas.
   *
   * Antes a lista vinha inteira, de todos os funis, sem dizer de qual é cada
   * uma: numa empresa com dois quadros usando "Fechado" ou "Suporte", o admin
   * escolhia às cegas e só descobria o erro procurando o card no lugar errado.
   *
   * Sem funil escolhido valem as colunas do PADRÃO, que é para onde o lead vai
   * de fato quando ninguém escolhe nada — a mesma régua do `ListTicketsService
   * Kanban`. O `isDefault` vem calculado do servidor, e não guardado, para os
   * dois lados não discordarem sobre quem é o padrão.
   */
  const funilEfetivo =
    dados.pipelineId || funis.find((f) => f.isDefault)?.id || null;

  const colunasDoFunil = funilEfetivo
    ? colunas.filter((c) => String(c.pipelineId || "") === String(funilEfetivo))
    : // Empresa sem nenhum funil cadastrado: cai no comportamento de antes de
      // os funis existirem, com a lista inteira.
      colunas;


  useEffect(() => {
    if (!open) return;

    (async () => {
      try {
        // Só as colunas de Kanban: uma etiqueta comum de contato não é etapa
        // de funil, e oferecê-la aqui faria o lead nascer numa marcação que o
        // quadro não desenha.
        const { data: tags } = await api.get("/tags/list");
        setColunas((tags || []).filter((t) => t.kanban === 1));
      } catch (err) {
        toastError(err);
      }

      try {
        const { data: pipelines } = await api.get("/pipelines");
        setFunis(pipelines || []);
      } catch (err) {
        // O seletor de funil é acessório: sem ele a campanha cai no quadro
        // padrão da empresa, que é o comportamento de antes de existirem
        // funis. Derrubar o modal inteiro por causa dele seria pior.
        setFunis([]);
      }
    })();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (!rouletteId) {
      setDados(VAZIO);
      setFatias(FATIAS_SUGERIDAS);
      return;
    }

    (async () => {
      try {
        const { data } = await api.get(`/roulettes/${rouletteId}`);
        setDados({
          name: data.name || "",
          title: data.title || "",
          subtitle: data.subtitle || "",
          consentText: data.consentText || "",
          whatsappMessage: data.whatsappMessage || "",
          redeemPhone: data.redeemPhone || "",
          primaryColor: data.primaryColor || "#682EE3",
          requireEmail: !!data.requireEmail,
          googleReviewEnabled: !!data.googleReviewEnabled,
          googleReviewUrl: data.googleReviewUrl || "",
          googleReviewWaitSeconds:
            data.googleReviewWaitSeconds === null ||
            data.googleReviewWaitSeconds === undefined
              ? "30"
              : String(data.googleReviewWaitSeconds),
          // Nulo é "uma vez só, para sempre" e o campo vazio diz isso. Um zero
          // aqui significaria "sem espera nenhuma", que é o oposto.
          cooldownHours:
            data.cooldownHours === null ? "" : String(data.cooldownHours),
          couponValidityDays:
            data.couponValidityDays === null
              ? ""
              : String(data.couponValidityDays),
          pipelineId: data.pipelineId || "",
          tagId: data.tagId || "",
          whatsappId: data.whatsappId || "",
          active: !!data.active,
        });
        setFatias(
          (data.prizes || [])
            .sort((a, b) => a.position - b.position)
            .map((p) => ({
              id: p.id,
              label: p.label,
              weight: p.weight,
              color: p.color,
              stock: p.stock === null ? "" : String(p.stock),
              isLose: !!p.isLose,
              active: p.active !== false,
              // Só para a tela mostrar quanto já saiu — não volta no salvar.
              stockUsed: p.stockUsed,
            }))
        );
      } catch (err) {
        toastError(err);
        onClose();
      }
    })();
  }, [open, rouletteId, onClose]);

  const mudarFatia = (i, chave, valor) =>
    setFatias((atual) =>
      atual.map((f, idx) => (idx === i ? { ...f, [chave]: valor } : f))
    );

  const salvar = useCallback(async () => {
    setSalvando(true);

    try {
      const corpo = {
        ...dados,
        redeemPhone: dados.redeemPhone ? comDdiDoBrasil(dados.redeemPhone) : "",
        // Campo vazio vira NULO, nunca zero: "uma vez só" e "sem espera" são
        // coisas opostas, e o zero diria a errada.
        cooldownHours: dados.cooldownHours === "" ? null : Number(dados.cooldownHours),
        googleReviewWaitSeconds:
          dados.googleReviewWaitSeconds === ""
            ? 30
            : Number(dados.googleReviewWaitSeconds),
        couponValidityDays:
          dados.couponValidityDays === "" ? null : Number(dados.couponValidityDays),
        pipelineId: dados.pipelineId || null,
        tagId: dados.tagId || null,
        whatsappId: dados.whatsappId || null,
        prizes: fatias.map((f) => ({
          id: f.id,
          label: f.label,
          weight: Number(f.weight) || 0,
          color: f.color,
          stock: f.stock === "" ? null : Number(f.stock),
          isLose: !!f.isLose,
          active: f.active !== false,
        })),
      };

      if (rouletteId) {
        await api.put(`/roulettes/${rouletteId}`, corpo);
      } else {
        await api.post("/roulettes", corpo);
      }

      toast.success("Roleta salva.");
      onSaved();
      onClose();
    } catch (err) {
      // O modal NÃO fecha na falha: fechando, o admin veria a tela mudar e
      // acreditaria ter salvo uma campanha que continua como estava.
      toastError(err);
    } finally {
      setSalvando(false);
    }
  }, [dados, fatias, rouletteId, onSaved, onClose]);

  /*
   * A chance de cada fatia, calculada na tela a partir dos pesos.
   *
   * O peso é relativo, e sozinho não diz nada a quem está montando a promoção:
   * "peso 5" não responde "de quantos em quantos clientes eu entrego este
   * brinde?". A porcentagem responde — e é ela que faz o admin perceber que
   * pôs o prêmio caro para sair uma vez a cada três.
   */
  const totalDePesos = fatias
    .filter((f) => !f.isLose && f.active !== false)
    .reduce((soma, f) => soma + (Number(f.weight) || 0), 0);

  const chance = (f) => {
    if (f.isLose) return "resto";
    if (!totalDePesos) return "—";
    const p = ((Number(f.weight) || 0) / totalDePesos) * 100;
    return p >= 1 ? `${p.toFixed(0)}%` : `${p.toFixed(1)}%`;
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>{rouletteId ? "Editar roleta" : "Nova roleta"}</DialogTitle>

      <DialogContent dividers>
        <div className={classes.linha}>
          <TextField
            label="Nome da campanha"
            helperText="Só você vê. Ex.: Balcão da loja"
            variant="outlined"
            size="small"
            fullWidth
            value={dados.name}
            onChange={campo("name")}
          />
          <FormControlLabel
            control={
              <Switch
                checked={dados.active}
                onChange={(e) =>
                  setDados((a) => ({ ...a, active: e.target.checked }))
                }
                color="primary"
              />
            }
            label="Ativa"
          />
        </div>

        <div className={classes.secao}>A página que o cliente vê</div>

        <div className={classes.linha}>
          <TextField
            label="Título"
            variant="outlined"
            size="small"
            fullWidth
            value={dados.title}
            onChange={campo("title")}
          />
          <Tooltip title="Cor de destaque da página">
            <input
              type="color"
              className={classes.cor}
              value={dados.primaryColor}
              onChange={campo("primaryColor")}
            />
          </Tooltip>
        </div>

        <TextField
          label="Subtítulo"
          variant="outlined"
          size="small"
          fullWidth
          value={dados.subtitle}
          onChange={campo("subtitle")}
          style={{ marginBottom: 8 }}
        />

        <TextField
          label="Aviso de consentimento (LGPD)"
          variant="outlined"
          size="small"
          fullWidth
          multiline
          minRows={2}
          value={dados.consentText}
          onChange={campo("consentText")}
        />
        <Typography className={classes.ajuda}>
          Aparece embaixo do botão. Quem responde pelo uso dos dados é a loja —
          por isso o texto é seu.
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={dados.requireEmail}
              onChange={(e) =>
                setDados((a) => ({ ...a, requireEmail: e.target.checked }))
              }
              color="primary"
            />
          }
          label="Pedir e-mail"
        />
        <Typography className={classes.ajuda}>
          O CRM ainda não envia e-mail: o campo serve para exportar a lista.
          Cada campo a mais no balcão custa cadastro.
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={dados.googleReviewEnabled}
              onChange={(e) =>
                setDados((a) => ({
                  ...a,
                  googleReviewEnabled: e.target.checked,
                }))
              }
              color="primary"
            />
          }
          label="Pedir avaliação no Google antes do cadastro"
        />
        {dados.googleReviewEnabled ? (
          <>
            <TextField
              label="Link de avaliação do Google"
              variant="outlined"
              size="small"
              fullWidth
              placeholder="g.page/r/SEU_CODIGO/review"
              value={dados.googleReviewUrl}
              onChange={campo("googleReviewUrl")}
            />
            <TextField
              label="Espera antes de perguntar se avaliou (segundos)"
              variant="outlined"
              size="small"
              type="number"
              fullWidth
              inputProps={{ min: 0, max: 600 }}
              value={dados.googleReviewWaitSeconds}
              onChange={campo("googleReviewWaitSeconds")}
            />
            <Typography className={classes.ajuda}>
              O cliente vê o convite antes do cadastro; o toque abre o Google
              numa aba nova. Ao voltar, ele só vê a pergunta "Você conseguiu
              nos avaliar?" depois dessa espera — quem fecha a aba na hora
              continua no convite. "Sim" libera o cadastro; "Não" volta ao
              convite. Não há como conferir a avaliação de verdade, e o prêmio
              não fica preso a ela. 0 pergunta na hora. Pegue o link em Perfil
              da Empresa no Google › Peça avaliações. Pode colar sem o
              "https://".
            </Typography>
          </>
        ) : (
          <Typography className={classes.ajuda}>
            Desligado, o cliente cai direto no cadastro para girar.
          </Typography>
        )}

        <div className={classes.secao}>As fatias</div>

        {fatias.map((f, i) => (
          <div className={classes.linha} key={f.id || `nova-${i}`}>
            <input
              type="color"
              className={classes.cor}
              value={f.color}
              onChange={(e) => mudarFatia(i, "color", e.target.value)}
            />
            <TextField
              label="Prêmio"
              variant="outlined"
              size="small"
              fullWidth
              value={f.label}
              onChange={(e) => mudarFatia(i, "label", e.target.value)}
            />
            <TextField
              label="Peso"
              variant="outlined"
              size="small"
              type="number"
              style={{ width: 90 }}
              disabled={f.isLose}
              value={f.isLose ? "" : f.weight}
              onChange={(e) => mudarFatia(i, "weight", e.target.value)}
            />
            <Tooltip title="Chance de sair, calculada a partir dos pesos">
              <span style={{ width: 52, fontSize: "0.8125rem", opacity: 0.75 }}>
                {chance(f)}
              </span>
            </Tooltip>
            <Tooltip title="Quantos existem. Vazio = ilimitado.">
              <TextField
                label="Estoque"
                variant="outlined"
                size="small"
                type="number"
                style={{ width: 110 }}
                disabled={f.isLose}
                value={f.isLose ? "" : f.stock}
                onChange={(e) => mudarFatia(i, "stock", e.target.value)}
                helperText={
                  f.stockUsed ? `${f.stockUsed} já saíram` : undefined
                }
              />
            </Tooltip>
            <Tooltip title="Remover fatia" arrow>
              <span>
                <IconButton
                  size="small"
                  aria-label="Remover fatia"
                  onClick={() =>
                    setFatias((atual) => atual.filter((_, idx) => idx !== i))
                  }
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </div>
        ))}

        <Button
          size="small"
          startIcon={<AddIcon />}
          onClick={() =>
            setFatias((atual) => [
              ...atual,
              { label: "", weight: 10, color: "#682EE3", stock: "" },
            ])
          }
        >
          Acrescentar fatia
        </Button>

        <Typography className={classes.ajuda}>
          A fatia "não foi dessa vez" não gera cupom e não desconta estoque —
          ela só sai quando nenhum prêmio está disponível.
        </Typography>

        <div className={classes.secao}>O lead e o resgate</div>

        <div className={classes.linha}>
          <TextField
            select
            label="Funil"
            variant="outlined"
            size="small"
            fullWidth
            value={dados.pipelineId}
            onChange={(e) => {
              const funil = e.target.value;
              setDados((a) => ({
                ...a,
                pipelineId: funil,
                /*
                 * Trocar de funil solta a coluna que não é dele.
                 *
                 * Mantê-la deixaria os dois campos discordando, e a
                 * discordância é silenciosa: quem manda no card é a coluna, e
                 * o lead apareceria num quadro com o painel dizendo outro. O
                 * servidor recusa esse par, mas descobrir isso só no Salvar
                 * seria trabalho jogado fora.
                 */
                tagId:
                  a.tagId &&
                  colunas.some(
                    (c) => String(c.id) === String(a.tagId) &&
                      String(c.pipelineId || "") === String(funil || "")
                  )
                    ? a.tagId
                    : "",
              }));
            }}
          >
            <MenuItem value="">Funil padrão da empresa</MenuItem>
            {funis.map((f) => (
              <MenuItem key={f.id} value={f.id}>
                {f.name}
                {f.isDefault ? " (padrão)" : ""}
                {/*
                  Dizer que o funil não tem coluna evita a pergunta seguinte:
                  foi assim que a Empresa 1 criou um funil "Roleta" vazio e
                  ficou sem entender por que não aparecia coluna para escolher.
                */}
                {f.columns === 0 ? " — sem colunas" : ""}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Coluna do funil"
            variant="outlined"
            size="small"
            fullWidth
            value={dados.tagId}
            onChange={campo("tagId")}
          >
            <MenuItem value="">
              {dados.pipelineId
                ? "Nenhuma (primeira raia deste funil)"
                : "Nenhuma (raia padrão do quadro)"}
            </MenuItem>
            {colunasDoFunil.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Conexão do atendimento"
            variant="outlined"
            size="small"
            fullWidth
            value={dados.whatsappId}
            onChange={campo("whatsappId")}
          >
            <MenuItem value="">Padrão da empresa</MenuItem>
            {(whatsApps || []).map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            ))}
          </TextField>
        </div>

        <div className={classes.linha}>
          <TextField
            label="WhatsApp do resgate"
            helperText="Com DDD. Vazio = a tela mostra só o código."
            variant="outlined"
            size="small"
            fullWidth
            value={dados.redeemPhone}
            onChange={campo("redeemPhone")}
          />
          <TextField
            label="Girar de novo após (horas)"
            helperText="Vazio = uma vez por pessoa, para sempre"
            variant="outlined"
            size="small"
            type="number"
            fullWidth
            value={dados.cooldownHours}
            onChange={campo("cooldownHours")}
          />
          <TextField
            label="Cupom vale por (dias)"
            helperText="Vazio = não vence"
            variant="outlined"
            size="small"
            type="number"
            fullWidth
            value={dados.couponValidityDays}
            onChange={campo("couponValidityDays")}
          />
        </div>

        <TextField
          label="Mensagem do botão Resgatar no WhatsApp"
          variant="outlined"
          size="small"
          fullWidth
          multiline
          minRows={2}
          value={dados.whatsappMessage}
          onChange={campo("whatsappMessage")}
        />
        <Typography className={classes.ajuda}>
          {"{{cupom}}"} e {"{{premio}}"} são trocados na hora. É esta frase que
          o cliente envia — e é por ela que o CRM reconhece de qual campanha o
          lead veio.
        </Typography>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} disabled={salvando}>
          Cancelar
        </Button>
        <Button
          onClick={salvar}
          color="primary"
          variant="contained"
          disabled={salvando}
        >
          {salvando ? "Salvando…" : "Salvar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default RouletteModal;
