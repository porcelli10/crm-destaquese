import React, { useState } from "react";

import Box from "@material-ui/core/Box";
import Tab from "@material-ui/core/Tab";
import Tabs from "@material-ui/core/Tabs";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import ChargeRuleManager from "./ChargeRuleManager";
import EmailIntegrationCard from "./EmailIntegrationCard";
import BirthdayGreetingCard from "./BirthdayGreetingCard";

const useStyles = makeStyles((theme) => ({
  abas: {
    borderBottom: `1px solid ${theme.palette.borda}`,
    marginBottom: theme.spacing(3),
  },
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
}));

/**
 * Tudo que o CRM manda sozinho para o cliente, numa aba só.
 *
 * ## Por que uma aba e não três
 *
 * A régua, a conta de e-mail e o aniversário nasceram como três abas na barra
 * de Configurações (2026-08-31), e isso estava errado por dois motivos: a barra
 * já é longa e rolável, e as três coisas se configuram **na mesma sessão de
 * trabalho** — quem vai ligar a cobrança automática precisa conectar o e-mail
 * junto, senão liga um canal que não existe.
 *
 * A navegação interna mantém cada assunto na própria tela: empilhar os três em
 * rolagem daria uma página onde ninguém acha o interruptor que veio procurar.
 *
 * ## O aniversário não é cobrança, e está aqui de propósito
 *
 * Ele não cobra ninguém — mas divide **todo** o resto com a cobrança: os mesmos
 * canais, a mesma conta de e-mail, a mesma janela de 24h do WhatsApp e o mesmo
 * despacho (`enviarPelosCanais`). Numa aba própria, a loja configuraria o
 * e-mail duas vezes procurando por que a felicitação não sai.
 */
const CobrancasTab = () => {
  const classes = useStyles();
  const [aba, setAba] = useState("regua");

  return (
    <Box>
      <Tabs
        value={aba}
        onChange={(_, v) => setAba(v)}
        indicatorColor="primary"
        textColor="primary"
        className={classes.abas}
      >
        <Tab label="Régua de cobrança" value="regua" />
        <Tab label="Conta de e-mail" value="email" />
        <Tab label="Aniversário" value="aniversario" />
      </Tabs>

      {aba === "regua" && <ChargeRuleManager />}

      {aba === "email" && (
        <>
          <Typography className={classes.legenda}>
            Esta conta serve à cobrança <strong>e</strong> à mensagem de
            aniversário — as duas saem pelo mesmo e-mail.
          </Typography>
          <EmailIntegrationCard />
        </>
      )}

      {aba === "aniversario" && <BirthdayGreetingCard />}
    </Box>
  );
};

export default CobrancasTab;
