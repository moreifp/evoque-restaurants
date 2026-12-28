import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Camera, Check, ChevronLeft, ChevronRight, Images, Loader2, Sparkles, WifiOff, X, Zap, ZapOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n/i18n";
import { CATEGORIES } from "@/components/add/categories";
import type { PhotoCategory } from "@/lib/draftStore";

export interface CameraShot {
  id: string;
  category: PhotoCategory;
  thumbSrc: string | null;
  /** Leitura da IA (cardápio, recibo, vinho): estado, para mostrar na própria câmera. */
  aiStatus?: "queued" | "running" | "done" | "error";
}

interface QuickCameraProps {
  open: boolean;
  category: PhotoCategory;
  onCategoryChange: (c: PhotoCategory) => void;
  /** Fotos já no rascunho; a faixa mostra só as tiradas nesta sessão da câmera. */
  shots: CameraShot[];
  /** Guarda o original (e a miniatura, se houver). Devolve o id da foto. */
  onCapture: (args: {
    blob: Blob;
    thumb: Blob | null;
    category: PhotoCategory;
    source: "camera" | "gallery";
    name?: string;
  }) => Promise<string | null>;
  onDiscard: (id: string) => void;
  onClose: () => void;
  /** Resultado da leitura (tradução, itens do recibo) para abrir sem sair da câmera. */
  renderResult?: (id: string) => ReactNode;
  /** Foto em tamanho real (URL temporária) para o ✓ verde da miniatura; sem ela, usa a miniatura. */
  loadPhoto?: (id: string) => Promise<string | null>;
}

const ZOOMS = [1, 2, 3] as const;

const THUMB_SIDE = 320;

function canvasToBlob(c: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => c.toBlob((b) => resolve(b), "image/jpeg", quality));
}

/** Câmera do app em tela cheia: cada toque no obturador vira um ORIGINAL (JPEG 0.92). */
export function QuickCamera({ open, category, onCategoryChange, shots, onCapture, onDiscard, onClose, renderResult, loadPhoto }: QuickCameraProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const fallbackRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"starting" | "live" | "fallback">("starting");
  const [flash, setFlash] = useState(false);
  const [busy, setBusy] = useState(0);
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  // Zoom (recorte do quadro: 1×, 2×, 3×; 0,5× = lente ultra-angular, se o aparelho tiver)
  // e flash (luz contínua, só onde o aparelho deixa)
  const [zoom, setZoomState] = useState<number>(1);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const [wideId, setWideId] = useState<string | null>(null);
  const wideIdRef = useRef<string | null>(null);
  wideIdRef.current = wideId;
  const [torchOk, setTorchOk] = useState(false);
  const [torch, setTorch] = useState(false);
  // Resultado da leitura aberto por cima da câmera
  const [viewing, setViewing] = useState<string | null>(null);
  // Foto aberta pelo ✓ verde da miniatura
  const [photoView, setPhotoView] = useState<{ id: string; src: string | null; temp: boolean } | null>(null);
  const categoryRef = useRef(category);
  categoryRef.current = category;

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setTorch(false);
    setTorchOk(false);
  }, []);

  const start = useCallback(async () => {
    stop();
    setMode("starting");
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia || (typeof window !== "undefined" && window.isSecureContext === false)) {
      setMode("fallback");
      return;
    }
    // Num iframe sem allow="camera" o pedido falha: vai direto para o plano B.
    try {
      const fp = (document as unknown as { featurePolicy?: { allowsFeature: (f: string) => boolean } }).featurePolicy;
      if (fp && !fp.allowsFeature("camera")) {
        setMode("fallback");
        return;
      }
    } catch {
      /* sem featurePolicy */
    }
    // 0,5×: abre a lente ultra-angular pelo id; nos outros, a câmera traseira de sempre
    const wide = zoomRef.current < 1 ? wideIdRef.current : null;
    const ideal: MediaStreamConstraints = {
      video: wide
        ? { deviceId: { exact: wide }, width: { ideal: 4032 }, height: { ideal: 3024 } }
        : { facingMode: { ideal: "environment" }, width: { ideal: 4032 }, height: { ideal: 3024 } },
      audio: false,
    };
    let stream: MediaStream | null = null;
    try {
      stream = await md.getUserMedia(ideal);
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
        try {
          stream = await md.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        } catch {
          stream = null;
        }
      }
    }
    if (!stream && wide) {
      // A ultra-angular não abriu: volta para 1× na câmera de sempre
      setWideId(null);
      wideIdRef.current = null;
      zoomRef.current = 1;
      setZoomState(1);
      try {
        stream = await md.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch {
        stream = null;
      }
    }
    if (!stream) {
      setMode("fallback");
      return;
    }
    streamRef.current = stream;
    // Com a câmera liberada o aparelho informa as lentes: procura a ultra-angular traseira
    if (!wide && !wideIdRef.current) {
      try {
        const list = await md.enumerateDevices();
        const u = list.find((d) => d.kind === "videoinput" && /ultra/i.test(d.label) && !/front|frontal|selfie/i.test(d.label));
        if (u?.deviceId) setWideId(u.deviceId);
      } catch {
        /* sem lista de lentes: fica sem o 0,5× */
      }
    }
    try {
      const caps = stream.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
      setTorchOk(!!caps?.torch);
    } catch {
      setTorchOk(false);
    }
    const v = videoRef.current;
    if (v) {
      v.srcObject = stream;
      try {
        await v.play();
      } catch {
        /* autoPlay cuida */
      }
    }
    setMode("live");
  }, [stop]);

  // Abre/fecha
  useEffect(() => {
    if (!open) {
      stop();
      return;
    }
    setSessionIds([]);
    zoomRef.current = 1;
    setZoomState(1);
    setViewing(null);
    setPhotoView(null);
    void start();
    return () => stop();
  }, [open, start, stop]);

  // iPhone encerra a câmera ao ir para segundo plano: religa ao voltar.
  useEffect(() => {
    if (!open) return;
    const onVis = () => {
      if (document.visibilityState !== "visible" || mode === "fallback") return;
      const live = streamRef.current?.getVideoTracks().some((tr) => tr.readyState === "live");
      if (!live) void start();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [open, mode, start]);

  // Tela cheia sem rolar a página por trás
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  /** Troca o zoom; entrar ou sair do 0,5× troca de lente (religa a câmera, ~1 s). */
  const setZoom = (z: number) => {
    const trocaLente = z < 1 !== zoomRef.current < 1;
    zoomRef.current = z;
    setZoomState(z);
    if (trocaLente) void start();
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch (e) {
      console.warn("[QuickCamera] flash", e);
      setTorch(false);
      setTorchOk(false);
    }
  };

  const addId = (id: string | null) => {
    if (id) setSessionIds((prev) => [...prev, id]);
  };

  const shoot = async () => {
    const v = videoRef.current;
    if (!v || mode !== "live" || !v.videoWidth || !v.videoHeight) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 140);
    // Com zoom, a foto é o recorte central do quadro (o mesmo que o visor mostra ampliado)
    const z = Math.max(1, zoomRef.current);
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const w = Math.max(1, Math.round(vw / z));
    const h = Math.max(1, Math.round(vh / z));
    const cat = categoryRef.current;
    const full = document.createElement("canvas");
    full.width = w;
    full.height = h;
    const ctx = full.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, Math.round((vw - w) / 2), Math.round((vh - h) / 2), w, h, 0, 0, w, h);
    setBusy((n) => n + 1);
    try {
      const blob = await canvasToBlob(full, 0.92);
      const scale = Math.min(1, THUMB_SIDE / Math.max(w, h));
      const small = document.createElement("canvas");
      small.width = Math.max(1, Math.round(w * scale));
      small.height = Math.max(1, Math.round(h * scale));
      small.getContext("2d")?.drawImage(full, 0, 0, small.width, small.height);
      const thumb = await canvasToBlob(small, 0.7);
      small.width = small.height = 0;
      if (blob) addId(await onCapture({ blob, thumb, category: cat, source: "camera" }));
    } finally {
      // Libera a memória do quadro grande (iPhone é sensível a canvas grandes).
      full.width = full.height = 0;
      setBusy((n) => n - 1);
    }
  };

  const onFiles = async (list: FileList | null, source: "camera" | "gallery") => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
    if (!files.length) return;
    const cat = categoryRef.current;
    setBusy((n) => n + 1);
    try {
      for (const f of files) {
        addId(await onCapture({ blob: f, thumb: null, category: cat, source, name: f.name }));
      }
    } finally {
      setBusy((n) => n - 1);
    }
  };

  const close = () => {
    stop();
    onClose();
  };

  if (!open) return null;

  const strip = shots.filter((s) => sessionIds.includes(s.id));
  // Última foto desta sessão com leitura da IA: o aviso no visor fala dela
  const lastAi = [...strip].reverse().find((s) => s.aiStatus);
  const aiLabel = (s: CameraShot, done: boolean) => {
    if (s.category === "receipt") return t(done ? "quickAdd.receiptDone" : "quickAdd.receiptReading");
    if (s.category === "menu") return t(done ? "quickAdd.menuDone" : "quickAdd.menuReading");
    return t(done ? "quickAdd.wineDone" : "quickAdd.wineReading");
  };

  const openPhoto = async (s: CameraShot) => {
    setPhotoView({ id: s.id, src: s.thumbSrc, temp: false });
    if (!loadPhoto) return;
    const big = await loadPhoto(s.id).catch(() => null);
    if (!big) return;
    setPhotoView((cur) => (cur && cur.id === s.id ? { id: s.id, src: big, temp: true } : (URL.revokeObjectURL(big), cur)));
  };
  const closePhoto = () => {
    setPhotoView((cur) => {
      if (cur?.temp && cur.src) URL.revokeObjectURL(cur.src);
      return null;
    });
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      role="dialog"
      aria-modal="true"
    >
      {/* Categorias */}
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={close}
          aria-label={t("quickAdd.close")}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/15"
        >
          <X className="h-7 w-7" />
        </button>
        <div className="flex flex-1 gap-2 overflow-x-auto no-scrollbar">
          {CATEGORIES.map((c) => {
            const Icon = c.icon;
            const active = c.key === category;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => onCategoryChange(c.key)}
                className={cn(
                  "flex h-12 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold",
                  active ? "bg-white text-[#0d1a2d]" : "bg-white/15 text-white",
                )}
                aria-pressed={active}
              >
                <Icon className="h-5 w-5" />
                {t(c.labelKey)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Visor */}
      <div className="relative flex-1 overflow-hidden">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={cn("h-full w-full object-cover transition-transform duration-150", mode !== "live" && "hidden")}
          style={{ transform: `scale(${Math.max(1, zoom)})` }}
        />
        {mode === "starting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/80">
            <Loader2 className="h-10 w-10 animate-spin" />
            <p className="text-lg">{t("quickAdd.cameraStarting")}</p>
          </div>
        )}
        {mode === "fallback" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 px-8 text-center">
            <p className="text-lg text-white/90">{t("quickAdd.cameraFallback")}</p>
            <button
              type="button"
              onClick={() => fallbackRef.current?.click()}
              className="flex h-24 w-24 items-center justify-center rounded-full bg-white text-[#0d1a2d]"
              aria-label={t("quickAdd.takePhoto")}
            >
              <Camera className="h-12 w-12" />
            </button>
            <span className="text-base font-semibold">{t("quickAdd.takePhoto")}</span>
            <button
              type="button"
              onClick={() => galleryRef.current?.click()}
              className="flex h-14 items-center gap-3 rounded-2xl border-2 border-white/70 bg-white/20 px-6 text-lg font-bold"
            >
              <Images className="h-7 w-7" />
              {t("quickAdd.gallery")}
            </button>
          </div>
        )}
        {flash && <div className="pointer-events-none absolute inset-0 bg-white/80" />}

        {/* Leitura da IA, sem sair da câmera */}
        {lastAi && (
          <div className="absolute inset-x-3 top-3 flex justify-center">
            {lastAi.aiStatus === "done" ? (
              <button
                type="button"
                onClick={() => setViewing(lastAi.id)}
                className="flex h-14 max-w-full items-center gap-2 rounded-2xl bg-white px-4 text-lg font-bold text-[#0d1a2d] shadow-lg active:scale-95"
              >
                <Check className="h-7 w-7 shrink-0 text-green-600" />
                <span className="truncate">{aiLabel(lastAi, true)}</span>
                <ChevronRight className="h-7 w-7 shrink-0" />
              </button>
            ) : (
              <p className="flex h-12 max-w-full items-center gap-2 rounded-2xl bg-black/65 px-4 text-base font-semibold">
                {lastAi.aiStatus === "running" ? (
                  <Loader2 className="h-6 w-6 shrink-0 animate-spin" />
                ) : (
                  <WifiOff className="h-6 w-6 shrink-0" />
                )}
                <span className="truncate">
                  {lastAi.aiStatus === "running"
                    ? aiLabel(lastAi, false)
                    : t(lastAi.aiStatus === "error" ? "quickAdd.aiError" : "quickAdd.queued")}
                </span>
              </p>
            )}
          </div>
        )}

        {/* Zoom e flash */}
        {mode === "live" && (
          <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-3">
            <div className="flex items-center gap-1 rounded-full bg-black/55 p-1">
              {(wideId ? [0.5, ...ZOOMS] : [...ZOOMS]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  aria-pressed={zoom === z}
                  aria-label={`Zoom ${z}×`}
                  className={cn(
                    "flex h-12 w-12 items-center justify-center rounded-full text-base font-bold",
                    zoom === z ? "bg-white text-[#0d1a2d]" : "text-white",
                  )}
                >
                  {z === 0.5 ? "0,5" : z}×
                </button>
              ))}
            </div>
            {torchOk && (
              <button
                type="button"
                onClick={() => void toggleTorch()}
                aria-pressed={torch}
                aria-label={t("quickAdd.flash")}
                className={cn(
                  "flex h-14 w-14 items-center justify-center rounded-full",
                  torch ? "bg-yellow-300 text-[#0d1a2d]" : "bg-black/55 text-white",
                )}
              >
                {torch ? <Zap className="h-7 w-7" /> : <ZapOff className="h-7 w-7" />}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Faixa de fotos desta sessão */}
      <div className="flex h-20 items-center gap-4 overflow-x-auto px-4 no-scrollbar">
        {strip.length > 0 && (
          <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-sm font-bold">{strip.length}</span>
        )}
        {strip.map((s) => (
          <div key={s.id} className="relative h-16 w-16 shrink-0">
            <button
              type="button"
              disabled={s.aiStatus !== "done" || !renderResult}
              onClick={() => setViewing(s.id)}
              className="relative block h-16 w-16"
              aria-label={s.aiStatus === "done" ? aiLabel(s, true) : undefined}
            >
              {s.thumbSrc ? (
                <img src={s.thumbSrc} alt="" className="h-16 w-16 rounded-lg object-cover" />
              ) : (
                <div className="h-16 w-16 rounded-lg bg-white/20" />
              )}
              {s.aiStatus === "running" && (
                <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/45">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </span>
              )}
              {s.aiStatus === "done" && (
                <span className="absolute bottom-0.5 left-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-blue-600">
                  <Sparkles className="h-4 w-4" />
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void openPhoto(s)}
              aria-label={t("quickAdd.viewPhoto")}
              className="absolute -left-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-green-600 text-white shadow"
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionIds((prev) => prev.filter((x) => x !== s.id));
                onDiscard(s.id);
              }}
              aria-label={t("quickAdd.remove")}
              className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
        {busy > 0 && <Loader2 className="h-6 w-6 shrink-0 animate-spin text-white/70" />}
      </div>

      {/* Controles */}
      <div className="flex items-center justify-between px-4 pb-4 pt-1">
        <button
          type="button"
          onClick={() => galleryRef.current?.click()}
          className="flex h-16 w-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-white/70 bg-white/20 text-sm font-bold"
        >
          <Images className="h-7 w-7" />
          {t("quickAdd.gallery")}
        </button>

        <button
          type="button"
          onClick={mode === "fallback" ? () => fallbackRef.current?.click() : shoot}
          disabled={mode === "starting"}
          aria-label={t("quickAdd.takePhoto")}
          className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white disabled:opacity-40"
        >
          <span className="h-16 w-16 rounded-full bg-white transition-transform active:scale-90" />
        </button>

        <button
          type="button"
          onClick={close}
          className="flex h-16 w-24 flex-col items-center justify-center gap-1 rounded-2xl bg-white text-sm font-bold text-[#0d1a2d]"
        >
          <ChevronLeft className="h-7 w-7" />
          {t("quickAdd.cameraBack")}
        </button>
      </div>

      {/* Tradução / recibo por cima da câmera (a câmera continua ligada) */}
      {viewing && renderResult && (
        <div
          className="absolute inset-0 z-10 flex flex-col bg-background text-foreground"
          style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="flex-1 overflow-y-auto p-4">{renderResult(viewing)}</div>
          <div className="p-4 pt-2">
            <button
              type="button"
              onClick={() => setViewing(null)}
              className="flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-[#0d1a2d] text-xl font-bold text-white active:scale-95"
            >
              <Camera className="h-8 w-8" />
              {t("quickAdd.backToCamera")}
            </button>
          </div>
        </div>
      )}

      {/* Foto em tela cheia (✓ verde da miniatura) */}
      {photoView && (
        <div
          className="absolute inset-0 z-20 flex flex-col bg-black"
          style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
          onClick={closePhoto}
        >
          <div className="flex flex-1 items-center justify-center overflow-hidden p-2">
            {photoView.src ? (
              <img src={photoView.src} alt="" className="max-h-full max-w-full object-contain" />
            ) : (
              <Loader2 className="h-10 w-10 animate-spin text-white/70" />
            )}
          </div>
          <div className="p-4 pt-2">
            <button
              type="button"
              onClick={closePhoto}
              className="flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-white text-xl font-bold text-[#0d1a2d] active:scale-95"
            >
              <Camera className="h-8 w-8" />
              {t("quickAdd.backToCamera")}
            </button>
          </div>
        </div>
      )}

      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void onFiles(e.target.files, "gallery");
          e.target.value = "";
        }}
      />
      <input
        ref={fallbackRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void onFiles(e.target.files, "camera");
          e.target.value = "";
        }}
      />
    </div>,
    document.body,
  );
}
