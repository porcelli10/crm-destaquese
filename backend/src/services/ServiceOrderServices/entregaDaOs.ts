/**
 * Entrega da O.S. ao cliente e fotos do reparo (2026-11-30, documento da Rapha
 * Tech, A11/A11b/A12). Só regras puras — quem grava é o serviço.
 *
 * ## Entrega conferida
 *
 * No balcão a atendente confere o aparelho, a O.S. e os acessórios antes de o
 * cliente levar ("evitar entregar câmera errada ou faltando acessório"). Com a
 * opção `exigirConferenciaNaEntrega`, a entrega só é registrada com TODOS os
 * acessórios marcados e com uma SEGUNDA pessoa (diferente de quem está
 * registrando) como conferente. Sem a opção, o checklist e o conferente são
 * registrados se vierem, mas não travam.
 */

/** Os acessórios da O.S. como lista: "BATERIA, ALÇA e tampa" → 3 itens. */
export const acessoriosDaOs = (texto: string | null | undefined): string[] => {
  const vistos = new Set<string>();
  return String(texto || "")
    .split(/[,;\n/+]|\s+e\s+/i)
    .map(p => p.trim().replace(/\.$/, ""))
    .filter(p => {
      const chave = p.toLowerCase();
      // "sem", "nenhum", "-" não são acessórios: o balcão escreve isso quando o
      // cliente não deixou nada.
      if (!p || /^(sem( acess[oó]rios?)?|nenhum|nada|-+|n\/?a)$/i.test(p) || vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
};

export const STATUS_QUE_PERMITEM_ENTREGA = ["concluido", "garantia", "reprovado", "sem_reparo"];

export interface PedidoDeEntrega {
  status: string;
  jaRetirado: boolean;
  acessorios: string[];
  marcados: string[];
  conferidoPorId?: number | null;
  usuarioId?: number | null;
  conferenteDaEmpresa: boolean;
  exigirConferencia: boolean;
}

/** O que impede registrar a entrega (vazio = pode). */
export const problemasDaEntrega = (p: PedidoDeEntrega): string[] => {
  const problemas: string[] = [];
  if (!STATUS_QUE_PERMITEM_ENTREGA.includes(p.status)) {
    problemas.push("A O.S. ainda não está pronta (conclua, reprove ou marque sem reparo antes de entregar).");
  }
  if (p.jaRetirado) problemas.push("Esta O.S. já foi entregue ao cliente.");
  if (p.conferidoPorId && !p.conferenteDaEmpresa) problemas.push("O conferente não é um usuário desta empresa.");
  if (p.exigirConferencia) {
    const marcados = new Set(p.marcados.map(m => m.toLowerCase()));
    const faltam = p.acessorios.filter(a => !marcados.has(a.toLowerCase()));
    if (faltam.length) problemas.push(`Confira todos os acessórios antes de entregar. Falta: ${faltam.join(", ")}.`);
    if (!p.conferidoPorId) problemas.push("Escolha quem fez a segunda conferência.");
    else if (p.usuarioId && Number(p.conferidoPorId) === Number(p.usuarioId)) {
      problemas.push("A segunda conferência tem de ser feita por OUTRA pessoa.");
    }
  }
  return problemas;
};

export interface FotoDoReparo {
  arquivo: string;
  status: string;
  em: string;
  enviada?: boolean;
}

/** Lê o JSON das fotos do reparo; lixo vira lista vazia, item sem arquivo some. */
export const lerFotosDoReparo = (bruto: unknown): FotoDoReparo[] => {
  let lista: any[] = [];
  try {
    lista = typeof bruto === "string" ? JSON.parse(bruto) : Array.isArray(bruto) ? bruto : [];
  } catch {
    lista = [];
  }
  if (!Array.isArray(lista)) return [];
  return lista
    .filter(f => f && typeof f.arquivo === "string" && f.arquivo.trim() && !/[\\/]|\.\./.test(f.arquivo))
    .slice(0, 30)
    .map(f => ({
      arquivo: f.arquivo.trim(),
      status: typeof f.status === "string" ? f.status : "",
      em: typeof f.em === "string" && !Number.isNaN(Date.parse(f.em)) ? f.em : new Date().toISOString(),
      enviada: f.enviada === true
    }));
};

/**
 * Junta o que veio da tela com o que estava gravado, sem deixar a tela
 * "desenviar" uma foto: `enviada` vale o que estava no banco para o mesmo
 * arquivo (só o aviso marca como enviada).
 */
export const mesclarFotosDoReparo = (gravadas: FotoDoReparo[], daTela: FotoDoReparo[]): FotoDoReparo[] => {
  const enviadas = new Set(gravadas.filter(f => f.enviada).map(f => f.arquivo));
  return daTela.map(f => ({ ...f, enviada: enviadas.has(f.arquivo) }));
};

/** Fotos ainda não mandadas ao cliente, na ordem em que foram tiradas. */
export const fotosPendentes = (fotos: FotoDoReparo[]): FotoDoReparo[] =>
  fotos.filter(f => !f.enviada).sort((a, b) => Date.parse(a.em) - Date.parse(b.em));
