declare namespace Express {
  export interface Request {
    user: { id: string; profile: string; companyId: number };
    /*
     * Preenchido só pelo `stockPushAuth`, nas rotas em que quem chama é um
     * sistema de fora e não uma sessão do painel. Fica separado do `user` de
     * propósito: ali dentro há `profile` e `id`, e um envio de estoque não tem
     * pessoa nenhuma por trás — inventar um usuário faria o razão do produto
     * atribuir o movimento a alguém que não o fez.
     *
     * O tipo vem por `import()` porque este arquivo é global: um `import` no
     * topo o transformaria em módulo e a ampliação do `Request` sumiria.
     */
    stockIntegration?: import("../models/StockIntegration").default;
  }
}
