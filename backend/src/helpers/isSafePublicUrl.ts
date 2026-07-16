import { lookup } from "dns/promises";
import net from "net";
import { URL } from "url";

// Verificação anti-SSRF para URLs que o servidor vai buscar (ex.: mídia de
// webhooks vinda de payload externo). Bloqueia esquemas não-http(s), hosts
// locais e qualquer host que resolva para faixas de IP privadas/internas
// (localhost, redes internas, metadata de cloud 169.254.169.254, etc.).

const isPrivateIp = (ip: string): boolean => {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    if (p[0] === 0) return true;
    if (p[0] === 10) return true;
    if (p[0] === 127) return true; // loopback
    if (p[0] === 169 && p[1] === 254) return true; // link-local / cloud metadata
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true; // CGNAT
    if (p[0] >= 224) return true; // multicast/reservado
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === "::1" || low === "::") return true;
    if (low.startsWith("fc") || low.startsWith("fd")) return true; // ULA
    if (low.startsWith("fe80")) return true; // link-local
    if (low.startsWith("::ffff:")) return isPrivateIp(low.replace("::ffff:", ""));
    return false;
  }
  return true; // desconhecido → trata como inseguro
};

export const isSafePublicUrl = async (urlString: string): Promise<boolean> => {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;

  const host = url.hostname.toLowerCase();

  if (net.isIP(host)) {
    return !isPrivateIp(host);
  }

  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return false;
  }

  try {
    const results = await lookup(host, { all: true });
    if (!results.length) return false;
    return results.every(r => !isPrivateIp(r.address));
  } catch {
    return false;
  }
};

export default isSafePublicUrl;
