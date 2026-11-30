import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";

import api from "../../services/api";
import { formatOrderNumber } from "../../helpers/serviceOrders";

/*
 * Modo TV das O.S. (2026-11-25): a tela que fica ligada na bancada.
 *
 * Pública por token (ver PainelTvDaOsService no backend): a TV não faz login.
 * Escura e com letra grande de propósito — é lida de longe, o dia inteiro.
 *
 * - Atualiza a cada 20 s por consulta, e não por socket: o socket exige sessão,
 *   e a TV não tem. 20 s é o bastante para quem olha de longe.
 * - Falha de rede NÃO apaga a tela: mantém o último retrato e avisa no canto.
 *   Uma TV em branco por causa de um Wi-Fi instável lê como sistema quebrado.
 * - Cabe o que cabe: quando há mais cartões do que a tela comporta, as páginas
 *   giram sozinhas a cada 15 s, porque ninguém vai rolar uma TV.
 *
 * Painel da semana (2026-11-30, `?modo=semana`, pedido da Rapha Tech): o mesmo
 * link, outra pergunta. Em vez de "o que está na bancada", "o que sai em cada
 * dia útil" — 5 colunas (seg–sex), as atrasadas à parte e os alertas ao lado
 * (regras em `painelTvSemana` no backend). Também não rola nem pagina: coluna
 * que não cabe mostra "+N" no pé.
 */

const ATUALIZAR_MS = 20 * 1000;
const GIRAR_PAGINA_MS = 15 * 1000;

const CORES = {
  vencido: { fundo: "#3A1416", fio: "#E53935", texto: "#FF8A80", rotulo: "Prazo vencido" },
  urgente: { fundo: "#3A1427", fio: "#EC407A", texto: "#FF80AB", rotulo: "Urgente" },
  prazo_proximo: { fundo: "#3A2510", fio: "#FB8C00", texto: "#FFB74D", rotulo: "Prazo próximo" },
  aguardando_peca: { fundo: "#2A1838", fio: "#AB47BC", texto: "#E1BEE7", rotulo: "Aguardando peça" },
  normal: { fundo: "#1E1E2B", fio: "#3C3C4E", texto: "#A2A2B2", rotulo: "" },
};

const textoDoPrazo = (prazo, dias) => {
  if (!prazo) return "Sem previsão";
  const [, mes, dia] = prazo.split("-");
  if (dias < -1) return `Venceu há ${-dias} dias`;
  if (dias === -1) return "Venceu ontem";
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return `Entrega ${dia}/${mes}`;
};

const horaAgora = () =>
  new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const useTamanhoDaTela = () => {
  const [tamanho, setTamanho] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const ao = () => setTamanho({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", ao);
    return () => window.removeEventListener("resize", ao);
  }, []);
  return tamanho;
};

const Cartao = ({ os }) => {
  const principal = (os.marcas && os.marcas[0]) || "normal";
  const cor = CORES[principal] || CORES.normal;
  const prazoAlerta = os.marcas.includes("vencido") || os.marcas.includes("prazo_proximo");

  return (
    <div
      style={{
        background: cor.fundo,
        borderLeft: `10px solid ${cor.fio}`,
        borderRadius: 12,
        padding: "14px 18px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        overflow: "hidden",
        minHeight: 0,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <span style={{ fontSize: 40, fontWeight: 800, color: "#FFFFFF", lineHeight: 1 }}>
          {formatOrderNumber(os.numero)}
        </span>
        <span
          style={{
            fontSize: 22,
            fontWeight: 700,
            color: prazoAlerta ? cor.texto : "#ECECF2",
            whiteSpace: "nowrap",
          }}
        >
          {textoDoPrazo(os.prazo, os.diasParaPrazo)}
        </span>
      </div>
      <div
        style={{
          fontSize: 26,
          fontWeight: 600,
          color: "#ECECF2",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {os.equipamento || "Equipamento não informado"}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span
          style={{
            fontSize: 18,
            fontWeight: 700,
            color: "#15151F",
            background: "#ECECF2",
            borderRadius: 6,
            padding: "2px 10px",
          }}
        >
          {os.situacao}
        </span>
        {os.marcas
          .filter((m) => m !== "prazo_proximo" && m !== "vencido")
          .map((m) => (
            <span
              key={m}
              style={{
                fontSize: 18,
                fontWeight: 700,
                color: "#FFFFFF",
                background: CORES[m].fio,
                borderRadius: 6,
                padding: "2px 10px",
              }}
            >
              {m === "aguardando_peca" && os.peca ? `Peça: ${os.peca}` : CORES[m].rotulo}
            </span>
          ))}
        {os.tecnico && (
          <span style={{ fontSize: 18, color: "#A2A2B2", marginLeft: "auto" }}>{os.tecnico}</span>
        )}
      </div>
    </div>
  );
};

/* ---------------------------- Painel da semana ---------------------------- */

const ALERTAS = [
  { chave: "orcamentoAtrasado", titulo: "Orçamento atrasado", cor: "#FB8C00", util: true },
  { chave: "aguardandoAprovacao", titulo: "Aguardando aprovação", cor: "#42A5F5" },
  { chave: "entregasHojeAmanha", titulo: "Entrega hoje / amanhã", cor: "#FFB74D", prazo: true },
  { chave: "prontasSemRetirada", titulo: "Pronta sem retirada", cor: "#66BB6A" },
  { chave: "perto90", titulo: "Perto dos 90 dias", cor: "#E53935" },
];

// "Orçamento atrasado" conta dias ÚTEIS (o backend não pesa o fim de semana);
// os outros, dias corridos.
const textoDosDias = (dias, grupo) => {
  if (grupo.prazo) return dias === 0 ? "hoje" : "amanhã";
  const n = `${dias} ${dias === 1 ? "dia" : "dias"}`;
  if (!grupo.util) return n;
  return `${n} ${dias === 1 ? "útil" : "úteis"}`;
};

/** O dia de hoje (YYYY-MM-DD) pelo relógio da TV, que está na loja. */
const hojeLocal = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const NOMES_DOS_DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const rotuloCurto = (dia) => {
  const [a, m, d] = dia.split("-").map(Number);
  const semana = NOMES_DOS_DIAS[new Date(Date.UTC(a, m - 1, d, 12)).getUTCDay()];
  return `${semana} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};

// Altura de um cartão compacto e o espaço entre eles: é a régua do "+N".
const ALTURA_CARTAO_SEMANA = 112;
const ESPACO_CARTAO_SEMANA = 10;

const CartaoDaSemana = ({ os, dia, atrasada }) => {
  const marcas = os.marcas || [];
  const principal = marcas[0] || "normal";
  const cor = CORES[principal] || CORES.normal;
  // Prazo num sábado/domingo cai na coluna do próximo dia útil: diz qual é.
  const outroDia = !atrasada && dia && os.prazo && os.prazo !== dia;
  const extra = marcas.find((m) => m === "urgente" || m === "aguardando_peca");

  return (
    <div
      style={{
        background: cor.fundo,
        borderLeft: `8px solid ${cor.fio}`,
        borderRadius: 10,
        padding: "8px 12px",
        height: ALTURA_CARTAO_SEMANA,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <span style={{ fontSize: 34, fontWeight: 800, color: "#FFFFFF", lineHeight: 1 }}>
          {formatOrderNumber(os.numero)}
        </span>
        {atrasada || outroDia ? (
          <span style={{ fontSize: 17, fontWeight: 700, color: cor.texto, whiteSpace: "nowrap" }}>
            {atrasada
              ? os.diasParaPrazo < 0
                ? `há ${-os.diasParaPrazo}d`
                : textoDoPrazo(os.prazo, os.diasParaPrazo)
              : `Prazo ${rotuloCurto(os.prazo)}`}
          </span>
        ) : (
          extra && (
            <span
              style={{
                fontSize: 16,
                fontWeight: 700,
                color: "#FFFFFF",
                background: CORES[extra].fio,
                borderRadius: 6,
                padding: "1px 8px",
                whiteSpace: "nowrap",
              }}
            >
              {CORES[extra].rotulo}
            </span>
          )
        )}
      </div>
      <div
        style={{
          fontSize: 21,
          fontWeight: 600,
          color: "#ECECF2",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {os.equipamento || "Equipamento não informado"}
      </div>
      <div
        style={{
          fontSize: 17,
          color: "#A2A2B2",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        <b style={{ color: "#ECECF2" }}>{os.situacao}</b>
        {os.tecnico ? ` · ${os.tecnico}` : ""}
      </div>
    </div>
  );
};

const ColunaDaSemana = ({ titulo, ordens, dia, destaque, atrasada, cabem }) => {
  // Não cabe tudo: o último lugar vira o "+N".
  const sobra = ordens.length > cabem ? ordens.length - (cabem - 1) : 0;
  const visiveis = sobra ? ordens.slice(0, Math.max(0, cabem - 1)) : ordens;
  const corTitulo = atrasada ? CORES.vencido.fio : "#FFFFFF";
  const borda = destaque ? "#7C7CFF" : atrasada ? CORES.vencido.fio : "transparent";

  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        gap: ESPACO_CARTAO_SEMANA,
        background: destaque ? "#262640" : atrasada ? "#24151A" : "#1A1A26",
        border: `3px solid ${borda}`,
        borderRadius: 14,
        padding: 10,
        boxSizing: "border-box",
        overflow: "hidden",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, minHeight: 40 }}>
        <span
          style={{
            fontSize: 24,
            fontWeight: 800,
            color: corTitulo,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            minWidth: 0,
          }}
        >
          {titulo}
        </span>
        <span style={{ fontSize: 26, fontWeight: 800, color: "#A2A2B2", flexShrink: 0 }}>{ordens.length}</span>
      </div>
      {visiveis.map((os) => (
        <CartaoDaSemana key={os.id} os={os} dia={dia} atrasada={atrasada} />
      ))}
      {sobra > 0 && (
        <div
          style={{
            height: ALTURA_CARTAO_SEMANA,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 34,
            fontWeight: 800,
            color: "#A2A2B2",
            border: "2px dashed #3C3C4E",
            borderRadius: 10,
            boxSizing: "border-box",
          }}
        >
          +{sobra}
        </div>
      )}
      {ordens.length === 0 && (
        <div style={{ fontSize: 20, color: "#5C5C70", textAlign: "center", marginTop: 12 }}>
          Nada para este dia
        </div>
      )}
    </div>
  );
};

const PainelDosAlertas = ({ alertas, altura }) => {
  // Cada grupo: título (~52px) + linhas de 30px. A altura é dividida entre os
  // 5 grupos; o que não cabe vira "e mais N".
  const porGrupo = Math.max(1, Math.min(5, Math.floor((altura / ALERTAS.length - 52) / 30)));

  return (
    <div
      style={{
        width: "26%",
        minWidth: 360,
        maxWidth: 520,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        overflow: "hidden",
      }}
    >
      {ALERTAS.map((g) => {
        const a = (alertas && alertas[g.chave]) || { total: 0, itens: [] };
        const mostrados = a.itens.slice(0, porGrupo);
        return (
          <div
            key={g.chave}
            style={{
              flex: 1,
              minHeight: 0,
              background: "#1A1A26",
              borderLeft: `8px solid ${g.cor}`,
              borderRadius: 12,
              padding: "8px 14px",
              overflow: "hidden",
              opacity: a.total ? 1 : 0.55,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
              <span style={{ fontSize: 22, fontWeight: 800, color: g.cor }}>{g.titulo}</span>
              <span style={{ fontSize: 32, fontWeight: 800, color: "#FFFFFF", lineHeight: 1 }}>{a.total}</span>
            </div>
            {mostrados.map((i, idx) => (
              <div
                key={`${i.numero}-${idx}`}
                style={{
                  fontSize: 20,
                  color: "#ECECF2",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  lineHeight: "30px",
                }}
              >
                <b>{formatOrderNumber(i.numero)}</b>
                {` · ${i.equipamento || "Equipamento"} · `}
                <b style={{ color: g.cor }}>{textoDosDias(i.dias, g)}</b>
              </div>
            ))}
            {a.total > mostrados.length && (
              <div style={{ fontSize: 16, color: "#8E8EA0" }}>e mais {a.total - mostrados.length}</div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const PainelDaSemana = ({ painel, h }) => {
  const semana = painel.semana || [];
  const atrasadas = painel.atrasadas || [];
  const hoje = hojeLocal();
  // Altura das colunas: a tela menos o cabeçalho (~100px) e os respiros.
  const alturaColunas = h - 16 * 3 - 100;
  // Quantos cartões cabem abaixo do título da coluna (~70px com padding).
  const cabem = Math.max(
    1,
    Math.floor(
      (alturaColunas - 70 + ESPACO_CARTAO_SEMANA) / (ALTURA_CARTAO_SEMANA + ESPACO_CARTAO_SEMANA)
    )
  );

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", gap: 10 }}>
        {atrasadas.length > 0 && (
          <ColunaDaSemana titulo="Atrasadas" ordens={atrasadas} atrasada cabem={cabem} />
        )}
        {semana.map((d) => (
          <ColunaDaSemana
            key={d.dia}
            titulo={d.rotulo}
            dia={d.dia}
            ordens={d.ordens || []}
            destaque={d.dia === hoje}
            cabem={cabem}
          />
        ))}
      </div>
      <PainelDosAlertas alertas={painel.alertas} altura={alturaColunas} />
    </div>
  );
};

const Mensagem = ({ titulo, texto }) => (
  <div
    style={{
      minHeight: "100vh",
      background: "#15151F",
      color: "#ECECF2",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "Inter, Roboto, sans-serif",
      textAlign: "center",
      padding: 24,
    }}
  >
    <div style={{ fontSize: 40, fontWeight: 800 }}>{titulo}</div>
    {texto && <div style={{ fontSize: 24, color: "#A2A2B2", marginTop: 12 }}>{texto}</div>}
  </div>
);

const ServiceOrdersTv = () => {
  const { token } = useParams();
  const location = useLocation();
  const modoSemana = new URLSearchParams(location.search).get("modo") === "semana";
  const [painel, setPainel] = useState(null);
  const [erro, setErro] = useState(null);
  const [semConexao, setSemConexao] = useState(false);
  const [hora, setHora] = useState(horaAgora());
  const [pagina, setPagina] = useState(0);
  const { w, h } = useTamanhoDaTela();
  const montado = useRef(true);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get(`/public/os-tv/${token}`);
      if (!montado.current) return;
      setPainel(data);
      setErro(null);
      setSemConexao(false);
    } catch (err) {
      if (!montado.current) return;
      const status = err?.response?.status;
      if (status === 404) setErro("invalido");
      else if (status === 403) setErro("pausado");
      else setSemConexao(true);
    }
  }, [token]);

  useEffect(() => {
    montado.current = true;
    carregar();
    const t = setInterval(carregar, ATUALIZAR_MS);
    // Voltar a ficar visível (TV que acordou) atualiza na hora.
    const ao = () => document.visibilityState === "visible" && carregar();
    document.addEventListener("visibilitychange", ao);
    return () => {
      montado.current = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", ao);
    };
  }, [carregar]);

  useEffect(() => {
    const t = setInterval(() => setHora(horaAgora()), 15 * 1000);
    return () => clearInterval(t);
  }, []);

  // Quantos cartões cabem: colunas de ~420px e linhas de ~170px abaixo do cabeçalho.
  const colunas = Math.max(1, Math.floor((w - 32) / 420));
  const linhas = Math.max(1, Math.floor((h - 150) / 170));
  const porPagina = colunas * linhas;
  const ordens = painel?.ordens || [];
  const paginas = Math.max(1, Math.ceil(ordens.length / porPagina));

  useEffect(() => {
    setPagina((p) => (p >= paginas ? 0 : p));
    // O painel da semana não pagina: o que não cabe vira "+N".
    if (paginas <= 1 || modoSemana) return undefined;
    const t = setInterval(() => setPagina((p) => (p + 1) % paginas), GIRAR_PAGINA_MS);
    return () => clearInterval(t);
  }, [paginas, modoSemana]);

  useEffect(() => {
    document.title = modoSemana ? "Modo TV · Semana das O.S." : "Modo TV · Ordens de serviço";
  }, [modoSemana]);

  if (erro === "invalido") {
    return (
      <Mensagem
        titulo="Link do Modo TV inválido"
        texto="Este link foi revogado ou trocado. Gere outro na tela de Ordens de Serviço do CRM."
      />
    );
  }
  if (erro === "pausado") {
    return <Mensagem titulo="Acesso suspenso" texto="Fale com o administrador do CRM." />;
  }
  if (!painel) return <Mensagem titulo="Carregando..." />;

  const visiveis = ordens.slice(pagina * porPagina, (pagina + 1) * porPagina);
  const r = painel.resumo || {};
  const contadores = [
    ["Em andamento", r.total, "#ECECF2"],
    ["Prazo vencido", r.vencido, CORES.vencido.fio],
    ["Urgentes", r.urgente, CORES.urgente.fio],
    ["Vence hoje/amanhã", r.prazo_proximo, CORES.prazo_proximo.fio],
    ["Aguardando peça", r.aguardando_peca, CORES.aguardando_peca.fio],
  ];

  return (
    <div
      style={{
        height: "100vh",
        overflow: "hidden",
        background: "#15151F",
        color: "#ECECF2",
        fontFamily: "Inter, Roboto, sans-serif",
        display: "flex",
        flexDirection: "column",
        padding: 16,
        boxSizing: "border-box",
        gap: 16,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 24, minHeight: 80 }}>
        {painel.company?.logoUrl ? (
          <div style={{ background: "#FFFFFF", borderRadius: 10, padding: "6px 12px" }}>
            <img src={painel.company.logoUrl} alt={painel.company.name} style={{ height: 48, display: "block" }} />
          </div>
        ) : (
          <div style={{ fontSize: 30, fontWeight: 800 }}>{painel.company?.name}</div>
        )}
        <div style={{ display: "flex", gap: 24, flex: 1, justifyContent: "center", flexWrap: "wrap" }}>
          {contadores.map(([rotulo, valor, cor]) => (
            <div key={rotulo} style={{ textAlign: "center" }}>
              <div style={{ fontSize: 36, fontWeight: 800, color: cor, lineHeight: 1 }}>{valor || 0}</div>
              <div style={{ fontSize: 16, color: "#A2A2B2" }}>{rotulo}</div>
            </div>
          ))}
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1 }}>{hora}</div>
          <div style={{ fontSize: 15, color: semConexao ? "#FF8A80" : "#8E8EA0" }}>
            {semConexao
              ? "Sem conexão — mostrando a última atualização"
              : modoSemana
              ? "Semana · atualiza sozinho"
              : paginas > 1
              ? `Página ${pagina + 1} de ${paginas}`
              : "Atualiza sozinho"}
          </div>
        </div>
      </div>

      {modoSemana ? (
        <PainelDaSemana painel={painel} h={h} />
      ) : ordens.length === 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 40, fontWeight: 800 }}>
          Nenhuma O.S. em andamento
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${linhas}, minmax(0, 1fr))`,
            gap: 12,
            minHeight: 0,
          }}
        >
          {visiveis.map((os) => (
            <Cartao key={os.id} os={os} />
          ))}
        </div>
      )}
    </div>
  );
};

export default ServiceOrdersTv;
