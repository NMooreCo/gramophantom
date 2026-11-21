import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ShopFloor } from "./screens/ShopFloor/ShopFloor.js";

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <ShopFloor />
    </StrictMode>,
  );
}
