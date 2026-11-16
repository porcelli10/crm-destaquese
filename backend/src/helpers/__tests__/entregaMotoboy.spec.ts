import {
  distanciaMetros,
  lerInstante,
  lerPosicao,
  mensagemChegando,
  mensagemConcluida,
  mensagemDeSaida
} from "../entregaMotoboy";

const AGORA = Date.parse("2026-11-16T15:00:00Z");

describe("entregaMotoboy", () => {
  it("lê o POST de formulário do Traccar Client (velocidade em nós)", () => {
    const p = lerPosicao(
      {
        id: "abc123",
        lat: "-22.9068",
        lon: "-43.1729",
        timestamp: String(AGORA / 1000),
        speed: "10",
        bearing: "90",
        accuracy: "8.5",
        batt: "76"
      },
      null,
      AGORA
    );
    expect(p).toEqual({
      token: "abc123",
      lat: -22.9068,
      lng: -43.1729,
      recordedAt: new Date(AGORA),
      speedKmh: 18.5,
      bearing: 90,
      accuracy: 8.5,
      battery: 76
    });
  });

  it("aceita o token no caminho da URL e o campo location 'lat,lng'", () => {
    const p = lerPosicao({ location: "-22.9,-43.1" }, "tok", AGORA);
    expect(p?.token).toBe("tok");
    expect(p?.lat).toBe(-22.9);
    expect(p?.lng).toBe(-43.1);
  });

  it("aceita o JSON de apps de geolocalização (m/s e bateria 0..1)", () => {
    const p = lerPosicao(
      {
        device_id: "x",
        location: {
          timestamp: new Date(AGORA).toISOString(),
          coords: { latitude: -23.5, longitude: -46.6, speed: 5, heading: 180, accuracy: 4 },
          battery: { level: 0.42 }
        }
      },
      null,
      AGORA
    );
    expect(p?.speedKmh).toBe(18);
    expect(p?.lat).toBe(-23.5);
  });

  it("recusa pedido sem token, sem coordenada ou com 0,0", () => {
    expect(lerPosicao({ lat: "1", lon: "2" }, null, AGORA)).toBeNull();
    expect(lerPosicao({ id: "a", lat: "1" }, null, AGORA)).toBeNull();
    expect(lerPosicao({ id: "a", lat: "0", lon: "0" }, null, AGORA)).toBeNull();
    expect(lerPosicao({ id: "a", lat: "95", lon: "0" }, null, AGORA)).toBeNull();
  });

  it("timestamp em segundos, milissegundos ou ISO; relógio absurdo vira agora", () => {
    expect(lerInstante(AGORA / 1000, AGORA).getTime()).toBe(AGORA);
    expect(lerInstante(AGORA, AGORA).getTime()).toBe(AGORA);
    expect(lerInstante("2026-11-16T14:59:00Z", AGORA).getTime()).toBe(AGORA - 60000);
    expect(lerInstante(AGORA / 1000 + 86400, AGORA).getTime()).toBe(AGORA);
    expect(lerInstante("", AGORA).getTime()).toBe(AGORA);
  });

  it("distância em metros (haversine)", () => {
    const d = distanciaMetros(-22.9068, -43.1729, -22.9068, -43.1700);
    expect(d).toBeGreaterThan(290);
    expect(d).toBeLessThan(310);
    expect(distanciaMetros(1, 1, 1, 1)).toBe(0);
  });

  it("mensagens de entrega e de busca", () => {
    expect(
      mensagemDeSaida({ tipo: "entrega", loja: "Oficial TI", motoboy: "João Pedro", cliente: "Maria Souza", link: "https://x/entrega/t" })
    ).toBe(
      "Olá, Maria! O João, motoboy da Oficial TI, saiu para fazer a sua entrega.\n\nAcompanhe em tempo real: https://x/entrega/t"
    );
    expect(mensagemDeSaida({ tipo: "busca", loja: "Loja", motoboy: null, cliente: null, link: null })).toBe(
      "Olá! O motoboy da Loja está a caminho para buscar o seu aparelho."
    );
    expect(mensagemChegando({ tipo: "busca", loja: "L", motoboy: "Ana" })).toContain("Ana está chegando para buscar");
    expect(mensagemConcluida({ tipo: "entrega", loja: "L" })).toContain("Entrega concluída");
  });
});
