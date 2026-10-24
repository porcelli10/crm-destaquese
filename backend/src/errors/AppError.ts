/**
 * Código numérico da recusa da Meta (Cloud API / Graph), quando o erro veio
 * dela: `error.code` (ex.: 131047 = janela de 24 h) e `error.error_subcode`.
 * Vai junto da frase em português na resposta HTTP (`app.ts`), para quem
 * consome a API por máquina — o agente de IA decide "entregou ou não" pelo
 * código, não adivinhando pelo texto. Ver helpers/motivoDaFalhaNoEnvio.
 */
export interface CodigoDaMeta {
  metaCode?: number;
  metaSubcode?: number;
}

class AppError {
  public readonly message: string;

  public readonly statusCode: number;

  public readonly metaCode?: number;

  public readonly metaSubcode?: number;

  constructor(message: string, statusCode = 400, meta?: CodigoDaMeta | null) {
    this.message = message;
    this.statusCode = statusCode;
    if (meta?.metaCode !== undefined) this.metaCode = meta.metaCode;
    if (meta?.metaSubcode !== undefined) this.metaSubcode = meta.metaSubcode;
  }
}

export default AppError;
