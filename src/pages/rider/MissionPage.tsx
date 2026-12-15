import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { signedUrl } from "../../lib/storage";
import type { JuniorMission } from "../../lib/types";
import { BackHeader } from "../../components/BackHeader";
import { MissionSheet } from "../../components/MissionSheet";
import { Icon } from "../../components/Icon";

export default function MissionPage() {
  const { id } = useParams();
  const [m, setM] = useState<JuniorMission | null>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    supabase.from("junior_missions").select("*").order("position").order("created_at").then(({ data }) => {
      const all = (data as JuniorMission[]) ?? [];
      const prog = all.find((x) => x.id === id)?.program ?? "starter90";
      const list = all.filter((x) => (x.program ?? "starter90") === prog);
      const i = list.findIndex((x) => x.id === id);
      setIndex(Math.max(0, i));
      setM(list[i] ?? null);
    });
  }, [id]);
  if (!m) return <div className="loading">Chargement…</div>;
  return (
    <div className="page">
      <div className="no-print"><BackHeader /></div>
      {m.image_url ? (
        <img src={m.image_url} alt={m.title} style={{ width: "100%", maxWidth: 540, borderRadius: 16, alignSelf: "center", boxShadow: "0 2px 12px rgba(0,0,0,.08)" }} />
      ) : <MissionSheet m={m} index={index} />}
      <div className="row wrap no-print">
        {m.image_url
          ? <a className="btn btn-sm" href={m.image_url} download={`mission-${index + 1}.jpg`}><Icon name="share" size={16} />Enregistrer l'image</a>
          : <button className="btn btn-sm" onClick={() => window.print()}><Icon name="share" size={16} />Enregistrer en PDF ou imprimer</button>}
        {m.pdf_path && (
          <button className="btn btn-sm btn-light" onClick={async () => { const u = await signedUrl("resources", m.pdf_path!); if (u) window.open(u, "_blank"); }}>Ouvrir le PDF de Christina</button>
        )}
      </div>
    </div>
  );
}
