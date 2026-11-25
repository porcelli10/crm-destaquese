import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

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
    if (paginas <= 1) return undefined;
    const t = setInterval(() => setPagina((p) => (p + 1) % paginas), GIRAR_PAGINA_MS);
    return () => clearInterval(t);
  }, [paginas]);

  useEffect(() => {
    document.title = "Modo TV · Ordens de serviço";
  }, []);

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
              : paginas > 1
              ? `Página ${pagina + 1} de ${paginas}`
              : "Atualiza sozinho"}
          </div>
        </div>
      </div>

      {ordens.length === 0 ? (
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
