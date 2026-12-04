declare namespace Express {
  export interface Request {
    user: {
      id: string;
      profile: string;
      companyId: number;
      /** Super-admin visitando outra empresa: só leitura. Ver `visitaSomenteLeitura`. */
      somenteLeitura?: boolean;
      /** Super-admin dentro da empresa do cliente, agindo como o admin dela. */
      visitaEdicao?: boolean;
      /** Id do super por trás da visita com edição (para o log). */
      visitante?: number;
    };
  }
}
