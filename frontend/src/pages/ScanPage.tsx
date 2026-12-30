import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link } from "react-router";
import { ApiError, api } from "../api/client";
import type { CardCandidate } from "../api/types";
import { cameraSupported, captureFrame } from "../lib/capture";
import { errorMessage } from "../lib/format";
import { EmptyState, InlineError, PageHeader } from "../components/ui";

type ScanState =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "live" }
  | { kind: "identifying" }
  | { kind: "results"; candidates: CardCandidate[] }
  | { kind: "coming_soon" }
  | { kind: "error"; message: string };

/**
 * Scan screen. Captures a frame from the camera (or a chosen image) and sends it to
 * POST /api/cards/identify. The backend returns 501 in v1, shown as a "coming soon" state.
 */
export function ScanPage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [state, setState] = useState<ScanState>({ kind: "idle" });
  const [preview, setPreview] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const supported = cameraSupported();

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function setPreviewBlob(blob: Blob) {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    setPreview(url);
  }

  useEffect(() => {
    return () => {
      stopCamera();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  async function startCamera() {
    setCameraError(null);
    setState({ kind: "starting" });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setState({ kind: "live" });
    } catch (error) {
      stopCamera();
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      setCameraError(
        denied
          ? "Camera access was blocked. Allow camera access in your browser settings, or upload a photo instead."
          : errorMessage(error, "The camera could not start. Upload a photo instead.")
      );
      setState({ kind: "idle" });
    }
  }

  async function identify(blob: Blob) {
    setState({ kind: "identifying" });
    try {
      const result = await api.cards.identify(blob);
      setState({ kind: "results", candidates: result.candidates });
    } catch (error) {
      if (error instanceof ApiError && error.status === 501) {
        setState({ kind: "coming_soon" });
      } else {
        setState({ kind: "error", message: errorMessage(error, "Scanning failed. Try again.") });
      }
    }
  }

  async function onCapture() {
    if (!videoRef.current) return;
    try {
      const blob = await captureFrame(videoRef.current);
      stopCamera();
      setPreviewBlob(blob);
      await identify(blob);
    } catch (error) {
      setState({ kind: "error", message: errorMessage(error, "Could not capture a frame.") });
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    stopCamera();
    setPreviewBlob(file);
    void identify(file);
  }

  function reset() {
    setState({ kind: "idle" });
    setPreview(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }

  const live = state.kind === "live";

  return (
    <>
      <PageHeader title="Scan a card" lead="Point your camera at a card, then capture. We will look up the name for you." />

      <div className="scan">
        <section className="panel scan__stage" aria-label="Camera">
          {supported ? (
            <div className="scan__viewport">
              <video ref={videoRef} className="scan__video" playsInline muted hidden={!live} aria-label="Camera preview" />
              {!live && preview ? <img className="scan__still" src={preview} alt="Captured card" /> : null}
              {!live && !preview ? (
                <div className="scan__placeholder">
                  <p>Camera is off.</p>
                </div>
              ) : null}
              {live ? <div className="scan__frame" aria-hidden="true" /> : null}
            </div>
          ) : (
            <EmptyState title="Camera not available">
              <p>This browser cannot open a camera. Upload a photo of the card instead.</p>
            </EmptyState>
          )}

          <div className="button-row">
            {!live ? (
              <button type="button" className="btn btn--primary" onClick={() => void startCamera()} disabled={!supported || state.kind === "starting" || state.kind === "identifying"}>
                {state.kind === "starting" ? "Starting camera..." : "Start camera"}
              </button>
            ) : (
              <button type="button" className="btn btn--primary" onClick={() => void onCapture()}>
                Capture
              </button>
            )}
            {live ? (
              <button type="button" className="btn btn--ghost" onClick={() => { stopCamera(); setState({ kind: "idle" }); }}>
                Stop camera
              </button>
            ) : null}
            <label className="btn">
              Upload photo
              <input type="file" accept="image/*" className="visually-hidden" onChange={onFile} />
            </label>
            {state.kind !== "idle" && state.kind !== "live" ? (
              <button type="button" className="btn btn--ghost" onClick={reset}>
                Scan another
              </button>
            ) : null}
          </div>
          <InlineError message={cameraError} />
        </section>

        <section className="panel scan__result" aria-live="polite" aria-label="Scan result">
          {state.kind === "identifying" ? <p className="hint">Looking up the card...</p> : null}
          {state.kind === "coming_soon" ? (
            <EmptyState title="Card scanning is coming soon">
              <p>Your photo was captured, but automatic card recognition is not available yet.</p>
              <p>
                You can still search for cards by name when building a <Link to="/decks/new">new deck</Link>.
              </p>
            </EmptyState>
          ) : null}
          {state.kind === "error" ? <InlineError message={state.message} /> : null}
          {state.kind === "results" ? (
            state.candidates.length === 0 ? (
              <EmptyState title="No matches found">
                <p>Try a clearer photo with the whole card in frame.</p>
              </EmptyState>
            ) : (
              <>
                <h2 className="section-title">Possible matches</h2>
                <ol className="candidate-list">
                  {state.candidates.map((c) => (
                    <li key={c.scryfallId}>
                      <span>{c.name}</span>
                      <span className="hint">{Math.round(c.confidence * 100)}% confident</span>
                    </li>
                  ))}
                </ol>
              </>
            )
          ) : null}
          {state.kind === "idle" || state.kind === "live" || state.kind === "starting" ? (
            <p className="hint">Results appear here after you capture a card.</p>
          ) : null}
        </section>
      </div>
    </>
  );
}
