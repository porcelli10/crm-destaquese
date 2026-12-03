import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import IconButton from "@material-ui/core/IconButton";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import RefreshOutlinedIcon from "@material-ui/icons/RefreshOutlined";
import CampaignOutlinedIcon from "@material-ui/icons/AnnouncementOutlined";
import AddOutlinedIcon from "@material-ui/icons/AddOutlined";

import ConfirmationModal from "../../components/ConfirmationModal";
import EmptyState from "../../components/EmptyState";
import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import Title from "../../components/Title";
import toastError from "../../errors/toastError";
import api from "../../services/api";
import { rotuloDaPlataforma } from "../../helpers/origemDoLead";
import GoogleAdsConversionCard from "../../components/GoogleAdsConversionCard";
import FunilDeCliques from "../../components/FunilDeCliques";

/**
 * Origem dos leads.
 *
 * ## Por que esta tela SUGERE, em vez de pedir a lista
 *
 * A landing page do cliente monta o link do WhatsApp com um texto pronto
 * ("Olá, vim do Google e gostaria de..."), e ele chega como mensagem comum.
 * Medido em 2026-08-19, agrupando a 1ª mensagem recebida de cada atendimento,
 * SETE empresas já recebem frases assim — e as maiores não contêm "vim do" nem
 * "anúncio" ("Preciso de reparos no meu aparelho!", 129 contatos em 30 dias).
 * Uma lista escrita à mão nasceria incompleta e ninguém descobriria o que
 * ficou de fora, então o servidor deriva os candidatos da própria base e a
 * pessoa decide.
 *
 * ## Confirmar mexe no PASSADO
 *
 * O texto já está gravado em `Messages`, então confirmar uma frase atribui
 * origem a tudo que chegou com ela desde sempre — 982 atendimentos numa única
 * confirmação, na empresa 9. Por isso o aviso diz quantos foram marcados, e
 * não "salvo com sucesso": um "pronto!" depois de reclassificar mil
 * atendimentos esconderia o tamanho do que acabou de acontecer.
 */

const useStyles = makeStyles((theme) => ({
  // A página rola inteira: são tabelas empilhadas, e altura fixa em cada uma
  // deixaria as duas com poucos pixels de rolagem. Mesma decisão dos
  // Relatórios; o MainContainer não foi tocado.
  scrollArea: {
    flex: 1,
    overflowY: "auto",
    padding: theme.spacing(1),
    ...theme.scrollbarStyles,
  },
  bloco: {
    padding: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  cabecalhoDoBloco: {
    padding: theme.spacing(1, 1, 0, 1),
  },
  tituloDoBloco: {
    fontWeight: 700,
    fontSize: "0.95rem",
    color: theme.palette.tinta,
  },
  explicacaoDoBloco: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  // A frase é o texto de propaganda inteiro. Sem o corte, uma linha de tabela
  // viraria três e a lista deixaria de ser varrível de relance.
  frase: {
    maxWidth: 460,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  exemplo: {
    marginBottom: theme.spacing(2),
    fontStyle: "italic",
  },
  campo: {
    marginBottom: theme.spacing(2),
  },
  aviso: {
    marginTop: theme.spacing(2),
    opacity: 0.75,
  },
  // O trecho rola dentro da própria caixa: sem isto, uma linha longa empurra o
  // diálogo inteiro e a página passa a rolar de lado.
  trecho: {
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 4,
    padding: theme.spacing(1.5),
    fontSize: "0.72rem",
    lineHeight: 1.5,
    maxHeight: 320,
    overflow: "auto",
    whiteSpace: "pre",
    ...theme.scrollbarStyles,
  },
}));

const PLATAFORMA_PADRAO = "google";

/**
 * O mesmo mínimo do `helpers/marcadorDeOrigem` do backend, que é quem MANDA
 * (`SalvarRegraDeOrigemService` recusa abaixo disto).
 *
 * Aqui ele só evita a ida ao servidor para receber um erro — frase curta
 * casaria com "bom dia" e atribuiria campanha a quem só cumprimentou. Os dois
 * arquivos não podem se importar (builds separados), e a duplicação é
 * aceitável pelo mesmo motivo do `JANELA_MS`: o valor é fixo e a régua de
 * verdade é a do servidor.
 */
const MINIMO_DE_CARACTERES = 25;

const LeadOrigins = () => {
  const classes = useStyles();

  const [carregando, setCarregando] = useState(true);
  const [sugestoes, setSugestoes] = useState([]);
  const [regras, setRegras] = useState([]);
  const [plataformas, setPlataformas] = useState([]);

  const [emEdicao, setEmEdicao] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [paraExcluir, setParaExcluir] = useState(null);
  const [instalacao, setInstalacao] = useState(null);
  const [mostrarInstalacao, setMostrarInstalacao] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      // As duas listas na mesma leva: a de sugestões já exclui o que virou
      // regra, e buscá-las em momentos diferentes faria a mesma frase aparecer
      // nas duas por um instante.
      const [{ data: sug }, { data: reg }] = await Promise.all([
        api.get("/lead-origins/suggestions"),
        api.get("/lead-origins"),
      ]);
      setSugestoes(sug.marcadores || []);
      setRegras(reg.regras || []);
      setPlataformas(sug.plataformas || reg.plataformas || []);
      setInstalacao({
        chave: reg.chavePublica || "",
        backendUrl: reg.backendUrl || "",
      });
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const abrirConfirmacao = (sugestao) => {
    setEmEdicao({
      marcador: sugestao.marcador,
      exemplo: sugestao.exemplo,
      plataforma: PLATAFORMA_PADRAO,
      campanha: "",
      atendimentos: sugestao.atendimentos,
      novo: true,
    });
  };

  /*
   * Cadastrar uma frase À MÃO.
   *
   * A sugestão só nasce a partir de 5 contatos distintos, e há uma cauda
   * permanente abaixo disso: cada criativo novo do Google gera uma frase nova,
   * e ela chega uma ou duas vezes antes de alguém notar. Medido na empresa 9 em
   * 2026-09-01: das 9 frases de marcação em uso, 4 estavam abaixo do limiar —
   * entre elas "…gostaria de solicitar um orçamento para o meu notebook.", com
   * 1 contato, que virou lead marcado como orgânico.
   *
   * Baixar o limiar não resolve: ele existe para separar campanha de gente
   * cumprimentando, e a 1 contato não há como distinguir os dois. Quem
   * distingue é a pessoa que conhece o anúncio — e até aqui ela não tinha por
   * onde dizer isso.
   *
   * O backend já aceitava marcador digitado (`POST /lead-origins` só exige o
   * mínimo de caracteres); o que faltava era a tela expor.
   */
  const abrirCadastroManual = () => {
    setEmEdicao({
      marcador: "",
      exemplo: "",
      plataforma: PLATAFORMA_PADRAO,
      campanha: "",
      novo: true,
      manual: true,
    });
  };

  const abrirEdicao = (regra) => {
    setEmEdicao({
      marcador: regra.marcador,
      exemplo: regra.exemplo,
      plataforma: regra.plataforma,
      campanha: regra.campanha || "",
      atendimentos: regra.atendimentos,
      novo: false,
    });
  };

  const confirmar = async () => {
    if (!emEdicao) return;
    setSalvando(true);
    try {
      const { data } = await api.post("/lead-origins", {
        marcador: emEdicao.marcador,
        exemplo: emEdicao.exemplo,
        plataforma: emEdicao.plataforma,
        campanha: emEdicao.campanha,
        status: "confirmada",
      });

      // O número real, não "salvo com sucesso".
      toast.success(
        data.atendimentosMarcados === 1
          ? "1 atendimento recebeu esta origem."
          : `${data.atendimentosMarcados} atendimentos receberam esta origem.`
      );

      setEmEdicao(null);
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const ignorar = async (frase) => {
    setSalvando(true);
    try {
      await api.post("/lead-origins", {
        marcador: frase.marcador,
        exemplo: frase.exemplo,
        status: "ignorada",
      });
      toast.success("Frase ignorada. Ela não volta para as sugestões.");
      setEmEdicao(null);
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const reaplicar = async (regra) => {
    try {
      const { data } = await api.post(`/lead-origins/${regra.id}/reapply`);
      toast.success(
        `${data.atendimentosMarcados} atendimentos com esta origem.`
      );
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const excluir = async () => {
    if (!paraExcluir) return;
    try {
      await api.delete(`/lead-origins/${paraExcluir.id}`);
      toast.success("Regra removida, e a origem dos atendimentos junto.");
      await carregar();
    } catch (err) {
      toastError(err);
    }
    setParaExcluir(null);
  };

  const confirmadas = regras.filter((r) => r.status === "confirmada");
  const ignoradas = regras.filter((r) => r.status === "ignorada");

  /*
   * Só vale para a frase DIGITADA: a sugerida já passou pelo mesmo mínimo no
   * servidor para ter virado sugestão, e travar o botão por ela seria travar
   * um caminho que não tem como estar curto.
   */
  const fraseCurta =
    Boolean(emEdicao?.manual) &&
    (emEdicao?.exemplo || "").trim().length < MINIMO_DE_CARACTERES;

  /*
   * O trecho que o cliente cola na landing page.
   *
   * Ele é montado AQUI, já com a chave da empresa dentro, porque o passo em
   * que essa instalação falha é sempre o mesmo: alguém copia um exemplo da
   * documentação e esquece de trocar a chave. Um trecho genérico com
   * "COLOQUE_SUA_CHAVE" é um erro esperando para acontecer, e o sintoma dele
   * (404 no registro do clique) só aparece semanas depois, num relatório
   * vazio.
   *
   * `navigator.sendBeacon` e não `fetch`: a página manda o clique e no mesmo
   * instante navega para o `wa.me`. Um `fetch` é cancelado por essa navegação
   * e o clique se perde — a `sendBeacon` existe exatamente para sobreviver a
   * isso.
   */
  const trechoDaLanding = instalacao
    ? `<!-- Rastreamento de origem — Destaque-se CRM.
     Cole antes de </body>.
     Captura sozinho todo link de WhatsApp da página (wa.me,
     api.whatsapp.com) e também qualquer elemento com data-whatsapp.
     NUMERO e TEXTO só valem para botão que não é link do WhatsApp. -->
<script>
(function () {
  var CHAVE  = "${instalacao.chave}";
  var CRM    = "${instalacao.backendUrl}";
  var NUMERO = "5592999999999";
  var TEXTO  = "Olá! Quero um orçamento";

  var p = new URLSearchParams(location.search);
  var codigo = (Math.random().toString(36).slice(2) +
                Math.random().toString(36).slice(2)).slice(0, 8);

  // Número e texto do próprio link do WhatsApp; null se não for um.
  function doWhatsapp(href) {
    try {
      var u = new URL(href, location.href);
      var host = u.hostname.replace(/^www[.]/, "");
      if (host === "wa.me") {
        return { numero: u.pathname.split("/")[1] || "",
                 texto: u.searchParams.get("text") || "" };
      }
      if (host === "api.whatsapp.com" || host === "web.whatsapp.com" ||
          u.protocol === "whatsapp:") {
        return { numero: u.searchParams.get("phone") || "",
                 texto: u.searchParams.get("text") || "" };
      }
    } catch (err) {}
    return null;
  }

  function registrar() {
    try {
      navigator.sendBeacon(CRM + "/public/clique/" + CHAVE, JSON.stringify({
        codigo:       codigo,
        gclid:        p.get("gclid")        || "",
        wbraid:       p.get("wbraid")       || "",
        gbraid:       p.get("gbraid")       || "",
        utm_source:   p.get("utm_source")   || "",
        utm_medium:   p.get("utm_medium")   || "",
        utm_campaign: p.get("utm_campaign") || "",
        utm_content:  p.get("utm_content")  || "",
        utm_term:     p.get("utm_term")     || "",
        pagina:       location.href
      }));
    } catch (err) { /* o link tem de abrir mesmo se o registro falhar */ }
  }

  function abrir(numero, texto, novaAba) {
    var url = "https://wa.me/" + String(numero).replace(/[^0-9]/g, "") +
      "?text=" + encodeURIComponent((texto ? texto + " " : "") + "[g" + codigo + "]");
    if (novaAba && window.open(url, "_blank")) return;
    location.href = url;
  }

  // Um ouvinte só, no documento: pega também botão que aparece depois
  // (popup, carrossel) e não conta duas vezes o link que tem data-whatsapp.
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 ||
        e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var alvo = e.target && e.target.closest
      ? e.target.closest("a[href], [data-whatsapp]") : null;
    if (!alvo) return;
    var wa = alvo.href ? doWhatsapp(alvo.getAttribute("href")) : null;
    if (!wa && !alvo.hasAttribute("data-whatsapp")) return;
    e.preventDefault();
    registrar();
    abrir((wa && wa.numero) || NUMERO,
          wa ? wa.texto : TEXTO,
          alvo.target === "_blank");
  }, true);

  // Botão flutuante do plugin Joinchat, que não é um link.
  document.addEventListener("joinchat:open", function (e) {
    if (e.detail && e.detail.chat_channel && e.detail.chat_channel !== "whatsapp") return;
    if (e.preventDefault) e.preventDefault();
    registrar();
    abrir(NUMERO, TEXTO, false);
  });
})();
</script>`
    : "";

  const copiarTrecho = () => {
    navigator.clipboard.writeText(trechoDaLanding).then(
      () => toast.success("Trecho copiado. Cole antes de </body> na landing."),
      () => toast.error("Não consegui copiar — selecione o texto e copie à mão.")
    );
  };

  return (
    <MainContainer>
      <ConfirmationModal
        title={
          paraExcluir &&
          `Excluir a regra "${
            paraExcluir.campanha || rotuloDaPlataforma(paraExcluir.plataforma)
          }"?`
        }
        open={Boolean(paraExcluir)}
        onClose={() => setParaExcluir(null)}
        onConfirm={excluir}
      >
        {`Os ${
          paraExcluir?.atendimentos || 0
        } atendimentos que receberam esta origem voltam a ficar sem origem, e a frase volta às sugestões. Para parar de atribuir sem ela reaparecer, use Ignorar.`}
      </ConfirmationModal>

      <Dialog
        open={Boolean(emEdicao)}
        onClose={() => setEmEdicao(null)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>
          {emEdicao?.manual
            ? "Cadastrar frase de origem"
            : emEdicao?.novo
            ? "Confirmar origem"
            : "Editar origem"}
        </DialogTitle>
        <DialogContent dividers>
          {emEdicao?.manual ? (
            /*
             * Multilinha porque a frase da landing às vezes chega em duas —
             * o `normalizarMarcador` do servidor transforma quebra de linha em
             * espaço, então colar como veio funciona.
             *
             * O texto é escrito em `marcador` E em `exemplo`: o primeiro é o
             * que casa (normalizado no servidor) e o segundo é o que a tabela
             * mostra, porque a forma normalizada perde acento e maiúscula e
             * ninguém reconhece a própria campanha nela.
             */
            <TextField
              autoFocus
              fullWidth
              multiline
              minRows={2}
              variant="outlined"
              size="small"
              label="Frase, exatamente como o cliente manda"
              placeholder="Olá, vim do Google e gostaria de solicitar um orçamento para o meu notebook."
              className={classes.campo}
              value={emEdicao?.exemplo || ""}
              onChange={(e) =>
                setEmEdicao({
                  ...emEdicao,
                  exemplo: e.target.value,
                  marcador: e.target.value,
                })
              }
              error={fraseCurta}
              helperText={
                fraseCurta
                  ? `Faltam ${
                      MINIMO_DE_CARACTERES - (emEdicao?.exemplo || "").trim().length
                    } caractere(s). Frase curta casaria com "bom dia" e daria campanha a quem só cumprimentou.`
                  : "Cole o texto que a landing coloca na mensagem. Acento, maiúscula e espaço sobrando não importam; pontuação e a última palavra sim — é o que separa uma campanha da outra."
              }
            />
          ) : (
            <Typography variant="body2" className={classes.exemplo}>
              {emEdicao?.exemplo}
            </Typography>
          )}

          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Plataforma"
            className={classes.campo}
            value={emEdicao?.plataforma || PLATAFORMA_PADRAO}
            onChange={(e) =>
              setEmEdicao({ ...emEdicao, plataforma: e.target.value })
            }
          >
            {plataformas.map((p) => (
              <MenuItem key={p} value={p}>
                {rotuloDaPlataforma(p)}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            fullWidth
            variant="outlined"
            size="small"
            label="Campanha"
            placeholder="Ex.: Campanha notebook"
            value={emEdicao?.campanha || ""}
            onChange={(e) =>
              setEmEdicao({ ...emEdicao, campanha: e.target.value })
            }
            helperText="É o que aparece no card do lead. Duas frases com o mesmo nome de campanha viram um número só no relatório."
          />

          {emEdicao?.novo && (
            <Typography variant="body2" className={classes.aviso}>
              {emEdicao?.manual
                ? // Aqui não há contagem: a frase não veio de uma sugestão, então
                  // ninguém mediu quantos atendimentos ela explica. O número real
                  // vem na resposta do servidor e aparece no aviso de sucesso.
                  "Confirmar vale para o passado: os atendimentos que já chegaram com esta frase recebem a origem agora, e a etiqueta Orgânico sai deles."
                : `Confirmar vale para o passado: os ${emEdicao?.atendimentos} atendimentos que já chegaram com esta frase recebem a origem agora.`}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEmEdicao(null)} disabled={salvando}>
            Cancelar
          </Button>
          {/* "Não é origem" só faz sentido para frase SUGERIDA pelo sistema:
              ignorar é recusar uma sugestão. Numa frase que a pessoa acabou de
              digitar, o botão seria uma forma de cadastrar uma recusa do nada. */}
          {!emEdicao?.manual && (
            <Button onClick={() => ignorar(emEdicao)} disabled={salvando}>
              Não é origem
            </Button>
          )}
          <Button
            onClick={confirmar}
            variant="contained"
            color="primary"
            disabled={salvando || fraseCurta}
          >
            Confirmar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={mostrarInstalacao}
        onClose={() => setMostrarInstalacao(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>Rastrear a campanha na landing page</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" style={{ marginBottom: 12 }}>
            Sem isto, a origem é reconhecida pela <b>frase</b> da primeira
            mensagem e o nome da campanha é o rótulo que você digitou aqui. Com
            isto, ela passa a vir com o <b>nome da campanha no Google Ads</b> e
            com o <code>gclid</code> — o identificador do clique, que é o que
            permite devolver a venda ao Google.
          </Typography>
          <Typography variant="body2" style={{ marginBottom: 12 }}>
            Quem instala é quem cuida do site do cliente. O trecho captura
            sozinho todo link de WhatsApp da página (<code>wa.me</code>,{" "}
            <code>api.whatsapp.com</code>), mantendo o número e o texto de cada
            botão, e também qualquer elemento com <code>data-whatsapp</code>.
            Editar a página depois não quebra o rastreamento. Quem instalou a
            versão antiga deve colar esta no lugar.
          </Typography>
          <pre className={classes.trecho}>{trechoDaLanding}</pre>
          <Typography variant="body2" className={classes.aviso}>
            A chave acima é pública por desenho — ela só serve para registrar um
            clique. Não a confunda com o token da conexão, que lê o catálogo de
            produtos e nunca pode ir para uma página.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMostrarInstalacao(false)}>Fechar</Button>
          <Button onClick={copiarTrecho} variant="contained" color="primary">
            Copiar
          </Button>
        </DialogActions>
      </Dialog>

      <MainHeader>
        <Title subtitle="As frases que os anúncios e o site colocam na primeira mensagem do cliente. Confirme o que é campanha e a origem passa a aparecer no card do lead — inclusive nos atendimentos que já chegaram.">
          Origem dos leads
        </Title>
        <MainHeaderButtonsWrapper>
          {/* Uma ação primária por tela. Esta é ela: instalar o rastreamento é
              o que faz a origem vir com o nome da campanha do Google em vez de
              um rótulo digitado à mão. "Atualizar" é secundária. */}
          <Button
            variant="contained"
            color="primary"
            onClick={() => setMostrarInstalacao(true)}
            disabled={!instalacao}
          >
            Rastrear campanha na landing
          </Button>
          {/* A saída para a cauda que a sugestão não alcança — ver
              `abrirCadastroManual`. */}
          <Button
            variant="outlined"
            color="primary"
            startIcon={<AddOutlinedIcon />}
            onClick={abrirCadastroManual}
          >
            Cadastrar frase
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<RefreshOutlinedIcon />}
            onClick={carregar}
            disabled={carregando}
          >
            Atualizar
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <div className={classes.scrollArea}>
        <FunilDeCliques />
        <Paper className={classes.bloco} variant="outlined">
          <div className={classes.cabecalhoDoBloco}>
            <Typography className={classes.tituloDoBloco}>
              Frases sugeridas
            </Typography>
            <Typography className={classes.explicacaoDoBloco}>
              Textos que vários contatos diferentes mandaram exatamente iguais
              — sinal de link de anúncio ou do site, não de alguém escrevendo.
            </Typography>
          </div>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Frase</TableCell>
                <TableCell align="center">Contatos</TableCell>
                <TableCell align="center">Atendimentos</TableCell>
                <TableCell align="center">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando ? (
                <TableRowSkeleton columns={4} />
              ) : sugestoes.length === 0 ? (
                <EmptyState
                  colSpan={4}
                  icon={<CampaignOutlinedIcon />}
                  title="Nenhuma frase nova para decidir"
                  description="Quando um anúncio ou o site começar a mandar leads com um texto pronto, ele aparece aqui."
                />
              ) : (
                sugestoes.map((s) => (
                  <TableRow key={s.marcador}>
                    <TableCell>
                      <Tooltip title={s.exemplo}>
                        <div className={classes.frase}>{s.exemplo}</div>
                      </Tooltip>
                    </TableCell>
                    <TableCell align="center">{s.contatos}</TableCell>
                    <TableCell align="center">{s.atendimentos}</TableCell>
                    <TableCell align="center">
                      <Button
                        size="small"
                        variant="contained"
                        color="primary"
                        onClick={() => abrirConfirmacao(s)}
                      >
                        Confirmar
                      </Button>
                      <Button
                        size="small"
                        onClick={() => ignorar(s)}
                        disabled={salvando}
                      >
                        Não é origem
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Paper>

        <Paper className={classes.bloco} variant="outlined">
          <div className={classes.cabecalhoDoBloco}>
            <Typography className={classes.tituloDoBloco}>
              Origens confirmadas
            </Typography>
            <Typography className={classes.explicacaoDoBloco}>
              O que já está valendo. Mensagem nova com uma destas frases recebe
              a origem na hora.
            </Typography>
          </div>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Frase</TableCell>
                <TableCell align="center">Plataforma</TableCell>
                <TableCell align="center">Campanha</TableCell>
                <TableCell align="center">Atendimentos</TableCell>
                <TableCell align="center">Ações</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando ? (
                <TableRowSkeleton columns={5} />
              ) : confirmadas.length === 0 ? (
                <EmptyState
                  colSpan={5}
                  icon={<CampaignOutlinedIcon />}
                  title="Nenhuma origem confirmada ainda"
                  description="Confirme uma frase da lista acima para o card do lead passar a mostrar de onde ele veio."
                />
              ) : (
                confirmadas.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Tooltip title={r.exemplo || r.marcador}>
                        <div className={classes.frase}>
                          {r.exemplo || r.marcador}
                        </div>
                      </Tooltip>
                    </TableCell>
                    <TableCell align="center">
                      <Chip
                        size="small"
                        label={rotuloDaPlataforma(r.plataforma)}
                      />
                    </TableCell>
                    <TableCell align="center">{r.campanha || "—"}</TableCell>
                    <TableCell align="center">{r.atendimentos}</TableCell>
                    <TableCell align="center">
                      <Button size="small" onClick={() => abrirEdicao(r)}>
                        Editar
                      </Button>
                      <Tooltip title="Procurar esta frase nas conversas de novo">
                        <IconButton
                          size="small"
                          aria-label="Reaplicar aos atendimentos"
                          onClick={() => reaplicar(r)}
                        >
                          <RefreshOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Excluir a regra">
                        <IconButton
                          size="small"
                          aria-label="Excluir a regra"
                          onClick={() => setParaExcluir(r)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Paper>

        <GoogleAdsConversionCard />

        {/* As ignoradas ficam à vista, e não escondidas: sem isso, uma frase
            recusada por engano some para sempre e não há como desfazer. */}
        {ignoradas.length > 0 && (
          <Paper className={classes.bloco} variant="outlined">
            <div className={classes.cabecalhoDoBloco}>
              <Typography className={classes.tituloDoBloco}>
                Frases ignoradas
              </Typography>
              <Typography className={classes.explicacaoDoBloco}>
                Não valem como origem e não voltam às sugestões. Classificar uma
                delas a traz de volta.
              </Typography>
            </div>
            <Table size="small">
              <TableBody>
                {ignoradas.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className={classes.frase}>
                        {r.exemplo || r.marcador}
                      </div>
                    </TableCell>
                    <TableCell align="right" style={{ width: 220 }}>
                      <Button size="small" onClick={() => abrirEdicao(r)}>
                        Classificar
                      </Button>
                      <Tooltip title="Excluir a regra">
                        <IconButton
                          size="small"
                          aria-label="Excluir a regra"
                          onClick={() => setParaExcluir(r)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        )}
      </div>
    </MainContainer>
  );
};

export default LeadOrigins;
