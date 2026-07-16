import { Request, Response, NextFunction } from "express";

// Rate limiter simples em memória (sem dependência externa). Suficiente para
// mitigar brute-force/credential-stuffing em endpoints públicos. Como o backend
// roda com 1 réplica, o estado em memória é adequado; reinicia a cada deploy.

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Limpa buckets expirados periodicamente para não crescer sem limite.
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (now > bucket.resetAt) buckets.delete(key);
  }
}, 10 * 60 * 1000);
if (typeof cleanup.unref === "function") cleanup.unref();

/** Extrai o IP real do cliente (atrás do Traefik). */
const clientIp = (req: Request): string => {
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp) return realIp;
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd) return fwd.split(",")[0].trim();
  return req.ip || req.socket?.remoteAddress || "unknown";
};

interface Options {
  windowMs: number;
  max: number;
  keyPrefix?: string;
}

export const rateLimiter = ({ windowMs, max, keyPrefix = "rl" }: Options) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = `${keyPrefix}:${clientIp(req)}`;
    const now = Date.now();

    let bucket = buckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (bucket.count > max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      res
        .status(429)
        .json({ error: "Muitas tentativas. Tente novamente mais tarde." });
      return;
    }

    next();
  };
};

export default rateLimiter;
