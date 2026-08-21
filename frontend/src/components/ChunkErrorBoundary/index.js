import React from "react";

import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";

import recarregarUmaVez from "../../helpers/recarregarUmaVez";

/**
 * O que sobra da tela quando alguma coisa estoura durante o render.
 *
 * ## Por que existe
 *
 * O painel carrega as 42 telas internas por `lazy`, e o nome de cada arquivo
 * leva um hash que MUDA a cada deploy. A aba que já estava aberta continua
 * pedindo os nomes velhos — e o `serve -s`, que é quem serve o build, **não
 * responde 404 para arquivo inexistente: responde 200 com o index.html**.
 * Medido em 2026-08-21, logo depois de um deploy:
 *
 * ```
 * main.606b9ff9.chunk.js (build anterior) → 200  text/html   7.799 bytes
 * main.82940c48.chunk.js (build atual)    → 200  application/javascript
 * ```
 *
 * O webpack carrega o chunk por `<script>`; o navegador recebe HTML, o script
 * não registra o chunk, e a promessa do `lazy` rejeita com `ChunkLoadError`.
 * Como o projeto **não tinha error boundary nenhum**, o React desmontava a
 * árvore inteira e o que sobrava era a tela branca — sem nada que a pessoa
 * pudesse fazer além de descobrir sozinha o Ctrl+Shift+R.
 *
 * ## Duas reações, porque são dois problemas
 *
 * - **Arquivo que sumiu (deploy novo):** recarrega sozinho. É recuperável, e o
 *   reload traz o `index.html` novo, com os nomes novos.
 * - **Qualquer outro erro:** NÃO recarrega — seria um laço com cara de
 *   piscada. Mostra o que aconteceu e deixa o botão de recarregar com a
 *   pessoa.
 *
 * A trava do reload é `helpers/recarregarUmaVez`, a mesma do socket: uma
 * recarga por aba a cada 30s, valendo para os dois motivos juntos.
 */

/**
 * O erro é de arquivo de tela que não existe mais?
 *
 * A régua é apertada de propósito. Tratar erro genérico como "chunk" faria um
 * defeito de verdade virar recarga — e o usuário veria a tela piscar sem nunca
 * ver a mensagem que explicaria o problema.
 */
export const ehFalhaDeChunk = (erro) => {
  if (!erro) return false;
  if (erro.name === "ChunkLoadError") return true;
  const msg = String(erro.message || "");
  return (
    /Loading chunk .* failed/i.test(msg) ||
    /Loading CSS chunk .* failed/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg)
  );
};

class ChunkErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { erro: null, atualizando: false };
  }

  static getDerivedStateFromError(erro) {
    return { erro, atualizando: ehFalhaDeChunk(erro) };
  }

  componentDidCatch(erro, info) {
    // O console continua recebendo o erro inteiro: a tela conta o que dá para
    // contar, e quem for investigar precisa da pilha.
    console.error("Erro ao desenhar a tela:", erro, info?.componentStack);

    if (ehFalhaDeChunk(erro)) {
      const agendou = recarregarUmaVez(
        "arquivo da tela não existe mais (deploy novo)"
      );
      // Recarga suprimida pela trava: sem isto a tela ficaria dizendo
      // "atualizando" para sempre, e a pessoa não teria o botão.
      if (!agendou) this.setState({ atualizando: false });
    }
  }

  render() {
    const { erro, atualizando } = this.state;
    if (!erro) return this.props.children;

    return (
      <div
        style={{
          minHeight: "60vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          padding: 24,
          textAlign: "center",
        }}
      >
        {atualizando ? (
          <Typography variant="body1">Atualizando o painel…</Typography>
        ) : (
          <>
            <Typography variant="h6">Algo deu errado nesta tela</Typography>
            <Typography variant="body2" color="textSecondary">
              A página não conseguiu ser desenhada. Recarregar costuma
              resolver.
            </Typography>
            {/* A mensagem técnica fica à vista: é ela que a pessoa copia para
                contar o que houve, e sem ela o relato vira "deu erro". */}
            <Typography
              variant="caption"
              color="textSecondary"
              style={{ fontFamily: "monospace", wordBreak: "break-word" }}
            >
              {String(erro.message || erro)}
            </Typography>
            <Button
              variant="contained"
              color="primary"
              onClick={() => window.location.reload()}
            >
              Recarregar a página
            </Button>
          </>
        )}
      </div>
    );
  }
}

export default ChunkErrorBoundary;
