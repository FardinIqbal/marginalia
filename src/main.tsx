import "@fontsource/eb-garamond/400.css"
import "@fontsource/eb-garamond/600.css"
import "@fontsource/courier-prime/400.css"
import "@fontsource/courier-prime/700.css"
import "@fontsource/archivo/500.css"
import "@fontsource/archivo/700.css"
import "./index.css"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
