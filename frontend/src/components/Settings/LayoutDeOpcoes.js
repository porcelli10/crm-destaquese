import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { makeStyles } from "@material-ui/core/styles";
import InputBase from "@material-ui/core/InputBase";
import SearchIcon from "@material-ui/icons/Search";
import CloseIcon from "@material-ui/icons/Close";
import IconButton from "@material-ui/core/IconButton";

/*
 * O layout da aba Opções de Configurações (2026-12-02): índice das áreas à
 * esquerda, busca no topo, e cada opção numa LINHA — título e explicação à
 * esquerda, controle à direita.
 *
 * Era uma grade de 3 colunas com 31 opções, títulos de seção feitos de abas
 * falsas (pareciam clicáveis) e uma seção misturando 12 assuntos; a opção
 * nova de presença no agendamento sumiu ali dentro no primeiro dia.
 *
 * Só apresentação: quem grava continua sendo o Options.js, com os mesmos
 * handlers de antes.
 */

const semAcento = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const BuscaContext = createContext({ busca: "", paiCasou: false });

const useStyles = makeStyles((theme) => {
  const tinta = theme.palette.tinta || theme.palette.text.primary;
  const tintaSuave = theme.palette.tintaSuave || theme.palette.text.secondary;
  const borda = theme.palette.borda || theme.palette.divider;
  const superficie = theme.palette.superficie || theme.palette.background.paper;
  return {
    pagina: {
      display: "flex",
      gap: theme.spacing(4),
      alignItems: "flex-start",
      padding: theme.spacing(1, 1, 6),
    },
    indice: {
      position: "sticky",
      top: 0,
      width: 210,
      flexShrink: 0,
      paddingTop: theme.spacing(1),
      [theme.breakpoints.down("sm")]: { display: "none" },
    },
    itemDoIndice: {
      display: "block",
      width: "100%",
      textAlign: "left",
      background: "none",
      border: "none",
      borderLeft: `3px solid transparent`,
      padding: "7px 12px",
      fontSize: 14,
      color: tintaSuave,
      cursor: "pointer",
      borderRadius: "0 4px 4px 0",
      "&:hover": { color: tinta, background: theme.palette.action.hover },
    },
    itemAtivo: {
      color: tinta,
      fontWeight: 600,
      borderLeftColor: theme.palette.primary.main,
      background: "rgba(104,46,227,0.07)",
    },
    conteudo: {
      flex: 1,
      minWidth: 0,
      maxWidth: 880,
    },
    busca: {
      position: "sticky",
      top: 0,
      zIndex: 2,
      background: superficie,
      paddingTop: theme.spacing(1),
      paddingBottom: theme.spacing(1.5),
    },
    caixaDeBusca: {
      display: "flex",
      alignItems: "center",
      gap: 8,
      border: `1px solid ${borda}`,
      borderRadius: 8,
      padding: "4px 8px 4px 12px",
      background: superficie,
      "&:focus-within": { borderColor: theme.palette.primary.main },
    },
    chips: {
      display: "none",
      gap: 6,
      overflowX: "auto",
      paddingTop: theme.spacing(1),
      [theme.breakpoints.down("sm")]: { display: "flex" },
    },
    chip: {
      flexShrink: 0,
      border: `1px solid ${borda}`,
      borderRadius: 16,
      padding: "4px 12px",
      fontSize: 13,
      background: superficie,
      color: tintaSuave,
      cursor: "pointer",
    },
    secao: {
      marginTop: theme.spacing(3),
      scrollMarginTop: 72,
    },
    tituloDaSecao: {
      fontSize: 18,
      fontWeight: 700,
      color: tinta,
      margin: 0,
    },
    descricaoDaSecao: {
      fontSize: 13,
      color: tintaSuave,
      margin: "4px 0 0",
    },
    corpoDaSecao: {
      marginTop: theme.spacing(1.5),
      border: `1px solid ${borda}`,
      borderRadius: 8,
      background: superficie,
    },
    linha: {
      padding: theme.spacing(2, 2.5),
      "&:not(:first-child)": { borderTop: `1px solid ${borda}` },
    },
    linhaAninhada: {
      padding: theme.spacing(1.5, 0, 0),
    },
    cabecaDaLinha: {
      display: "flex",
      alignItems: "flex-start",
      gap: theme.spacing(3),
      [theme.breakpoints.down("xs")]: { flexDirection: "column", gap: theme.spacing(1) },
    },
    textoDaLinha: { flex: 1, minWidth: 0 },
    tituloDaLinha: {
      fontSize: 14,
      fontWeight: 600,
      color: tinta,
      lineHeight: 1.4,
    },
    status: {
      marginLeft: 8,
      fontSize: 12,
      fontWeight: 400,
      color: tintaSuave,
    },
    descricao: {
      fontSize: 13,
      color: tintaSuave,
      lineHeight: 1.5,
      marginTop: 2,
    },
    descricaoRecolhida: {
      display: "-webkit-box",
      WebkitLineClamp: 2,
      WebkitBoxOrient: "vertical",
      overflow: "hidden",
    },
    verMais: {
      background: "none",
      border: "none",
      padding: 0,
      marginTop: 2,
      fontSize: 12,
      color: theme.palette.primary.main,
      cursor: "pointer",
    },
    erro: { fontSize: 12, color: theme.palette.error.main, marginTop: 4 },
    aviso: { fontSize: 12, color: "#B26A00", marginTop: 4 },
    controle: {
      flexShrink: 0,
      display: "flex",
      alignItems: "center",
      justifyContent: "flex-end",
      minWidth: 58,
      [theme.breakpoints.down("xs")]: { justifyContent: "flex-start" },
    },
    filhos: {
      marginTop: theme.spacing(1.5),
      marginLeft: theme.spacing(0.5),
      paddingLeft: theme.spacing(2),
      borderLeft: `2px solid ${borda}`,
    },
    bloco: {
      padding: theme.spacing(2, 2.5),
      "&:not(:first-child)": { borderTop: `1px solid ${borda}` },
      // Componente que se esconde (telefonia sem provedor) não deixa caixa vazia.
      "&:empty": { display: "none" },
      // Cartões prontos (ntfy, telefonia) já estão dentro da caixa da seção.
      "& > .MuiPaper-outlined": { border: "none", padding: 0, background: "transparent" },
    },
    nadaEncontrado: {
      marginTop: theme.spacing(4),
      color: tintaSuave,
      fontSize: 14,
      textAlign: "center",
    },
  };
});

/**
 * A página inteira: busca + índice + conteúdo. `secoes` é a lista do índice
 * ({ id, titulo }), na mesma ordem das <Secao> dentro de `children`.
 */
export const PainelDeOpcoes = ({ secoes, children }) => {
  const classes = useStyles();
  const [busca, setBusca] = useState("");
  const [ativa, setAtiva] = useState(secoes[0]?.id);
  const [vazio, setVazio] = useState(false);
  const conteudoRef = useRef(null);

  // O índice acompanha a rolagem: a seção mais alta ainda visível.
  useEffect(() => {
    const els = secoes
      .map((s) => document.getElementById(`opcoes-${s.id}`))
      .filter(Boolean);
    if (!els.length || typeof IntersectionObserver === "undefined") return undefined;
    const visiveis = new Map();
    const obs = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((e) => visiveis.set(e.target.id, e.isIntersecting));
        const primeira = els.find((el) => visiveis.get(el.id));
        if (primeira) setAtiva(primeira.id.replace("opcoes-", ""));
      },
      { rootMargin: "-80px 0px -55% 0px" }
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [secoes, busca]);

  // Busca sem resultado: nenhuma opção foi desenhada. Olha as OPÇÕES, não as
  // seções — a seção só se esconde no efeito dela, depois deste.
  useLayoutEffect(() => {
    const el = conteudoRef.current;
    if (!el) return;
    setVazio(!!busca && !el.querySelector("[data-opcao='1']"));
  });

  const irPara = (id) => {
    const el = document.getElementById(`opcoes-${id}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    setAtiva(id);
  };

  return (
    <BuscaContext.Provider value={{ busca: semAcento(busca.trim()), paiCasou: false }}>
      <div className={classes.pagina}>
        <nav className={classes.indice} aria-label="Áreas das configurações">
          {secoes.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`${classes.itemDoIndice} ${ativa === s.id ? classes.itemAtivo : ""}`}
              onClick={() => irPara(s.id)}
            >
              {s.titulo}
            </button>
          ))}
        </nav>

        <div className={classes.conteudo} ref={conteudoRef}>
          <div className={classes.busca}>
            <div className={classes.caixaDeBusca}>
              <SearchIcon fontSize="small" color="disabled" />
              <InputBase
                fullWidth
                placeholder="Buscar uma configuração (ex.: presença, IA, comissão)"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                inputProps={{ "aria-label": "Buscar configuração" }}
              />
              {busca && (
                <IconButton size="small" aria-label="Limpar busca" onClick={() => setBusca("")}>
                  <CloseIcon fontSize="small" />
                </IconButton>
              )}
            </div>
            <div className={classes.chips}>
              {secoes.map((s) => (
                <button key={s.id} type="button" className={classes.chip} onClick={() => irPara(s.id)}>
                  {s.titulo}
                </button>
              ))}
            </div>
          </div>

          {children}

          {vazio && (
            <div className={classes.nadaEncontrado}>
              Nenhuma configuração com "{busca}". Tente outra palavra.
            </div>
          )}
        </div>
      </div>
    </BuscaContext.Provider>
  );
};

/** Uma área (Atendimento, Kanban...). Some na busca quando nada dela casa. */
export const Secao = ({ id, titulo, descricao, children }) => {
  const classes = useStyles();
  const { busca } = useContext(BuscaContext);
  const corpoRef = useRef(null);
  const [temItens, setTemItens] = useState(true);

  useLayoutEffect(() => {
    const el = corpoRef.current;
    setTemItens(!!el && el.childElementCount > 0);
  });

  const casouTitulo = !!busca && semAcento(`${titulo} ${descricao || ""}`).includes(busca);
  const esconder = !!busca && !temItens;

  return (
    <BuscaContext.Provider value={{ busca: casouTitulo ? "" : busca, paiCasou: casouTitulo }}>
      <section
        id={`opcoes-${id}`}
        className={classes.secao}
        style={esconder ? { display: "none" } : undefined}
      >
        <h2 className={classes.tituloDaSecao}>{titulo}</h2>
        {descricao && <p className={classes.descricaoDaSecao}>{descricao}</p>}
        <div className={classes.corpoDaSecao} ref={corpoRef}>
          {children}
        </div>
      </section>
    </BuscaContext.Provider>
  );
};

/** A explicação, recolhida em 2 linhas quando é longa. */
const Descricao = ({ children }) => {
  const classes = useStyles();
  const ref = useRef(null);
  const [aberta, setAberta] = useState(false);
  const [longa, setLonga] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !aberta) setLonga(el.scrollHeight > el.clientHeight + 1);
  }, [children, aberta]);

  return (
    <>
      <div ref={ref} className={`${classes.descricao} ${aberta ? "" : classes.descricaoRecolhida}`}>
        {children}
      </div>
      {(longa || aberta) && (
        <button type="button" className={classes.verMais} onClick={() => setAberta((a) => !a)}>
          {aberta ? "Ver menos" : "Ver mais"}
        </button>
      )}
    </>
  );
};

/**
 * Uma opção. `controle` vai à direita (Switch, Select, campo). `children` são
 * as opções que dependem desta (tolerância, horário...), recuadas embaixo.
 * `termos` entra na busca além do título e da explicação — use para os
 * títulos das opções filhas, senão buscar por elas esconderia a mãe.
 */
export const Opcao = ({
  titulo,
  descricao,
  controle,
  salvando = false,
  erro,
  aviso,
  termos = "",
  aninhada = false,
  children,
}) => {
  const classes = useStyles();
  const { busca, paiCasou } = useContext(BuscaContext);
  const casou =
    !busca || paiCasou || semAcento(`${titulo} ${typeof descricao === "string" ? descricao : ""} ${termos}`).includes(busca);
  if (!casou) return null;

  return (
    <div className={aninhada ? classes.linhaAninhada : classes.linha} data-opcao="1">
      <div className={classes.cabecaDaLinha}>
        <div className={classes.textoDaLinha}>
          <div className={classes.tituloDaLinha}>
            {titulo}
            {salvando && <span className={classes.status}>Salvando…</span>}
          </div>
          {descricao && <Descricao>{descricao}</Descricao>}
          {erro && <div className={classes.erro}>{erro}</div>}
          {aviso && <div className={classes.aviso}>{aviso}</div>}
        </div>
        {controle && <div className={classes.controle}>{controle}</div>}
      </div>
      {children && (
        <BuscaContext.Provider value={{ busca: "", paiCasou: true }}>
          <div className={classes.filhos}>{children}</div>
        </BuscaContext.Provider>
      )}
    </div>
  );
};

/** Um componente pronto (lista de webhooks, distribuição...) dentro da seção. */
export const Bloco = ({ termos = "", children }) => {
  const classes = useStyles();
  const { busca, paiCasou } = useContext(BuscaContext);
  if (busca && !paiCasou && !semAcento(termos).includes(busca)) return null;
  return (
    <div className={classes.bloco} data-opcao="1">
      {children}
    </div>
  );
};
