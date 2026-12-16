import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { AppProvider } from "./context/AppContext.tsx";
import "leaflet/dist/leaflet.css";
import { SocketProvider } from "./context/SocketContext.tsx";

export const authService = import.meta.env.VITE_GATEWAY_URL || "http://localhost:5000";
export const restaurantService = import.meta.env.VITE_GATEWAY_URL || "http://localhost:5001";
export const utilsService = import.meta.env.VITE_GATEWAY_URL || "http://localhost:5002";
export const realtimeService = import.meta.env.VITE_GATEWAY_URL || "http://localhost:5004";
export const riderService = import.meta.env.VITE_GATEWAY_URL || "http://localhost:5005";
export const adminService = import.meta.env.VITE_GATEWAY_URL || "http://localhost:5006";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GoogleOAuthProvider clientId="596268404302-kktqpqnl8t8r3fc33rb4clslfj8t3msc.apps.googleusercontent.com">
      <AppProvider>
        <SocketProvider>
          <App />
        </SocketProvider>
      </AppProvider>
    </GoogleOAuthProvider>
  </StrictMode>
);
