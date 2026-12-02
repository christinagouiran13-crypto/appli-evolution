import { NavLink, Outlet } from "react-router-dom";
import logo from "../../components/logo-vert.svg";
import { CoachPushBanner } from "../../components/CoachPushBanner";
import { useMe } from "../../lib/auth";

export default function CoachLayout() {
  const { isHead } = useMe();
  const all = [
    { to: "/coach", label: "Tableau de bord", end: true },
    { to: "/coach/messages", label: "Messages" },
    { to: "/coach/inviter", label: "Inviter une cliente" },
    { to: "/coach/indispensables", label: "Indispensables" },
    { to: "/coach/messages-auto", label: "Messages auto et réponses types" },
    { to: "/coach/equipe", label: "Équipe" },
    { to: "/coach/reglages", label: "Réglages" },
  ];
  // Coach de l'équipe : tableau de bord et fiches seulement
  const links = isHead ? all : [all[0], { to: "/coach/equipe", label: "Mes séances" }, { to: "/", label: "Mon espace cavalière" }, { to: "/coach/profil", label: "Mon profil" }];
  return (
    <div className="coach">
      <CoachPushBanner />
      <nav className="coach-nav" aria-label="Espace coach">
        <div className="coach-nav-inner">
          <img src={logo} alt="Évolution" width={34} height={25} style={{ marginRight: 6 }} />
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? "active" : "")}>{l.label}</NavLink>
          ))}
        </div>
      </nav>
      <main className="coach-main"><Outlet /></main>
    </div>
  );
}
