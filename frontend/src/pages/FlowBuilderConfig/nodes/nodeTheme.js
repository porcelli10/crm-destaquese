import { useTheme } from "@material-ui/core/styles";

/**
 * Tons de um bloco do FlowBuilder.
 *
 * Cada tipo de bloco tem um ACENTO próprio — é por ele que o usuário reconhece
 * "isto é uma pergunta", "isto é um intervalo" antes de ler o rótulo. O acento
 * é a única coisa que o bloco escolhe; superfície, fio e tinta vêm daqui.
 *
 * Antes, cada um dos 13 arquivos escrevia as próprias cores em `style` inline.
 * Nove eram cartões quase brancos (`#FEFAFA`, `#F8FCFD`, `#ffffff`...) com
 * título `#232323`: no modo escuro viravam blocos brancos com texto preto no
 * meio de um quadro escuro. Os outros quatro eram `#555` chapado, sem acento
 * nenhum.
 *
 * O modo CLARO continua exatamente como estava — cada bloco passa o próprio
 * `cartaoClaro` e recebe de volta o mesmo valor. O escuro é que é calculado.
 *
 * @param {string} acento     cor de identidade do bloco (hex de 6 dígitos)
 * @param {string} cartaoClaro fundo do cartão no modo claro
 */
export function useTonsDoNo(acento, cartaoClaro) {
	const theme = useTheme();
	const escuro = theme.palette.type === "dark";

	if (!escuro) {
		return {
			escuro: false,
			acento,
			cartao: cartaoClaro,
			borda: `1px solid ${comAlfa(acento, 0.25)}`,
			sombra: "rgba(0, 0, 0, 0.05) 0px 3px 5px",
			titulo: "#232323",
			corpo: "#727272",
			// Bloco interno que lista o conteúdo (mensagem, arquivo, opções).
			chip: "#F6EEEE",
			chipTexto: "#232323",
		};
	}

	/*
	 * No escuro o acento cru quase sempre não serve: `#215E97` dá 1,6:1 contra
	 * o cartão e `#683AC8` dá 1,9:1. Clarear o mesmo matiz até passar em 4,5:1
	 * é a mesma técnica de `helpers/tagTones`, só que na direção oposta — lá o
	 * fundo é claro e o texto escurece.
	 */
	const cartao = mistura(acento, theme.palette.superficie3, 0.18);
	const acentoLegivel = clarearAte(acento, cartao, 4.5);

	return {
		escuro: true,
		acento: acentoLegivel,
		cartao,
		// O cartão separa pouco do quadro (1,6 a 2,0:1) — quem desenha o
		// contorno é o fio no acento, não a diferença de superfície.
		borda: `1px solid ${comAlfa(acentoLegivel, 0.4)}`,
		// Sombra é ausência de luz: no escuro ela não separa nada do fundo.
		sombra: "none",
		titulo: theme.palette.tinta,
		/*
		 * O cinza secundário do sistema (`tintaSuave`, #A2A2B2) é calibrado
		 * contra as superfícies NEUTRAS. Sobre um cartão tingido ele cai para
		 * 3,66:1 no laranja e 3,81:1 no verde — é a mesma cor num fundo mais
		 * claro. Aqui o corpo do texto sobe um degrau: 4,68:1 no pior cartão.
		 */
		corpo: "#BEBECA",
		// O bloco interno é mais ESCURO que o cartão, para ler como recuo — no
		// claro ele é mais escuro pelo mesmo motivo.
		chip: mistura(acento, theme.palette.canvas, 0.12),
		chipTexto: theme.palette.tinta,
	};
}

/** Tons dos blocos que NÃO têm acento (mensagem, imagem, áudio, vídeo). */
export function useTonsNeutros(cartaoClaro) {
	const theme = useTheme();
	const escuro = theme.palette.type === "dark";

	return {
		escuro,
		// `superficie3` e não `superficie2`: contra o quadro, a segunda dá
		// 1,25:1 e o cartão praticamente se dissolve. Esta dá 1,44:1, e o fio
		// completa o contorno.
		cartao: escuro ? theme.palette.superficie3 : cartaoClaro,
		borda: escuro ? `1px solid ${theme.palette.bordaForte}` : "none",
		titulo: escuro ? theme.palette.tinta : "#ededed",
		corpo: escuro ? theme.palette.tintaSuave : "#ededed",
		icone: escuro ? theme.palette.tinta : "#ffff",
	};
}

/*
 * A alça de conexão era `#0000FF` — azul puro, a cor mais berrante do monitor,
 * e a única coisa do sistema que não vinha da paleta. Ela precisa aparecer nos
 * dois modos, então segue a primária do tema.
 */
export function useTomDaAlca() {
	const theme = useTheme();
	return {
		background: theme.palette.primary.main,
		icone: theme.palette.primary.contrastText,
	};
}

/**
 * O mesmo acento, mas para desenhar sobre uma superfície qualquer — é o que o
 * menu de "adicionar bloco" precisa, já que lá os ícones ficam sobre o papel e
 * não sobre o cartão do bloco.
 */
export function acentoSobre(acento, fundo, escuro) {
	return escuro ? clarearAte(acento, fundo, 4.5) : acento;
}

/** Acento de cada tipo de bloco. Um lugar só, para o menu e os nós não brigarem. */
export const ACENTO_POR_TIPO = {
	start: "#3ABA38",
	content: "#EC5858",
	question: "#EC5858",
	menu: "#683AC8",
	random: "#1FBADC",
	interval: "#F7953B",
	ticket: "#215E97",
	typebot: "#215E97",
	openai: "#215E97",
};

// ---------------------------------------------------------------------------

function paraRgb(hex) {
	const h = String(hex).replace("#", "");
	const cheio = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
	return {
		r: parseInt(cheio.slice(0, 2), 16),
		g: parseInt(cheio.slice(2, 4), 16),
		b: parseInt(cheio.slice(4, 6), 16),
	};
}

const paraHex = ({ r, g, b }) =>
	"#" +
	[r, g, b]
		.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0"))
		.join("");

const comAlfa = (hex, a) => {
	const { r, g, b } = paraRgb(hex);
	return `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** `frente` sobre `fundo`, com opacidade — mas resolvido para um hex opaco. */
function mistura(frente, fundo, alfa) {
	const f = paraRgb(frente);
	const t = paraRgb(fundo);
	return paraHex({
		r: t.r + (f.r - t.r) * alfa,
		g: t.g + (f.g - t.g) * alfa,
		b: t.b + (f.b - t.b) * alfa,
	});
}

const canalLinear = (c) => {
	const v = c / 255;
	return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

function luminancia(hex) {
	const { r, g, b } = paraRgb(hex);
	return (
		0.2126 * canalLinear(r) + 0.7152 * canalLinear(g) + 0.0722 * canalLinear(b)
	);
}

function contraste(a, b) {
	const la = luminancia(a);
	const lb = luminancia(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Clareia a cor em laço até atingir o contraste pedido contra o fundo,
 * preservando o matiz — é o branco que entra, não um matiz novo.
 *
 * O laço tem teto: um acento que não chega lá (nenhum chega, na prática)
 * pararia em branco em vez de rodar para sempre.
 */
function clarearAte(hex, fundo, alvo) {
	let atual = hex;
	for (let i = 0; i < 20 && contraste(atual, fundo) < alvo; i += 1) {
		atual = mistura("#FFFFFF", atual, 0.08);
	}
	return atual;
}
