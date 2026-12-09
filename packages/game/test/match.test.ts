/**
 * Motor de partida: determinismo, mudanças ao vivo, regras e calibração.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SUBS, aiMentality, aiReaction, positionsAt, simulateMatch, type MatchInput, type Mentality } from '@sm/core';
import { loadDatabase } from '@sm/data';
import { Game } from '../src/index.ts';

const db = loadDatabase();
const g = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'motor' });
const clubs = db.clubs.filter((c) => c.division === 'A').map((c) => c.id);
const input = (seed: string, h = 'corinthians', a = 'palmeiras'): MatchInput => ({ seed, home: g.matchTeam(h), away: g.matchTeam(a), manual: ['home'] });

describe('motor de partida', () => {
  test('determinístico: mesma seed e entradas = mesma partida', () => {
    assert.deepEqual(simulateMatch(input('x')), simulateMatch(input('x')));
    assert.notDeepEqual(simulateMatch(input('x')).events, simulateMatch(input('y')).events);
  });

  test('placar e estatísticas derivados dos eventos (B9)', () => {
    const tl = simulateMatch(input('stats'));
    for (const s of ['home', 'away'] as const) {
      const goals = tl.events.filter((e) => e.type === 'goal' && e.side === s).length;
      assert.equal(tl.score[s], goals);
      assert.equal(tl.stats[s].goals, goals);
      assert.ok(tl.stats[s].onTarget >= goals && tl.stats[s].shots >= tl.stats[s].onTarget);
    }
    assert.equal(tl.stats.home.possession + tl.stats.away.possession, 100);
    for (let i = 1; i < tl.events.length; i++) assert.ok(tl.events[i]!.t >= tl.events[i - 1]!.t, 'tempo crescente');
  });

  test('mudança ao vivo: tudo antes do minuto é idêntico; substituição respeita o limite', () => {
    const inp = input('ao-vivo');
    const base = simulateMatch(inp);
    const out = inp.home.xi[9]!.id;
    const inn = inp.home.bench[0]!.id;
    const changed = simulateMatch(inp, [{ minute: 60, side: 'home', type: 'sub', out, in: inn }]);
    const before = (tl: typeof base) => tl.events.filter((e) => e.t < tl.secondHalfStart + 15 * 60 - 1);
    assert.deepEqual(before(changed), before(base));
    assert.ok(changed.events.some((e) => e.type === 'sub' && e.player === inn && e.other === out));
    const many = inp.home.bench.slice(0, 7).map((b, i) => ({ minute: 50 + i, side: 'home' as const, type: 'sub' as const, out: inp.home.xi[i + 1]!.id, in: b.id }));
    const tl = simulateMatch(inp, many);
    const subs = tl.events.filter((e) => e.type === 'sub' && e.side === 'home');
    assert.ok(subs.length <= MAX_SUBS);
    assert.ok(new Set(subs.map((e) => Math.floor(e.t / 60))).size <= 3, 'até 3 janelas');
  });

  test('visualizador: 22 jogadores dentro do campo e bola seguindo os eventos', () => {
    const inp = input('viewer');
    const tl = simulateMatch(inp);
    for (const t of [0, 600, 2800, 4000, tl.duration - 1]) {
      const pos = positionsAt(inp, tl, t);
      assert.ok(pos.players.length >= 20);
      for (const p of [...pos.players, pos.ball]) assert.ok(p.x >= 0 && p.x <= 105 && p.y >= 0 && p.y <= 68, JSON.stringify(p));
    }
  });

  test('calibração: 400 jogos da Série A dentro das faixas de ligas reais', () => {
    let goals = 0, home = 0, draw = 0, shots = 0, onT = 0;
    const n = 400;
    const teams = new Map(clubs.map((c) => [c, g.matchTeam(c)]));
    for (let i = 0; i < n; i++) {
      const tl = simulateMatch({ seed: `cal${i}`, home: teams.get(clubs[i % 20]!)!, away: teams.get(clubs[(i * 7 + 3) % 20]!)! });
      goals += tl.score.home + tl.score.away;
      if (tl.score.home > tl.score.away) home++;
      else if (tl.score.home === tl.score.away) draw++;
      shots += tl.stats.home.shots + tl.stats.away.shots;
      onT += tl.stats.home.onTarget + tl.stats.away.onTarget;
    }
    const r = { goals: goals / n, home: home / n, draw: draw / n, shots: shots / n, conv: goals / shots, onT: onT / shots };
    assert.ok(r.goals > 2.2 && r.goals < 2.9, JSON.stringify(r));
    assert.ok(r.home > 0.38 && r.home < 0.5, JSON.stringify(r));
    assert.ok(r.draw > 0.2 && r.draw < 0.31, JSON.stringify(r));
    assert.ok(r.shots > 20 && r.shots < 28, JSON.stringify(r));
    assert.ok(r.conv > 0.08 && r.conv < 0.13, JSON.stringify(r));
    assert.ok(r.onT > 0.3 && r.onT < 0.45, JSON.stringify(r));
  });

  test('modelo rápido (jogos da IA) com a mesma distribuição do motor completo', () => {
    const h = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'rapido' });
    h.advance('2026-12-31');
    const fx = Object.values(h.state.calendar.fixtures).filter((f) => f.result && /^br[AB]@/.test(f.competitionId));
    const goals = fx.reduce((t, f) => t + f.result!.home + f.result!.away, 0) / fx.length;
    const home = fx.filter((f) => f.result!.home > f.result!.away).length / fx.length;
    const draw = fx.filter((f) => f.result!.home === f.result!.away).length / fx.length;
    assert.ok(goals > 2.2 && goals < 2.8 && home > 0.38 && home < 0.52 && draw > 0.2 && draw < 0.31, JSON.stringify({ goals, home, draw }));
  });

  test('jogo do usuário simulado pelo motor fica registrado no calendário', () => {
    const h = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'registro' });
    const { pausedAt } = h.advance('2026-03-01', { stopAtUserMatch: true });
    assert.ok(pausedAt);
    const { timeline } = h.finishUserMatch(pausedAt);
    const f = h.state.calendar.fixtures[pausedAt]!;
    assert.deepEqual([f.result!.home, f.result!.away], [timeline.score.home, timeline.score.away]);
  });
});

describe('mentalidade', () => {
  const teams = new Map(clubs.map((c) => [c, g.matchTeam(c)]));
  /** Usuário (mandante, manual) com a mentalidade `m` contra a IA, em `n` jogos. */
  const sweep = (m: Mentality, n = 300) => {
    let gf = 0, ga = 0, sf = 0, sa = 0;
    for (let i = 0; i < n; i++) {
      const h = clubs[i % 20]!, a = clubs[(i * 7 + 3) % 20]!;
      if (h === a) continue;
      const home = { ...teams.get(h)!, tactics: { ...teams.get(h)!.tactics, mentality: m } };
      const tl = simulateMatch({ seed: `ment${i}`, home, away: teams.get(a)!, manual: ['home'] });
      gf += tl.score.home; ga += tl.score.away; sf += tl.stats.home.shots; sa += tl.stats.away.shots;
    }
    return { gf, ga, sf, sa };
  };

  test('atacar cria e sofre mais; se fechar cria e sofre menos', () => {
    const def = sweep(-2);
    const att = sweep(2);
    assert.ok(att.sf > def.sf * 1.2, `chutes a favor ${JSON.stringify({ def, att })}`);
    assert.ok(att.gf > def.gf * 1.5, `gols a favor ${JSON.stringify({ def, att })}`);
    assert.ok(att.sa > def.sa * 1.3, `chutes contra ${JSON.stringify({ def, att })}`);
    assert.ok(att.ga > def.ga * 1.6, `gols contra ${JSON.stringify({ def, att })}`);
  });

  test('IA antes do jogo: favorito em casa ataca, azarão fora se fecha', () => {
    const strong = { ...teams.get(clubs[0]!)!, xi: teams.get(clubs[0]!)!.xi.map((p) => ({ ...p, ovr: 80 })) };
    const weak = { ...strong, xi: strong.xi.map((p) => ({ ...p, ovr: 66 })) };
    assert.equal(aiMentality(strong, weak, true), 1);
    assert.equal(aiMentality(weak, strong, false), -1);
    assert.equal(aiMentality(strong, strong, true), 0);
    assert.equal(aiMentality({ ...strong, xi: strong.xi.map((p) => ({ ...p, ovr: 74 })) }, strong, false, true), -1, 'campo neutro: só a força conta');
  });

  test('IA reage ao placar no 2º tempo', () => {
    assert.equal(aiReaction(0, -1, 30), 0, 'no 1º tempo mantém');
    assert.equal(aiReaction(0, -1, 65), 1, 'perdendo, sobe');
    assert.equal(aiReaction(0, -2, 65), 2, 'perdendo de muito, tudo ou nada');
    assert.equal(aiReaction(-1, -1, 85), 2, 'perdendo no fim, tudo ou nada');
    assert.equal(aiReaction(1, 1, 85), -1, 'ganhando por um no fim, se fecha');
    assert.equal(aiReaction(1, 3, 78), 0, 'goleando, administra');
    assert.equal(aiReaction(0, 0, 85), 0, 'empatando, mantém');
  });

  test('a tática do usuário vale no jogo e valores inválidos são corrigidos', () => {
    const h = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'tatica' });
    h.setTactics({ mentality: 2, pressing: 80 });
    assert.deepEqual(h.matchTeam('corinthians').tactics, { mentality: 2, pressing: 80, line: 50, tempo: 55 });
    assert.equal(h.matchTeam('palmeiras').tactics.mentality, 0, 'a IA decide a dela no motor');
    h.setTactics({ mentality: 9 as Mentality, line: 250, tempo: Number.NaN });
    assert.deepEqual(h.tactics, { mentality: 2, pressing: 80, line: 100, tempo: 50 });
  });

  test('a mudança de postura da IA aparece na narração e o usuário não é mexido', () => {
    let aiChanges = 0;
    for (let i = 0; i < 60; i++) {
      const tl = simulateMatch(input(`postura${i}`));
      aiChanges += tl.events.filter((e) => e.type === 'tactics' && e.side === 'away').length;
      assert.ok(!tl.events.some((e) => e.type === 'tactics' && e.side === 'home'), 'o lado do usuário só muda quando ele mandar');
    }
    assert.ok(aiChanges > 10, `${aiChanges} mudanças da IA em 60 jogos`);
  });
});
