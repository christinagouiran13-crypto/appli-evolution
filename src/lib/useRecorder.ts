import { useRef, useState } from "react";

// Enregistrement d'un vocal. On écoute aussi le niveau du micro pendant
// l'enregistrement : si le téléphone n'a capté aucun son (bug connu de
// certains iPhone après une mise en veille), on prévient au lieu d'envoyer un vocal muet.
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  const started = useRef(0);
  const meter = useRef<{ ac: AudioContext; peak: number; running: boolean } | null>(null);

  const start = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/aac"].find((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    chunks.current = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    // Mesure du niveau du micro (facultatif : si ça échoue, on enregistre quand même)
    meter.current = null;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ac = new AC();
      await ac.resume().catch(() => undefined);
      const an = ac.createAnalyser();
      an.fftSize = 1024;
      ac.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      const m = { ac, peak: 0, running: false };
      meter.current = m;
      const tick = () => {
        if (meter.current !== m) return;
        if (ac.state === "running") m.running = true;
        an.getFloatTimeDomainData(buf);
        let max = 0;
        for (const v of buf) max = Math.max(max, Math.abs(v));
        m.peak = Math.max(m.peak, max);
        setLevel(max);
        window.setTimeout(tick, 100);
      };
      tick();
    } catch { meter.current = null; }
    r.start();
    rec.current = r;
    started.current = Date.now();
    setSeconds(0);
    setRecording(true);
    timer.current = window.setInterval(() => setSeconds(Math.round((Date.now() - started.current) / 1000)), 500);
  };

  // silent : true si le micro n'a rien capté (seulement quand la mesure a vraiment fonctionné)
  const stop = () => new Promise<{ blob: Blob; seconds: number; silent: boolean } | null>((resolve) => {
    const r = rec.current;
    if (timer.current) window.clearInterval(timer.current);
    setRecording(false);
    setLevel(0);
    const m = meter.current;
    meter.current = null;
    const silent = !!m && m.running && m.peak < 0.01;
    m?.ac.close().catch(() => undefined);
    if (!r) return resolve(null);
    r.onstop = () => {
      r.stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks.current, { type: r.mimeType || "audio/mp4" });
      resolve({ blob, seconds: Math.round((Date.now() - started.current) / 1000), silent: silent || blob.size < 1000 });
    };
    r.stop();
    rec.current = null;
  });

  const cancel = async () => { await stop(); };
  return { recording, seconds, level, start, stop, cancel };
}
