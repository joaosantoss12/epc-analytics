import { useState } from "react";
import { Segmented } from "../components/ui";
import { call, type MatchFull } from "../game/api";
import {
  CupView,
  EuroTabs,
  LeagueTable,
  MatchList,
  Scorers,
} from "../game/Season";
import { EUROS } from "../game/seasonRules";
import { errMsg, useCareer } from "./ctx";

// Temporada da carreira: as mesmas vistas da Temporada do Craques (tabela, taça, Europa, marcadores, jogos), com o
// clube do treinador no lugar do clube do perfil.

type Sub = "lg" | "cup" | "eu" | "goals" | "mine";

export function CareerSeason() {
  const { c, club, watch, toast } = useCareer();
  const s = c.s;
  const euros = EUROS.filter((k) => s[k]);
  const [sub, setSub] = useState<Sub>("lg");
  const open = async (id: number) => {
    try {
      const d = await call<{ match: MatchFull }>("match", { id });
      watch(d.match, true);
    } catch (e) {
      toast(errMsg(e), "err");
    }
  };
  const subs: {
    value: Sub;
    label: string;
    icon: "list" | "trophy" | "globe" | "ball" | "calendar";
  }[] = [
    { value: "lg", label: "Liga", icon: "list" },
    { value: "cup", label: "Taça", icon: "trophy" },
    ...(euros.length
      ? [{ value: "eu" as const, label: "Europa", icon: "globe" as const }]
      : []),
    { value: "goals", label: "Marcadores", icon: "ball" },
    { value: "mine", label: "Os teus jogos", icon: "calendar" },
  ];
  return (
    <div className="space-y-4">
      <div>
        <div className="nums mb-1 flex justify-between text-xs text-sub">
          <span>Temporada {c.num}</span>
          <span>
            {s.day} de {s.cal.length} datas
          </span>
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={s.cal.length}
          aria-valuenow={s.day}
          aria-label="Progresso da temporada"
        >
          <div
            className="h-full rounded-full bg-amber transition-[width] duration-300"
            style={{ width: `${(s.day / s.cal.length) * 100}%` }}
          />
        </div>
      </div>
      <Segmented
        label="Provas da temporada"
        value={sub}
        onChange={setSub}
        options={subs}
      />
      {sub === "lg" && <LeagueTable s={s} club={club} />}
      {sub === "cup" && <CupView s={s} club={club} />}
      {sub === "eu" && euros.length > 0 && (
        <EuroTabs s={s} comps={euros} club={club} />
      )}
      {sub === "goals" && <Scorers s={s} club={club} />}
      {sub === "mine" && <MatchList s={s} club={club} open={open} />}
    </div>
  );
}
