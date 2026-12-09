import { loadDatabase } from '@sm/data';
import { Game } from '@sm/game';
import { simulateMatch, type Mentality } from '@sm/core';
/** Efeito de cada mentalidade do usuário (mandante, manual) contra a IA. Uso: node packages/game/scripts/mentality.ts */
const db = loadDatabase();
const g = Game.create(db, { clubId: 'corinthians', manager: 'T', seed: 'ment' });
const clubs = db.clubs.filter((c) => c.division === 'A').map((c) => c.id);
const teams = new Map(clubs.map((c) => [c, g.matchTeam(c)]));
for (const m of [-2, -1, 0, 1, 2] as Mentality[]) {
  let n = 0, gf = 0, ga = 0, sf = 0, sa = 0, w = 0, d = 0, poss = 0;
  for (let i = 0; i < 1500; i++) {
    const h = clubs[i % 20]!, a = clubs[(i * 7 + 3) % 20]!; if (h === a) continue;
    const home = { ...teams.get(h)!, tactics: { ...teams.get(h)!.tactics, mentality: m } };
    const tl = simulateMatch({ seed: `m${i}`, home, away: teams.get(a)!, manual: ['home'] });
    n++; gf += tl.score.home; ga += tl.score.away; sf += tl.stats.home.shots; sa += tl.stats.away.shots; poss += tl.stats.home.possession;
    if (tl.score.home > tl.score.away) w++; else if (tl.score.home === tl.score.away) d++;
  }
  const f = (v: number) => (v / n).toFixed(2);
  console.log(`${String(m).padStart(2)}  gols pró ${f(gf)}  contra ${f(ga)}  chutes ${f(sf)}×${f(sa)}  posse ${f(poss)}  V ${(w / n).toFixed(2)} E ${(d / n).toFixed(2)}`);
}
