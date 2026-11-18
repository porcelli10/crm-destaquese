/**
 * Cor da etiqueta de CONEXÃO (o nome do número) no card da lista de
 * atendimentos e no Painel Ao vivo.
 *
 * Era um verde fixo para todas, e numa empresa com dois números (Ritech:
 * Varejo e Atacado) as duas etiquetas eram idênticas — era preciso ler para
 * saber de qual número veio a conversa.
 *
 * A cor sai do ID da conexão, não do nome: renomear a conexão não troca a cor
 * que a equipe já aprendeu a reconhecer. `id % n` e não um hash: ids vizinhos
 * (as conexões de uma mesma empresa costumam ser criadas em sequência) caem
 * sempre em cores diferentes, enquanto um hash poderia colidir justamente aí.
 *
 * Os matizes são os da roda, bem separados; quem garante o contraste do texto
 * é o `tagTones`, dentro do componente Tag.
 */
const MATIZES = [
  "#2E7D32", // verde (o de antes, para a conexão de id múltiplo de 10)
  "#1565C0", // azul
  "#E65100", // laranja
  "#6A1B9A", // roxo
  "#00838F", // ciano
  "#C62828", // vermelho
  "#AD1457", // rosa
  "#4E342E", // marrom
  "#283593", // índigo
  "#9E9D24", // oliva
];

const corDaConexao = (whatsapp) => {
  const id = Number(whatsapp?.id ?? whatsapp);
  if (!Number.isFinite(id)) return MATIZES[0];
  return MATIZES[Math.abs(Math.trunc(id)) % MATIZES.length];
};

export default corDaConexao;
