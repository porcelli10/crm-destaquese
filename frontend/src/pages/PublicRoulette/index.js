import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import CircularProgress from "@material-ui/core/CircularProgress";
import Typography from "@material-ui/core/Typography";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";
import StarOutlineIcon from "@material-ui/icons/StarOutline";

import api from "../../services/api";
import Roda from "./Roda";
import {
  comDdiDoBrasil,
  ehCelularBrasileiroCompleto,
  ehEmailValido,
} from "../../helpers/numeroBrasileiro";

/**
 * A roleta premiada, aberta pelo cliente da loja depois de escanear o QR code
 * do balcão.
 *
 * Fica FORA do `LoggedInLayout` e sem `isPrivate`: quem abre não é usuário do
 * CRM e nunca vai ser — mostrar sidebar e barra de atendimento a ele seria
 * confuso, e o `isPrivate` o mandaria para a tela de login.
 */

const MENSAGENS = {
  ERR_ROULETTE_NOT_FOUND: "Esta promoção não está mais disponível.",
  ERR_ROULETTE_NAME_REQUIRED: "Escreva seu nome.",
  ERR_ROULETTE_PHONE_INVALID: "Confira o WhatsApp: DDD + 9 + número, 11 dígitos.",
  ERR_ROULETTE_EMAIL_REQUIRED: "Escreva seu e-mail.",
  ERR_ROULETTE_EMAIL_INVALID: "Confira o e-mail: precisa ter @ e o domínio.",
  ERR_ROULETTE_ALREADY_SPUN: "Você já girou nesta promoção. Vale uma vez por pessoa.",
  ERR_ROULETTE_COOLDOWN: "Você já girou hoje. Volte mais tarde para tentar de novo.",
  ERR_ROULETTE_NO_PRIZES: "Os prêmios desta promoção acabaram.",
  ERR_ROULETTE_PRIZE_OUT_OF_STOCK: "Esse prêmio acabou agora. Tente girar de novo.",
};

/**
 * O erro do servidor vira uma frase que a pessoa entende.
 *
 * "Você já girou nesta promoção" e "faltou um número no telefone" mudam o que
 * ela faz em seguida — um "erro ao processar" deixaria as duas iguais, e ela
 * tentaria o mesmo de novo até desistir.
 */
const mensagemDoErro = (err) => {
  const codigo = err?.response?.data?.error;
  return (
    MENSAGENS[codigo] ||
    "Não deu para girar agora. Tente de novo em instantes."
  );
};

const useStyles = makeStyles((theme) => ({
  fundo: {
    minHeight: "100vh",
    backgroundColor: theme.palette.canvas,
    padding: theme.spacing(3, 2),
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  },
  cartao: {
    width: "100%",
    maxWidth: 460,
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 16,
    padding: theme.spacing(3),
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: theme.spacing(2),
  },
  loja: {
    fontSize: "0.75rem",
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaSuave,
  },
  titulo: {
    fontSize: "1.5rem",
    fontWeight: 800,
    textAlign: "center",
    lineHeight: 1.2,
    color: theme.palette.text.primary,
  },
  subtitulo: {
    fontSize: "0.9375rem",
    textAlign: "center",
    color: theme.palette.tintaSuave,
  },
  formulario: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1.5),
  },
  consentimento: {
    fontSize: "0.6875rem",
    lineHeight: 1.5,
    textAlign: "center",
    color: theme.palette.tintaFraca,
  },
  aviso: {
    width: "100%",
    padding: theme.spacing(1.5),
    borderRadius: 8,
    // Bloco pastel de cor FIXA, então a tinta também é fixa: sem isso o texto
    // herdaria o branco do modo escuro e sumiria no fundo claro.
    backgroundColor: "#FDECEA",
    color: "#1A1A1A",
    fontSize: "0.875rem",
    textAlign: "center",
  },
  resultado: {
    width: "100%",
    textAlign: "center",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: theme.spacing(1.5),
  },
  premio: {
    fontSize: "1.375rem",
    fontWeight: 800,
    color: theme.palette.text.primary,
  },
  cupom: {
    fontFamily: "monospace",
    fontSize: "1.75rem",
    fontWeight: 700,
    letterSpacing: 2,
    padding: theme.spacing(1.5, 2),
    borderRadius: 10,
    border: `2px dashed ${theme.palette.bordaForte}`,
    color: theme.palette.text.primary,
  },
  convite: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: theme.spacing(1.5),
    textAlign: "center",
  },
  rodape: {
    marginTop: theme.spacing(3),
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
  },
}));

/** Quantas voltas inteiras antes de parar. Menos que isso não parece sorteio. */
const VOLTAS = 6;
/** Precisa bater com a transição do SVG, senão o resultado aparece antes. */
const DURACAO_MS = 5000;

const PublicRoulette = () => {
  const classes = useStyles();
  const { token } = useParams();

  const [roleta, setRoleta] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [naoExiste, setNaoExiste] = useState(false);

  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");

  /*
   * O convite para avaliar foi cumprido — o clique aconteceu.
   *
   * Mora só aqui, na memória da aba, e não vai ao servidor: **não existe como
   * verificar que a pessoa avaliou**. O Google não devolve nada a quem a
   * mandou até lá. Guardar isto no banco daria a um número a aparência de uma
   * confirmação que ele não é, e alguém acabaria contando "avaliações" por
   * cliques.
   */
  const [convidou, setConvidou] = useState(false);

  /*
   * A trava de tempo do convite. `avaliouEm` é o instante do toque em
   * "Avaliar no Google"; `restante` conta os segundos até a pergunta "Você
   * conseguiu nos avaliar?". Quem volta antes continua no convite — não é
   * prova de avaliação (ninguém tem), é só o que impede abrir e fechar a aba.
   * "Não" zera tudo e o convite volta; "Sim" libera o cadastro.
   */
  const [avaliouEm, setAvaliouEm] = useState(null);
  const [restante, setRestante] = useState(0);
  // Os dois juntos: se `restante` nascesse 0, a pergunta piscaria por um
  // quadro antes de o contador começar.
  const iniciarEspera = () => {
    setRestante(Number(roleta?.googleReviewWaitSeconds) || 0);
    setAvaliouEm(Date.now());
  };

  const [girando, setGirando] = useState(false);
  const [rotacao, setRotacao] = useState(0);
  const [resultado, setResultado] = useState(null);
  const [erro, setErro] = useState(null);

  /*
   * A rotação só CRESCE. Guardada em ref porque ela não desenha nada sozinha —
   * quem desenha é o estado — e porque zerar entre um giro e outro faria a
   * roda voltar girando para trás, que é o oposto de uma roleta.
   */
  const voltasAcumuladas = useRef(0);
  const montado = useRef(true);

  useEffect(() => {
    if (!avaliouEm || !roleta) return undefined;
    const espera = Number(roleta.googleReviewWaitSeconds) || 0;
    const tique = () => {
      const passou = (Date.now() - avaliouEm) / 1000;
      setRestante(Math.max(0, Math.ceil(espera - passou)));
    };
    tique();
    const id = setInterval(tique, 1000);
    return () => clearInterval(id);
  }, [avaliouEm, roleta]);

  useEffect(() => () => {
    montado.current = false;
  }, []);

  useEffect(() => {
    let vivo = true;

    (async () => {
      try {
        const { data } = await api.get(`/public/roulette/${token}`);
        if (vivo) setRoleta(data);
      } catch (err) {
        if (vivo) setNaoExiste(true);
      } finally {
        if (vivo) setCarregando(false);
      }
    })();

    return () => {
      vivo = false;
    };
  }, [token]);

  const girar = useCallback(async () => {
    setErro(null);
    setGirando(true);

    try {
      const { data } = await api.post(`/public/roulette/${token}/spin`, {
        name: nome,
        // Carimba o 55 aqui só para o número sair certo do campo. Quem MANDA
        // na normalização é o servidor — regra que mora no navegador não é
        // regra, e esta página é pública.
        phone: comDdiDoBrasil(telefone),
        email,
      });

      /*
       * A roda para com a fatia sorteada debaixo do ponteiro.
       *
       * O ponteiro está às 12 horas e a fatia `i` ocupa de `i*passo` a
       * `(i+1)*passo`, então trazer o CENTRO dela para o topo é girar
       * `-(i*passo + passo/2)`. As voltas inteiras entram por cima só para dar
       * o movimento.
       */
      const passo = 360 / roleta.prizes.length;
      const alvo = -(data.premioIndex * passo + passo / 2);

      voltasAcumuladas.current += VOLTAS;
      setRotacao(voltasAcumuladas.current * 360 + alvo);

      /*
       * O resultado só aparece quando a roda PARA. Mostrá-lo antes entregaria
       * o final e transformaria a animação em enfeite.
       */
      setTimeout(() => {
        if (!montado.current) return;
        setResultado(data);
        setGirando(false);
      }, DURACAO_MS);
    } catch (err) {
      setErro(mensagemDoErro(err));
      setGirando(false);
    }
  }, [token, nome, telefone, email, roleta]);

  if (carregando) {
    return (
      <div className={classes.fundo}>
        <CircularProgress style={{ marginTop: 80 }} />
      </div>
    );
  }

  if (naoExiste || !roleta) {
    return (
      <div className={classes.fundo}>
        <div className={classes.cartao}>
          <Typography className={classes.titulo}>
            Promoção não encontrada
          </Typography>
          <Typography className={classes.subtitulo}>
            Este link não está mais valendo. Fale com a loja.
          </Typography>
        </div>
      </div>
    );
  }

  const cor = roleta.primaryColor || "#682EE3";

  /*
   * O convite existe quando o servidor mandou para onde ir — e só ele decide
   * isso, juntando o interruptor da campanha ao link. A página não recebe o
   * booleano cru justamente para não poder ligar um passo sem destino.
   */
  const pedirAvaliacao = Boolean(roleta.googleReviewUrl) && !convidou;
  const aguardando = Boolean(avaliouEm);
  const prontoParaPerguntar = aguardando && restante <= 0;

  /*
   * Só acende com os dados COMPLETOS: nome, celular com DDD + 9 + 8 dígitos e,
   * quando a campanha pede, e-mail com formato de e-mail. Antes bastava
   * "10 dígitos" e "mais de 3 letras", e a loja viu gente girar com o
   * cadastro pela metade. O servidor aplica a mesma régua.
   */
  const telefoneOk = ehCelularBrasileiroCompleto(telefone);
  const emailOk = !roleta.requireEmail || ehEmailValido(email);
  const podeGirar = nome.trim().length >= 2 && telefoneOk && emailOk;

  return (
    <div className={classes.fundo}>
      <div className={classes.cartao}>
        <span className={classes.loja}>{roleta.empresa}</span>
        <Typography className={classes.titulo}>{roleta.title}</Typography>
        {roleta.subtitle && (
          <Typography className={classes.subtitulo}>
            {roleta.subtitle}
          </Typography>
        )}

        <Roda
          prizes={roleta.prizes}
          rotacao={rotacao}
          girando={girando}
          cor={cor}
        />

        {resultado ? (
          <div className={classes.resultado}>
            <Typography className={classes.subtitulo}>
              {resultado.ganhou ? "Você ganhou" : "Não foi dessa vez"}
            </Typography>
            <Typography className={classes.premio}>
              {resultado.premioLabel}
            </Typography>

            {resultado.couponCode && (
              <>
                <div className={classes.cupom}>{resultado.couponCode}</div>
                <Typography className={classes.consentimento}>
                  {/*
                    O código aparece na hora, e é ele que vale no balcão. O
                    botão do WhatsApp é o caminho recomendado, não o único: a
                    internet da loja cai, e um prêmio que só existe dentro de
                    uma mensagem enviada seria um prêmio perdido.
                  */}
                  Apresente este código na loja
                  {resultado.expiresAt
                    ? ` até ${new Date(resultado.expiresAt).toLocaleDateString(
                        "pt-BR"
                      )}`
                    : ""}
                  .
                </Typography>

                {resultado.whatsappUrl && (
                  <Button
                    variant="contained"
                    fullWidth
                    startIcon={<WhatsAppIcon />}
                    href={resultado.whatsappUrl}
                    style={{ backgroundColor: cor, color: "#FFFFFF" }}
                  >
                    Resgatar no WhatsApp
                  </Button>
                )}
              </>
            )}
          </div>
        ) : pedirAvaliacao ? (
          /*
           * O passo da avaliação, antes do cadastro, em três telas:
           *
           * 1. O convite, com o botão que abre o Google numa aba nova.
           * 2. A espera (`googleReviewWaitSeconds` da campanha): "volte quando
           *    terminar". Quem fecha a aba na hora fica aqui.
           * 3. A pergunta "Você conseguiu nos avaliar?". "Sim" libera o
           *    cadastro; "Não" volta ao convite.
           *
           * Nada disso VERIFICA a avaliação — o Google não devolve nada — e o
           * prêmio não fica condicionado a ela: a política do Google proíbe
           * recompensa em troca de avaliação. É atrito contra o pulo, só.
           */
          <div className={classes.convite}>
            {prontoParaPerguntar ? (
              <>
                <Typography className={classes.subtitulo}>
                  Você conseguiu nos avaliar no Google?
                </Typography>
                <Button
                  variant="contained"
                  fullWidth
                  size="large"
                  onClick={() => setConvidou(true)}
                  style={{ backgroundColor: cor, color: "#FFFFFF", fontWeight: 800 }}
                >
                  Sim, já avaliei
                </Button>
                <Button
                  variant="outlined"
                  fullWidth
                  size="large"
                  onClick={() => {
                    setAvaliouEm(null);
                    setRestante(0);
                  }}
                >
                  Não, ainda não
                </Button>
              </>
            ) : aguardando ? (
              <>
                <Typography className={classes.subtitulo}>
                  Obrigado! Termine a avaliação no Google e volte aqui.
                </Typography>
                <Typography className={classes.consentimento}>
                  {restante > 0
                    ? `Já já liberamos o cadastro para girar (${restante}s).`
                    : "Liberando o cadastro..."}
                </Typography>
                <Button
                  variant="text"
                  size="small"
                  href={roleta.googleReviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={iniciarEspera}
                >
                  Abrir o Google de novo
                </Button>
              </>
            ) : (
              <>
                <Typography className={classes.subtitulo}>
                  Antes de girar, que tal avaliar a {roleta.empresa} no Google?
                  Leva 10 segundos e ajuda muito a gente.
                </Typography>

                <Button
                  variant="contained"
                  fullWidth
                  size="large"
                  startIcon={<StarOutlineIcon />}
                  href={roleta.googleReviewUrl}
                  // Aba nova para a roleta não se perder: voltando, esta tela
                  // está aqui. `noopener` é obrigatório com `_blank`.
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={iniciarEspera}
                  style={{ backgroundColor: cor, color: "#FFFFFF", fontWeight: 800 }}
                >
                  Avaliar no Google
                </Button>

                <Typography className={classes.consentimento}>
                  Depois de avaliar, volte aqui para fazer o cadastro e girar.
                </Typography>
              </>
            )}
          </div>
        ) : (
          <div className={classes.formulario}>
            {erro && <div className={classes.aviso}>{erro}</div>}

            <TextField
              label="Seu nome"
              variant="outlined"
              size="small"
              fullWidth
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              disabled={girando}
            />
            <TextField
              label="WhatsApp com DDD"
              variant="outlined"
              size="small"
              fullWidth
              // `tel` abre o teclado numérico no celular, que é onde esta
              // página é aberta em praticamente todos os casos.
              type="tel"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              disabled={girando}
              error={telefone.length > 0 && !telefoneOk}
              helperText={
                telefone.length > 0 && !telefoneOk
                  ? "DDD + 9 + número, 11 dígitos"
                  : undefined
              }
            />
            {roleta.requireEmail && (
              <TextField
                label="Seu e-mail"
                variant="outlined"
                size="small"
                fullWidth
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={girando}
                error={email.length > 0 && !emailOk}
                helperText={
                  email.length > 0 && !emailOk ? "Ex.: nome@email.com" : undefined
                }
              />
            )}

            <Button
              variant="contained"
              fullWidth
              size="large"
              disabled={!podeGirar || girando}
              onClick={girar}
              style={{
                backgroundColor: podeGirar && !girando ? cor : undefined,
                color: podeGirar && !girando ? "#FFFFFF" : undefined,
                fontWeight: 800,
              }}
            >
              {girando ? "Girando…" : "Girar a roleta"}
            </Button>

            {roleta.consentText && (
              /*
               * O consentimento fica embaixo do botão, e é o ATO DE GIRAR que
               * o manifesta — não uma caixa a mais para marcar.
               *
               * Girar é uma ação afirmativa e inequívoca, que é o que a LGPD
               * pede; e cada toque a mais no balcão custa cadastro. Quem
               * responde pelo dado é a loja, e por isso o texto é editável por
               * ela.
               */
              <Typography className={classes.consentimento}>
                {roleta.consentText}
              </Typography>
            )}
          </div>
        )}
      </div>

      <span className={classes.rodape}>Promoção por conta da loja</span>
    </div>
  );
};

export default PublicRoulette;
