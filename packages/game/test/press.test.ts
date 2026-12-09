/**
 * Coletivas de imprensa: perguntas pelo contexto, efeitos, promessas e save.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, PRESS_MOOD_LIMIT, addMood, createRng, decayMood, postMatchConference, preMatchConference, promiseKept, type PreMatchContext, type PressConference } from '@sm/core';
import { loadDatabase } from '@sm/data';
import { Game } from '../src/index.ts';

const db = loadDatabase();
const pre = (o: Partial<PreMatchContext> = {}): PreMatchContext => ({
  fixtureId: 'x', date: '2026-02-01', opponent: 'Rival FC', repDiff: 0, home: true, big: false, recent: [], star: null, competition: 'Liga', round: 'Rodada 1', ...o,
});

describe('coletiva: regras', () => {
  test('a primeira pergunta é sempre a expectativa; o resto depende do momento', () => {
    const ids = (ctx: PreMatchContext, seed: string) => preMatchConference(ctx, createRng(seed)).questions.map((q) => q.id);
    for (let i = 0; i < 20; i++) {
      assert.equal(ids(pre(), `a${i}`)[0], 'expectativa');
      assert.equal(ids(pre(), `a${i}`).length, 2);
    }
    const seen = (ctx: PreMatchContext) => new Set(Array.from({ length: 40 }, (_, i) => ids(ctx, `s${i}`)[1]));
    assert.ok(seen(pre({ repDiff: 10 })).has('azarao'));
    assert.ok(!seen(pre({ repDiff: 0 })).has('azarao'));
    assert.ok(seen(pre({ repDiff: -10 })).has('favorito'));
    assert.ok(seen(pre({ recent: ['win', 'loss', 'loss'] })).has('pressao'));
    assert.ok(!seen(pre({ recent: ['loss', 'win'] })).has('pressao'));
    assert.ok(seen(pre({ star: { id: 'p1', name: 'Craque' } })).has('craque'));
  });

  test('determinística: mesma semente, mesma coletiva', () => {
    assert.deepEqual(preMatchConference(pre({ star: { id: 'p1', name: 'C' } }), createRng('z')), preMatchConference(pre({ star: { id: 'p1', name: 'C' } }), createRng('z')));
  });

  test('depois do jogo: promessa cobrada primeiro, depois o resultado', () => {
    const c = postMatchConference({ fixtureId: 'x', date: '2026-02-01', opponent: 'Rival', goalsFor: 0, goalsAgainst: 2, big: false, hero: null, flop: null, promise: { kind: 'win', kept: false } }, createRng('p'));
    assert.deepEqual(c.questions.map((q) => q.id), ['promessa-quebrada', 'derrota']);
    const g = postMatchConference({ fixtureId: 'x', date: '2026-02-01', opponent: 'Rival', goalsFor: 4, goalsAgainst: 0, big: false, hero: { id: 'p9', name: 'Herói', rating: 8.6 }, flop: null, promise: null }, createRng('p'));
    assert.deepEqual(g.questions.map((q) => q.id), ['goleada', 'destaque']);
    assert.equal(g.questions[1]!.playerId, 'p9');
  });

  test('humor tem limite e se desfaz a cada jogo', () => {
    let m = { board: 0, fans: 0 };
    for (let i = 0; i < 10; i++) m = addMood(m, { fans: 6, board: -4 });
    assert.deepEqual(m, { board: -PRESS_MOOD_LIMIT, fans: PRESS_MOOD_LIMIT });
    for (let i = 0; i < 12; i++) m = decayMood(m);
    assert.deepEqual(m, { board: 0, fans: 0 });
  });

  test('promessas', () => {
    assert.equal(promiseKept('win', 2, 1, 0), true);
    assert.equal(promiseKept('win', 1, 1, 0), false);
    assert.equal(promiseKept('unbeaten', 1, 1, 0), true);
    assert.equal(promiseKept('attack', 0, 3, 1), true, 'atacar é sobre a postura, não o placar');
    assert.equal(promiseKept('attack', 1, 0, -1), false);
  });
});

/** Avança jogo a jogo (simulando pelo motor) até aparecer uma coletiva do tipo pedido. */
function untilPress(g: Game, kind: 'pre' | 'post', max = 30): string {
  for (let i = 0; i < max; i++) {
    const id = g.advance('2027-12-31', { stopAtUserMatch: true }).pausedAt;
    assert.ok(id, 'há jogo marcado');
    if (kind === 'pre' && g.press.pending?.kind === 'pre') return id;
    g.finishUserMatch(id);
    if (kind === 'post' && g.press.pending?.kind === 'post') return id;
  }
  assert.fail(`nenhuma coletiva ${kind} em ${max} jogos`);
}

describe('coletiva na carreira', () => {
  test('antes do jogo: responder muda a moral, a torcida e registra a promessa', () => {
    const g = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'coletiva' });
    const fixture = untilPress(g, 'pre');
    const c = g.press.pending!;
    assert.equal(c.fixtureId, fixture);
    const someone = g.squad()[0]!.id;
    const morale = g.state.players[someone]!.morale;
    const fans = g.state.board.fanConfidence;
    const r = g.answerPress('expectativa', 'vencer');
    assert.ok(r.ok);
    assert.match(r.summary, /Elenco \+3 • Torcida \+4 • Promessa: vencer/);
    assert.equal(g.state.players[someone]!.morale, Math.min(99, morale + 3));
    assert.ok(g.state.board.fanConfidence >= Math.min(100, fans + 4) - 0, `${fans} → ${g.state.board.fanConfidence}`);
    assert.deepEqual(g.press.promise, { fixtureId: fixture, kind: 'win' });
    assert.deepEqual(g.answerPress('expectativa', 'respeito'), { ok: false }, 'não responde duas vezes');
    // Responde o resto: a coletiva fecha.
    for (const q of c.questions.filter((q) => !c.answered[q.id])) g.answerPress(q.id, q.answers[0]!.id);
    assert.equal(g.press.pending, null);
    assert.equal(g.press.answeredCount, 1);
    // O jogo cobra a promessa.
    const { timeline } = g.finishUserMatch(fixture);
    const home = g.state.calendar.fixtures[fixture]!.home === 'corinthians';
    const won = home ? timeline.score.home > timeline.score.away : timeline.score.away > timeline.score.home;
    assert.ok(g.state.news.some((n) => n.title === (won ? '🎤 Promessa cumprida' : '🎤 Promessa não cumprida')));
    assert.equal(g.press.promise, null);
    const after = g.press.pending as PressConference | null; // o TS estreitou para null lá em cima
    assert.equal(after?.kind, 'post', 'promessa cobrada sempre gera coletiva depois');
    assert.equal(after!.questions[0]!.id, won ? 'promessa-cumprida' : 'promessa-quebrada');
  });

  test('fugir da coletiva irrita a torcida; a do pós-jogo some no dia seguinte', () => {
    const g = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'fuga' });
    untilPress(g, 'pre');
    const before = g.press.mood.fans;
    g.skipPress();
    assert.equal(g.press.pending, null);
    assert.equal(g.press.mood.fans, before - 2);
    assert.ok(g.state.news.some((n) => n.title.includes('não fala com a imprensa')));

    const h = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'pos-jogo' });
    untilPress(h, 'post');
    const date = h.date;
    h.advance(addDay(date), { stopAtUserMatch: true });
    assert.ok(!h.press.pending || h.press.pending.kind === 'pre', 'a do pós-jogo expirou');
  });

  test('a coletiva pendente sobrevive ao save', async () => {
    const g = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'save-coletiva' });
    untilPress(g, 'pre');
    g.answerPress('expectativa', 'respeito');
    const store = new MemoryStore();
    assert.ok((await g.save(store, 's')).ok);
    const back = (await Game.load(db, store, 's'))!;
    assert.deepEqual(back.press, g.press);
  });

  test('saves antigos (sem imprensa) carregam com a imprensa zerada', () => {
    const g = Game.create(db, { clubId: 'corinthians', manager: 'Teste', seed: 'antigo' });
    delete g.state.press;
    assert.deepEqual(g.press.mood, { board: 0, fans: 0 });
    assert.equal(g.press.pending, null);
  });
});

function addDay(d: string): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}
