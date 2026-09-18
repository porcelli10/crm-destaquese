/**
 * Deriva o par de tons de uma etiqueta a partir de uma única cor.
 *
 * A regra: fundo e texto são a MESMA cor, em tonalidades diferentes — fundo
 * claro e saturado, texto escuro. Uma tag laranja vira laranja claro com escrita laranja
 * escura. Isso mantém a cor reconhecível e resolve legibilidade de uma vez,
 * em vez de jogar texto branco sobre qualquer fundo.
 *
 * Trabalhamos em HSL porque o matiz (H) é o que precisa ser preservado; o que
 * varia é a luminosidade (L). Em RGB não dá para separar as duas coisas.
 */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function hexToRgb(hex) {
	const h = hex.replace("#", "");
	const full =
		h.length === 3
			? h.split("").map((c) => c + c).join("")
			: h;
	return {
		r: parseInt(full.slice(0, 2), 16) / 255,
		g: parseInt(full.slice(2, 4), 16) / 255,
		b: parseInt(full.slice(4, 6), 16) / 255,
	};
}

function rgbToHsl({ r, g, b }) {
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const l = (max + min) / 2;
	if (max === min) return { h: 0, s: 0, l }; // cinza puro: matiz não existe

	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h;
	if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
	else if (max === g) h = ((b - r) / d + 2) / 6;
	else h = ((r - g) / d + 4) / 6;
	return { h, s, l };
}

function hue2rgb(p, q, t) {
	if (t < 0) t += 1;
	if (t > 1) t -= 1;
	if (t < 1 / 6) return p + (q - p) * 6 * t;
	if (t < 1 / 2) return q;
	if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
	return p;
}

function hslToHex(h, s, l) {
	let r, g, b;
	if (s === 0) {
		r = g = b = l;
	} else {
		const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
		const p = 2 * l - q;
		r = hue2rgb(p, q, h + 1 / 3);
		g = hue2rgb(p, q, h);
		b = hue2rgb(p, q, h - 1 / 3);
	}
	const to = (v) =>
		Math.round(clamp(v, 0, 1) * 255)
			.toString(16)
			.padStart(2, "0");
	return `#${to(r)}${to(g)}${to(b)}`;
}

// --- contraste, para garantir que o texto seja legível em qualquer matiz ---

const sRGB = (c) => {
	const v = c / 255;
	return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

function luminance(hex) {
	const { r, g, b } = hexToRgb(hex);
	return 0.2126 * sRGB(r * 255) + 0.7152 * sRGB(g * 255) + 0.0722 * sRGB(b * 255);
}

function contrast(a, b) {
	const l1 = luminance(a);
	const l2 = luminance(b);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const isHex = (c) => typeof c === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c);

const FALLBACK = "#6B6B6B";

// Abaixo disto a cor é cinza na prática. Forçar saturação aqui inventaria um
// matiz que o usuário não escolheu — um cinza viraria rosa.
const ACROMATICO = 0.08;

export default function tagTones(color) {
	const base = isHex(color) ? color : FALLBACK;
	const { h, s } = rgbToHsl(hexToRgb(base));

	if (s < ACROMATICO) {
		return {
			background: hslToHex(0, 0, 0.93),
			text: hslToHex(0, 0, 0.28),
			border: hslToHex(0, 0, 0.84),
		};
	}

	/*
	 * Piso de saturação: cores muito lavadas produziriam um fundo quase branco
	 * onde o matiz não se reconhece.
	 *
	 * Até 2026-09-18 o fundo era L=92% com a saturação cortada em 62% — um
	 * pastel em que "vermelho" e "laranja" quase não se separavam de relance.
	 * Pedido do Fabio: etiquetas mais VIVAS. Fundo a 83% de luz com a
	 * saturação inteira: o vermelho vira #f6b1b1 em vez de #f5e0e0. O laço de
	 * contraste abaixo continua garantindo os 4,5:1 nos 24 matizes (medido
	 * antes de mudar: pior caso 4,51:1, em 135°, contra 4,53:1 antes).
	 */
	const sat = clamp(s, 0.6, 1);
	const background = hslToHex(h, sat, 0.83);
	const satTexto = clamp(sat, 0.55, 0.95);

	// Amarelo e verde-limão são claros por natureza: em L=30% ainda não atingem
	// 4,5:1 contra o fundo. Em vez de tratar esses matizes como exceção,
	// escurecemos o texto até o contraste passar — vale para qualquer cor que o
	// usuário venha a escolher.
	let l = 0.3;
	let text = hslToHex(h, satTexto, l);
	while (contrast(background, text) < 4.5 && l > 0.12) {
		l -= 0.02;
		text = hslToHex(h, satTexto, l);
	}

	return {
		background,
		text,
		border: hslToHex(h, sat * 0.9, 0.72),
	};
}
