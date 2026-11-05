/*
 * CPF/CNPJ na tela da O.S. — a MESMA régua do backend
 * (`helpers/tomadorDaNota.lerDocumento`). Aqui só serve para avisar no campo;
 * quem decide se o documento vai na nota é o servidor.
 */

const soDigitos = (v) => String(v ?? "").replace(/\D/g, "");

export const cpfValido = (valor) => {
  const c = soDigitos(valor);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base) => {
    const soma = base
      .split("")
      .reduce((acc, d, i) => acc + Number(d) * (base.length + 1 - i), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const d1 = dv(c.slice(0, 9));
  const d2 = dv(c.slice(0, 9) + d1);
  return c.endsWith(`${d1}${d2}`);
};

export const cnpjValido = (valor) => {
  const c = soDigitos(valor);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (base, pesos) => {
    const soma = base.split("").reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const d1 = dv(c.slice(0, 12), p1);
  const d2 = dv(c.slice(0, 12) + d1, [6, ...p1]);
  return c.endsWith(`${d1}${d2}`);
};

export const lerDocumento = (valor) => {
  const digitos = soDigitos(valor);
  if (digitos.length === 11) return { tipo: "cpf", valido: cpfValido(digitos) };
  if (digitos.length === 14) return { tipo: "cnpj", valido: cnpjValido(digitos) };
  return { tipo: null, valido: false };
};
