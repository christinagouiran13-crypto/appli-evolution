// Rend les liens (https://…, www.…, meet.google.com/…) cliquables dans un texte.
const URL_RE = /((?:https?:\/\/|www\.)[^\s<]+|\b(?:[a-z0-9-]+\.)+(?:com|fr|net|org|io|app|be|ch|eu|me|ly|gl|co)\/[^\s<]*)/gi;
const TRAIL = /[.,;:!?)\]}»"'’]+$/;

export function Linkify({ text }: { text: string }) {
  const out: (string | JSX.Element)[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let url = m[0];
    const trail = url.match(TRAIL)?.[0] ?? "";
    if (trail) url = url.slice(0, -trail.length);
    if (!url) continue;
    if (start > last) out.push(text.slice(last, start));
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    out.push(
      <a key={start} href={href} target="_blank" rel="noopener noreferrer"
        style={{ color: "inherit", textDecoration: "underline", wordBreak: "break-all" }}>
        {url}
      </a>,
    );
    last = start + url.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
