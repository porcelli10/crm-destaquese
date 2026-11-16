import React, { useEffect, useRef, useState } from "react";

import { carregarLeaflet, camadaBase } from "../../helpers/mapa";

const COR_MOTOBOY = "#2563EB";
const COR_DESTINO = "#DC2626";

// Rótulo e dica viram HTML no Leaflet: nome de pessoa nunca entra cru.
const escapar = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const marcador = (L, cor, rotulo) =>
  L.divIcon({
    className: "",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:50%;background:${cor};border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;color:#fff;font:700 11px/1 sans-serif">${escapar(rotulo)}</div>`,
  });

/**
 * Mapa Leaflet controlado por props.
 *
 * - `motoboys`: [{ id, lat, lng, rotulo, titulo }] — um ponto azul cada.
 * - `destino`: { lat, lng } — ponto vermelho.
 * - `trajeto`: [[lat, lng], ...] — a linha percorrida.
 * - `onClick(lat, lng)`: liga o modo "marcar no mapa".
 *
 * O enquadramento só é ajustado sozinho na PRIMEIRA vez que há pontos (e
 * quando `enquadrarSempre`): recentralizar a cada posição nova tiraria o
 * mapa da mão de quem está mexendo nele.
 */
const MapaAoVivo = ({
  motoboys = [],
  destino = null,
  trajeto = [],
  onClick,
  altura = 360,
  centroInicial = [-15.78, -47.93],
  enquadrarSempre = false,
}) => {
  const caixa = useRef(null);
  const mapa = useRef(null);
  const camadas = useRef(null);
  const enquadrado = useRef(false);
  const clique = useRef(onClick);
  const [erro, setErro] = useState(null);
  const [pronto, setPronto] = useState(false);

  clique.current = onClick;

  useEffect(() => {
    let ativo = true;
    carregarLeaflet()
      .then((L) => {
        if (!ativo || !caixa.current || mapa.current) return;
        const m = L.map(caixa.current, { zoomControl: true }).setView(centroInicial, 4);
        camadaBase(L).addTo(m);
        camadas.current = L.layerGroup().addTo(m);
        m.on("click", (e) => clique.current && clique.current(e.latlng.lat, e.latlng.lng));
        mapa.current = m;
        setPronto(true);
        setTimeout(() => m.invalidateSize(), 200);
      })
      .catch((e) => ativo && setErro(e.message));
    return () => {
      ativo = false;
      if (mapa.current) {
        mapa.current.remove();
        mapa.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const L = window.L;
    if (!pronto || !L || !mapa.current) return;
    const grupo = camadas.current;
    grupo.clearLayers();
    const pontos = [];

    if (trajeto && trajeto.length > 1) {
      L.polyline(trajeto, { color: COR_MOTOBOY, weight: 4, opacity: 0.6 }).addTo(grupo);
    }
    if (destino && destino.lat !== null && destino.lat !== undefined) {
      L.marker([destino.lat, destino.lng], { icon: marcador(L, COR_DESTINO, "D") })
        .bindTooltip("Destino")
        .addTo(grupo);
      pontos.push([destino.lat, destino.lng]);
    }
    motoboys
      .filter((m) => m.lat !== null && m.lat !== undefined)
      .forEach((m) => {
        L.marker([m.lat, m.lng], { icon: marcador(L, m.cor || COR_MOTOBOY, m.rotulo || "") })
          .bindTooltip(escapar(m.titulo || "Motoboy"))
          .addTo(grupo);
        pontos.push([m.lat, m.lng]);
      });

    if (pontos.length && (!enquadrado.current || enquadrarSempre)) {
      if (pontos.length === 1) mapa.current.setView(pontos[0], 15);
      else mapa.current.fitBounds(pontos, { padding: [40, 40], maxZoom: 16 });
      enquadrado.current = true;
    }
  }, [pronto, motoboys, destino, trajeto, enquadrarSempre]);

  if (erro) {
    return (
      <div style={{ height: altura, display: "flex", alignItems: "center", justifyContent: "center", opacity: 0.7 }}>
        {erro}
      </div>
    );
  }

  return (
    <div
      ref={caixa}
      style={{ height: altura, width: "100%", borderRadius: 10, overflow: "hidden", cursor: onClick ? "crosshair" : undefined }}
    />
  );
};

export default MapaAoVivo;
