import { useEffect, useState } from "react";

/**
 * Aviso de versão nova (igual em todos os apps do Fausto).
 *
 * Cada publicação grava /version.json com a data do build, e o app sabe a própria
 * (__APP_VERSION__). Sempre que o app volta para a tela, a cada 5 minutos e ao
 * abrir, ele confere o version.json direto no servidor (sem cache). Se for outro,
 * aparece uma faixa no topo com o botão grande "Atualizar".
 *
 * Funciona também dentro de outro app (iframe, como o Restaurantes dentro do
 * Viagens) e não depende do service worker para detectar a versão nova.
 */

declare const __APP_VERSION__: string;

const FLAG = "app_atualizou";
const INTERVALO = 5 * 60 * 1000;

async function versaoNoServidor(): Promise<string | null> {
  try {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
    const r = await fetch(`${base}version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as { v?: string };
    return typeof j.v === "string" ? j.v : null;
  } catch {
    return null; // sem internet: tenta de novo depois
  }
}

async function atualizarAgora() {
  try {
    sessionStorage.setItem(FLAG, "1");
  } catch {
    /* ignora */
  }
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.race([
        Promise.all(regs.map((r) => r.update().catch(() => undefined))),
        new Promise((ok) => setTimeout(ok, 3000)),
      ]);
    }
  } catch {
    /* segue para recarregar */
  }
  const url = new URL(window.location.href);
  url.searchParams.set("v", String(Date.now()));
  window.location.replace(url.toString());
}

export function AvisoVersaoNova() {
  const [nova, setNova] = useState(false);
  const [atualizado, setAtualizado] = useState(false);
  const [indo, setIndo] = useState(false);

  useEffect(() => {
    // Depois de atualizar: tira o ?v= da barra e mostra "App atualizado" por uns segundos
    try {
      if (sessionStorage.getItem(FLAG) === "1") {
        sessionStorage.removeItem(FLAG);
        setAtualizado(true);
        window.setTimeout(() => setAtualizado(false), 3500);
      }
      const url = new URL(window.location.href);
      if (url.searchParams.has("v")) {
        url.searchParams.delete("v");
        window.history.replaceState(window.history.state, "", url.toString());
      }
    } catch {
      /* ignora */
    }

    if (typeof __APP_VERSION__ === "undefined" || !__APP_VERSION__) return;
    let vivo = true;
    const conferir = async () => {
      if (document.visibilityState === "hidden") return;
      const v = await versaoNoServidor();
      if (vivo && v && v !== __APP_VERSION__) setNova(true);
    };
    const onVisivel = () => {
      if (document.visibilityState === "visible") void conferir();
    };
    document.addEventListener("visibilitychange", onVisivel);
    window.addEventListener("focus", onVisivel);
    window.addEventListener("online", onVisivel);
    const timer = window.setInterval(() => void conferir(), INTERVALO);
    void conferir();
    return () => {
      vivo = false;
      document.removeEventListener("visibilitychange", onVisivel);
      window.removeEventListener("focus", onVisivel);
      window.removeEventListener("online", onVisivel);
      window.clearInterval(timer);
    };
  }, []);

  if (!nova && !atualizado) return null;

  return (
    <div
      role="status"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 2147483000,
        background: "#0d1a2d",
        color: "#ffffff",
        paddingTop: "calc(env(safe-area-inset-top, 0px) + 10px)",
        paddingBottom: 10,
        paddingLeft: 16,
        paddingRight: 16,
        boxShadow: "0 4px 16px rgba(0,0,0,0.25)",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {atualizado && !nova ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 18, fontWeight: 600, minHeight: 48 }}>
          <span aria-hidden style={{ fontSize: 26 }}>✓</span>
          App atualizado
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span aria-hidden style={{ fontSize: 28, lineHeight: 1 }}>⟳</span>
          <span style={{ flex: 1, fontSize: 18, fontWeight: 600, lineHeight: 1.2 }}>Nova versão</span>
          <button
            type="button"
            onClick={() => {
              setIndo(true);
              void atualizarAgora();
            }}
            disabled={indo}
            style={{
              height: 52,
              padding: "0 22px",
              borderRadius: 16,
              border: "none",
              background: "#ffffff",
              color: "#0d1a2d",
              fontSize: 18,
              fontWeight: 700,
              cursor: "pointer",
              opacity: indo ? 0.6 : 1,
            }}
          >
            {indo ? "Atualizando…" : "Atualizar"}
          </button>
        </div>
      )}
    </div>
  );
}
