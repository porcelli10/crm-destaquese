import { ArrowForwardIos, RocketLaunch } from "@mui/icons-material";
import React, { memo } from "react";

import { Handle } from "react-flow-renderer";
import { useTonsDoNo, useTomDaAlca } from "./nodeTheme";

export default memo(({ data, isConnectable }) => {
  const tom = useTonsDoNo("#3ABA38", "#F9FDF9");
  const alca = useTomDaAlca();

  return (
    <div
      style={{
        backgroundColor: tom.cartao,
        padding: "8px",
        borderRadius: "8px",
        boxShadow: tom.sombra,
        border: tom.borda
      }}
    >
      <div
        style={{
          fontSize: "16px",
          flexDirection: "row",
          display: "flex"
        }}
      >
        <RocketLaunch
          sx={{
            width: "16px",
            height: "16px",
            marginRight: "4px",
            marginTop: "4px",
            color: tom.acento
          }}
        />
        <div style={{ color: tom.titulo, fontSize: "16px" }}>
          Inicio do fluxo
        </div>
      </div>
      <div style={{ color: tom.corpo, fontSize: "12px" }}>
        Este bloco marca o inicio do seu fluxo!
      </div>
      <Handle
        type="source"
        position="right"
        id="a"
        style={{
          background: alca.background,
          width: "18px",
          height: "18px",
          top: "70%",
          right: "-11px",
          cursor: 'pointer'
        }}
        isConnectable={isConnectable}
      >
        <ArrowForwardIos
          sx={{
            color: alca.icone,
            width: "10px",
            height: "10px",
            marginLeft: "2.9px",
            marginBottom: "1px",
            pointerEvents: 'none'
          }}
        />
      </Handle>
    </div>
  );
});
