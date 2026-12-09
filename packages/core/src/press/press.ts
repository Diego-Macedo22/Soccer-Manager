/**
 * Coletiva de imprensa: perguntas antes e depois dos jogos do usuário.
 *
 * Regras puras. O jogo monta o contexto (adversário, sequência, destaque),
 * `preMatchConference` / `postMatchConference` escolhem as perguntas e
 * `answerEffect` diz o que cada resposta muda:
 * - moral do elenco inteiro e de um jogador citado;
 * - humor da diretoria e da torcida (um ajuste somado às confianças, que se
 *   desfaz aos poucos a cada jogo);
 * - promessas ("vamos vencer", "vamos pra cima"), cobradas depois do jogo.
 */
import type { IsoDate } from '../dates.ts';
import type { Rng } from '../rng.ts';

export type PressTone = 'confiante' | 'humilde' | 'provocador' | 'protetor' | 'crítico' | 'evasivo';
export type PromiseKind = 'win' | 'unbeaten' | 'attack';

export interface PressEffect {
  /** Moral de todo o elenco. */
  squad?: number;
  /** Ajuste da confiança da diretoria. */
  board?: number;
  /** Ajuste da confiança da torcida. */
  fans?: number;
  /** Moral do jogador citado na pergunta. */
  player?: number;
  promise?: PromiseKind;
}

export interface PressAnswer {
  id: string;
  text: string;
  tone: PressTone;
  effect: PressEffect;
}

export interface PressQuestion {
  id: string;
  /** Repórter e veículo (fictícios). */
  reporter: string;
  text: string;
  /** Jogador citado (recebe o efeito `player`). */
  playerId?: string;
  answers: PressAnswer[];
}

export interface PressConference {
  id: string;
  kind: 'pre' | 'post';
  fixtureId: string;
  date: IsoDate;
  /** Uma linha de contexto ("Antes do clássico contra…"). */
  headline: string;
  questions: PressQuestion[];
  /** Respostas já dadas: id da pergunta → id da resposta. */
  answered: Record<string, string>;
}

export interface PressState {
  pending: PressConference | null;
  /** Ajustes atuais (−15…15) somados às confianças. */
  mood: { board: number; fans: number };
  /** Promessa feita antes do jogo, cobrada no resultado. */
  promise: { fixtureId: string; kind: PromiseKind } | null;
  /** Última partida que já teve coletiva de cada tipo (não repete ao recarregar). */
  done: { pre: string | null; post: string | null };
  /** Contagem para a estatística da diretoria. */
  answeredCount: number;
}

export const PRESS_MOOD_LIMIT = 15;
/** A cada jogo, o humor volta 30% em direção ao neutro. */
export const PRESS_MOOD_DECAY = 0.7;

export function createPress(): PressState {
  return { pending: null, mood: { board: 0, fans: 0 }, promise: null, done: { pre: null, post: null }, answeredCount: 0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const REPORTERS = ['Marta Siqueira, Rádio Arquibancada', 'Juca Peixoto, Jornal do Gramado', 'Lia Antunes, Canal Bola Rolando', 'Otávio Prado, Diário da Bola', 'Renata Kfuri, Portal Lance Livre', 'Caio Bastos, TV Esporte Já'];

export interface PreMatchContext {
  fixtureId: string;
  date: IsoDate;
  opponent: string;
  /** Reputação do adversário menos a nossa. */
  repDiff: number;
  home: boolean;
  /** Mata-mata, final ou jogo grande. */
  big: boolean;
  /** Últimos resultados do usuário (mais recente no fim). */
  recent: readonly ('win' | 'draw' | 'loss')[];
  star: { id: string; name: string } | null;
  competition: string;
  round: string;
}

export interface PostMatchContext {
  fixtureId: string;
  date: IsoDate;
  opponent: string;
  goalsFor: number;
  goalsAgainst: number;
  big: boolean;
  /** Melhor em campo do nosso time (nota ≥ 7,8). */
  hero: { id: string; name: string; rating: number } | null;
  /** Pior nota do nosso time (≤ 5,2). */
  flop: { id: string; name: string; rating: number } | null;
  /** Promessa cobrada nesse jogo e se foi cumprida. */
  promise: { kind: PromiseKind; kept: boolean } | null;
}

const lossStreak = (r: readonly string[]) => {
  let n = 0;
  for (let i = r.length - 1; i >= 0 && r[i] === 'loss'; i--) n++;
  return n;
};
const winStreak = (r: readonly string[]) => {
  let n = 0;
  for (let i = r.length - 1; i >= 0 && r[i] === 'win'; i--) n++;
  return n;
};

/** Há coletiva antes deste jogo? Jogos grandes e crises sempre; boas fases e confrontos desiguais às vezes; os demais raramente. */
export function wantsPreMatch(ctx: PreMatchContext, rng: Rng): boolean {
  if (ctx.big || lossStreak(ctx.recent) >= 2) return true;
  return rng.chance(winStreak(ctx.recent) >= 3 || Math.abs(ctx.repDiff) >= 12 ? 0.5 : 0.15);
}

/** Há coletiva depois deste jogo? Promessas cobradas e goleadas sempre; jogos grandes, derrotas e atuações de destaque às vezes. */
export function wantsPostMatch(ctx: PostMatchContext, rng: Rng): boolean {
  const diff = ctx.goalsFor - ctx.goalsAgainst;
  if (ctx.promise !== null || Math.abs(diff) >= 3) return true;
  return rng.chance(ctx.big ? 0.6 : diff < 0 ? 0.35 : ctx.hero ? 0.25 : 0.08);
}

type Q = Omit<PressQuestion, 'reporter'>;

export function preMatchConference(ctx: PreMatchContext, rng: Rng): PressConference {
  const { opponent: opp } = ctx;
  const pool: Q[] = [];
  // Expectativa (sempre disponível).
  pool.push({
    id: 'expectativa',
    text: ctx.big ? `Jogo grande contra o ${opp}. O que o torcedor pode esperar?` : `O que esperar do jogo contra o ${opp}?`,
    answers: [
      { id: 'vencer', text: 'Vamos vencer. Não tem outro resultado na nossa cabeça.', tone: 'confiante', effect: { squad: 3, fans: 4, promise: 'win' } },
      { id: 'respeito', text: 'Respeitamos muito o adversário. Vai ser um jogo duro.', tone: 'humilde', effect: { squad: 1, board: 2 } },
      { id: 'provocar', text: `Quem tem que se preocupar é o ${opp}, não a gente.`, tone: 'provocador', effect: { squad: 4, fans: 6, board: -3, promise: 'win' } },
    ],
  });
  if (ctx.repDiff <= -6) {
    pool.push({
      id: 'favorito',
      text: `Vocês são francos favoritos. Existe risco de salto alto?`,
      answers: [
        { id: 'pe-no-chao', text: 'Favoritismo não ganha jogo. Respeito total.', tone: 'humilde', effect: { squad: 2, board: 2 } },
        { id: 'confirmar', text: 'Somos favoritos e vamos confirmar dentro de campo.', tone: 'confiante', effect: { squad: 2, fans: 4, promise: 'win' } },
      ],
    });
  }
  if (ctx.repDiff >= 6) {
    pool.push({
      id: 'azarao',
      text: `Pouca gente aposta em vocês contra o ${opp}. Como encarar?`,
      answers: [
        { id: 'sem-pressao', text: 'A pressão está do lado deles. Vamos jogar soltos.', tone: 'protetor', effect: { squad: 4 } },
        { id: 'pra-cima', text: 'Vamos pra cima deles desde o primeiro minuto.', tone: 'confiante', effect: { squad: 2, fans: 5, promise: 'attack' } },
        { id: 'pontuar', text: 'Sair daqui sem perder já seria um grande resultado.', tone: 'humilde', effect: { board: 2, fans: -3, promise: 'unbeaten' } },
      ],
    });
  }
  if (lossStreak(ctx.recent) >= 2) {
    pool.push({
      id: 'pressao',
      text: 'São derrotas seguidas. Você sente o cargo ameaçado?',
      answers: [
        { id: 'confio', text: 'Confio no meu trabalho e no grupo. Vamos virar essa fase.', tone: 'confiante', effect: { squad: 2, board: 2 } },
        { id: 'assumo', text: 'A responsabilidade é minha. Os jogadores têm meu apoio.', tone: 'protetor', effect: { squad: 4, board: -1, fans: 1 } },
        { id: 'cobrar', text: 'Alguns jogadores precisam render muito mais.', tone: 'crítico', effect: { squad: -5, board: 3, fans: 3 } },
      ],
    });
  }
  if (winStreak(ctx.recent) >= 3) {
    pool.push({
      id: 'boa-fase',
      text: 'Sequência de vitórias. Dá para sonhar alto nesta temporada?',
      answers: [
        { id: 'jogo-a-jogo', text: 'Pés no chão. É jogo a jogo.', tone: 'humilde', effect: { squad: 1, board: 3 } },
        { id: 'sonhar', text: 'Esse grupo pode ganhar tudo que disputar.', tone: 'confiante', effect: { squad: 3, fans: 6, board: -2 } },
      ],
    });
  }
  if (ctx.star) {
    pool.push({
      id: 'craque',
      playerId: ctx.star.id,
      text: `${ctx.star.name} é a principal arma do time. Ele vai decidir?`,
      answers: [
        { id: 'coletivo', text: 'Ele é craque, mas quem vence é o coletivo.', tone: 'protetor', effect: { squad: 3, player: -2 } },
        { id: 'melhor', text: 'É o melhor jogador do campeonato. Confio demais nele.', tone: 'confiante', effect: { player: 8, squad: -1, fans: 2 } },
        { id: 'cobra-craque', text: 'Ele precisa aparecer mais nos jogos grandes.', tone: 'crítico', effect: { player: -8, board: 1 } },
      ],
    });
  }
  pool.push({
    id: 'estilo',
    text: 'Como o time vai se comportar em campo?',
    answers: [
      { id: 'atacar', text: 'Vamos propor o jogo e atacar o tempo todo.', tone: 'confiante', effect: { fans: 4, squad: 1, promise: 'attack' } },
      { id: 'equilibrio', text: 'Equilíbrio. Atacar com responsabilidade.', tone: 'evasivo', effect: { board: 1 } },
      { id: 'segredo', text: 'Isso o adversário vai descobrir no apito inicial.', tone: 'evasivo', effect: { squad: 1, fans: 1 } },
    ],
  });
  const first = pool[0]!;
  const rest = rng.shuffle(pool.slice(1)).slice(0, 1);
  const what = ctx.big ? `${ctx.competition} • ${ctx.round}` : ctx.competition;
  return build(`pre:${ctx.fixtureId}`, 'pre', ctx.fixtureId, ctx.date, `Antes de ${ctx.home ? 'receber o' : 'enfrentar o'} ${opp} (${what})`, [first, ...rest], rng);
}

export function postMatchConference(ctx: PostMatchContext, rng: Rng): PressConference {
  const { opponent: opp, goalsFor: gf, goalsAgainst: ga } = ctx;
  const diff = gf - ga;
  const list: Q[] = [];
  if (ctx.promise) {
    const said = ctx.promise.kind === 'win' ? 'a vitória' : ctx.promise.kind === 'unbeaten' ? 'não perder' : 'um time no ataque';
    list.push(ctx.promise.kept
      ? {
          id: 'promessa-cumprida',
          text: `Você prometeu ${said} e cumpriu. Recado para quem duvidou?`,
          answers: [
            { id: 'grupo', text: 'O mérito é do grupo, que acreditou.', tone: 'protetor', effect: { squad: 3 } },
            { id: 'avisei', text: 'Eu avisei. Esse time tem personalidade.', tone: 'provocador', effect: { fans: 4, squad: 1, board: -1 } },
          ],
        }
      : {
          id: 'promessa-quebrada',
          text: `Você prometeu ${said} e não aconteceu. Falou demais?`,
          answers: [
            { id: 'errei', text: 'Errei na avaliação. Assumo isso.', tone: 'humilde', effect: { board: 2, fans: 1 } },
            { id: 'mantenho', text: 'Mantenho o que disse. O time vai dar a resposta.', tone: 'confiante', effect: { squad: 2, fans: -2, board: -2 } },
            { id: 'sem-comentarios', text: 'Próxima pergunta.', tone: 'evasivo', effect: { fans: -3, board: -1 } },
          ],
        });
  }
  if (diff >= 3) {
    list.push({
      id: 'goleada',
      text: `Goleada sobre o ${opp}! Fica um recado para os rivais?`,
      answers: [
        { id: 'respeito', text: 'Respeitamos todos. Foi um dia feliz, só isso.', tone: 'humilde', effect: { board: 2, squad: 1 } },
        { id: 'nivel', text: 'Esse é o nosso nível. Se preparem.', tone: 'provocador', effect: { fans: 5, squad: 2, board: -2 } },
      ],
    });
  } else if (diff > 0) {
    list.push({
      id: 'vitoria',
      text: 'Vitória importante. O que fez a diferença?',
      answers: [
        { id: 'jogadores', text: 'A entrega dos jogadores. Mérito todo deles.', tone: 'protetor', effect: { squad: 3 } },
        { id: 'estrategia', text: 'A estratégia funcionou do jeito que treinamos.', tone: 'confiante', effect: { board: 3, squad: -1 } },
        { id: 'melhorar', text: 'Ganhamos, mas ainda temos muito a melhorar.', tone: 'crítico', effect: { board: 2, squad: -2, fans: 1 } },
      ],
    });
  } else if (diff === 0) {
    list.push({
      id: 'empate',
      text: `Empate com o ${opp}. Resultado bom ou ruim?`,
      answers: [
        { id: 'ponto', text: 'Ponto importante. Fora de casa, contra time forte, vale muito.', tone: 'humilde', effect: { squad: 2, fans: -1 } },
        { id: 'frustrado', text: 'Saímos frustrados. Esse jogo era para vencer.', tone: 'crítico', effect: { fans: 3, squad: -2 } },
      ],
    });
  } else {
    list.push({
      id: 'derrota',
      text: diff <= -3 ? `Derrota pesada para o ${opp}. Como explicar?` : `Derrota para o ${opp}. O que faltou?`,
      answers: [
        { id: 'culpa-minha', text: 'A culpa é minha. Escolhi mal a estratégia.', tone: 'protetor', effect: { squad: 4, board: -3 } },
        { id: 'atitude', text: 'Faltou atitude. Os jogadores vão ter que responder.', tone: 'crítico', effect: { squad: -5, fans: 3, board: 2 } },
        { id: 'arbitragem', text: 'A arbitragem decidiu o jogo hoje.', tone: 'provocador', effect: { fans: 3, board: -2, squad: 1 } },
        { id: 'jogou-bem', text: 'O time jogou bem. Faltou detalhe e um pouco de sorte.', tone: 'evasivo', effect: { squad: 2, fans: -3 } },
      ],
    });
  }
  if (ctx.hero) {
    list.push({
      id: 'destaque',
      playerId: ctx.hero.id,
      text: `${ctx.hero.name} foi o melhor em campo. Qual a sua avaliação?`,
      answers: [
        { id: 'gala', text: 'Atuação de gala. É um jogador diferente.', tone: 'confiante', effect: { player: 8, squad: -1 } },
        { id: 'obrigacao', text: 'Fez o que se espera dele. Tem potencial para mais.', tone: 'crítico', effect: { player: 2, squad: 1, board: 1 } },
      ],
    });
  } else if (ctx.flop && diff <= 0) {
    list.push({
      id: 'decepcao',
      playerId: ctx.flop.id,
      text: `${ctx.flop.name} foi muito criticado hoje. Ele segue com você?`,
      answers: [
        { id: 'blindar', text: 'Total confiança. Todo mundo tem dia ruim.', tone: 'protetor', effect: { player: 8, squad: 2, fans: -2 } },
        { id: 'expor', text: 'Ficou abaixo. Vai ter que mostrar no treino.', tone: 'crítico', effect: { player: -8, fans: 2, board: 1 } },
      ],
    });
  }
  const picked = list.slice(0, 2);
  const result = diff > 0 ? 'vitória' : diff < 0 ? 'derrota' : 'empate';
  return build(`post:${ctx.fixtureId}`, 'post', ctx.fixtureId, ctx.date, `Depois da ${result} por ${gf} x ${ga} contra o ${opp}`, picked, rng);
}

function build(id: string, kind: 'pre' | 'post', fixtureId: string, date: IsoDate, headline: string, qs: Q[], rng: Rng): PressConference {
  const reporters = rng.shuffle([...REPORTERS]);
  return { id, kind, fixtureId, date, headline, questions: qs.map((q, i) => ({ ...q, reporter: reporters[i % reporters.length]! })), answered: {} };
}

/** Aplica o humor de uma resposta (com limite) e devolve o novo estado do humor. */
export function addMood(mood: PressState['mood'], e: PressEffect): PressState['mood'] {
  return {
    board: clamp(mood.board + (e.board ?? 0), -PRESS_MOOD_LIMIT, PRESS_MOOD_LIMIT),
    fans: clamp(mood.fans + (e.fans ?? 0), -PRESS_MOOD_LIMIT, PRESS_MOOD_LIMIT),
  };
}

/** Depois de cada jogo, o que foi dito pesa menos. */
export function decayMood(mood: PressState['mood']): PressState['mood'] {
  const d = (v: number) => Math.trunc(v * PRESS_MOOD_DECAY) || 0; // sem −0
  return { board: d(mood.board), fans: d(mood.fans) };
}

/** Promessa cumprida ou não. `mentality` = postura no apito inicial. */
export function promiseKept(kind: PromiseKind, goalsFor: number, goalsAgainst: number, mentality: number): boolean {
  if (kind === 'win') return goalsFor > goalsAgainst;
  if (kind === 'unbeaten') return goalsFor >= goalsAgainst;
  return mentality >= 1;
}

/** Peso da promessa no humor: cumprir rende, descumprir custa mais. */
export function promiseEffect(kind: PromiseKind, kept: boolean): PressEffect {
  if (kind === 'attack') return kept ? { fans: 3 } : { fans: -6, board: -1 };
  if (kind === 'unbeaten') return kept ? { board: 2, fans: 1 } : { board: -3, fans: -3 };
  return kept ? { fans: 5, board: 2 } : { fans: -7, board: -4 };
}

/** Texto curto do efeito ("Elenco +3 • Torcida −2"), para o aviso na tela. */
export function describeEffect(e: PressEffect, playerName?: string): string {
  const parts: string[] = [];
  const sign = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
  if (e.squad) parts.push(`Elenco ${sign(e.squad)}`);
  if (e.player && playerName) parts.push(`${playerName} ${sign(e.player)}`);
  if (e.board) parts.push(`Diretoria ${sign(e.board)}`);
  if (e.fans) parts.push(`Torcida ${sign(e.fans)}`);
  if (e.promise) parts.push(e.promise === 'win' ? 'Promessa: vencer' : e.promise === 'unbeaten' ? 'Promessa: não perder' : 'Promessa: atacar');
  return parts.join(' • ') || 'Sem efeito';
}
