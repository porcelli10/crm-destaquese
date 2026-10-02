declare namespace Express {
  export interface Request {
    user: {
      id: string;
      profile: string;
      companyId: number;
      /** Super-admin visitando outra empresa: só leitura. Ver `visitaSomenteLeitura`. */
      somenteLeitura?: boolean;
    };
  }
}
