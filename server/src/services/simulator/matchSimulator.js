import os from 'node:os';
import crypto from 'node:crypto';
import { Ball } from '../../models/Ball.js';
import { Match } from '../../models/Match.js';
import {
  applyDelivery,
  battersSnapshot,
  bowlerSnapshot,
  createInningsState,
  deliveryFromBall,
  MAX_WICKETS,
  replayInnings,
  scoreSnapshot,
} from '../match/scoring.js';
import { chooseBowler, generateDelivery } from './deliveryGenerator.js';
import { acquireLease, releaseLease } from './simulatorLock.js';
import { logger } from '../../utils/logger.js';

const LEASE_TTL_MS = 15_000;
const LEASE_RENEW_MS = 5_000;

/**
 * Drives an always-live match: one delivery every `intervalMs`, forever, looping games.
 * State is always rebuilt from MongoDB on (re)start, so restarts and reconnects continue the
 * same innings and never reuse a seq. Only the lease holder writes balls.
 */
export class MatchSimulator {
  constructor({ matchId, intervalMs, rng = Math.random, hooks = {}, useLease = true, maxPauseMs = 120_000 }) {
    this.matchId = matchId;
    this.intervalMs = intervalMs;
    // The demo match must stay live: an admin pause resumes on its own after this long.
    this.maxPauseMs = maxPauseMs;
    this.rng = rng;
    this.hooks = hooks;
    this.useLease = useLease;
    this.owner = `${os.hostname()}:${process.pid}:${crypto.randomUUID().slice(0, 8)}`;
    this.leaseKey = `simulator:${matchId}`;

    this.running = false;
    this.paused = false;
    this.isLeader = !useLease;
    this.loaded = false;
    this.chain = Promise.resolve();
    this.tickTimer = null;
    this.leaseTimer = null;
  }

  // ---------- state ----------

  battingSides(game, innings) {
    const firstBattingIndex = (game - 1) % 2;
    const battingIndex = innings === 1 ? firstBattingIndex : 1 - firstBattingIndex;
    return { batting: this.match.teams[battingIndex], bowling: this.match.teams[1 - battingIndex] };
  }

  inningsConfig(game, innings, target) {
    const { batting, bowling } = this.battingSides(game, innings);
    return {
      battingTeam: batting.code,
      bowlingTeam: bowling.code,
      battingOrder: batting.players.map((p) => p.name),
      maxOvers: this.match.oversPerInnings,
      target,
    };
  }

  startInnings(game, innings, target = null) {
    this.game = game;
    this.innings = innings;
    this.inningsState = createInningsState(this.inningsConfig(game, innings, target));
  }

  async inningsTarget(game) {
    const lastOfFirst = await Ball.findOne({ matchId: this.matchId, game, innings: 1 }).sort({ seq: -1 }).lean();
    return lastOfFirst ? lastOfFirst.scoreAfter.runs + 1 : null;
  }

  /** Rebuild the full simulator state from the stored balls. */
  async load() {
    this.match = await Match.findOne({ matchId: this.matchId }).lean();
    if (!this.match) throw new Error(`Match ${this.matchId} not found`);

    const latest = await Ball.findOne({ matchId: this.matchId }).sort({ seq: -1 }).lean();
    this.seq = latest?.seq ?? 0;

    if (!latest) {
      this.startInnings(1, 1);
    } else if (latest.endOfInnings) {
      if (latest.innings === 1) this.startInnings(latest.game, 2, latest.scoreAfter.runs + 1);
      else this.startInnings(latest.game + 1, 1);
    } else {
      const target = latest.innings === 2 ? await this.inningsTarget(latest.game) : null;
      const balls = await Ball.find({ matchId: this.matchId, game: latest.game, innings: latest.innings }).sort({ seq: 1 }).lean();
      this.game = latest.game;
      this.innings = latest.innings;
      this.inningsState = replayInnings(this.inningsConfig(latest.game, latest.innings, target), balls.map(deliveryFromBall));
    }
    this.loaded = true;
    logger.info('Simulator state loaded', { matchId: this.matchId, seq: this.seq, game: this.game, innings: this.innings });
  }

  // ---------- bowling ----------

  /** Serialise all bowling (timer ticks and admin steps) through one promise chain. */
  enqueueBowl() {
    const run = this.chain.then(() => this.bowlNext());
    this.chain = run.catch(() => {});
    return run;
  }

  async bowlNext() {
    if (!this.loaded) await this.load();
    const { bowling } = this.battingSides(this.game, this.innings);
    const bowler = chooseBowler(this.inningsState, bowling.players.map((p) => p.name), this.rng);
    const delivery = generateDelivery(this.inningsState, { bowler, bowlingTeam: bowling }, this.rng);
    return this.recordDelivery(delivery);
  }

  async recordDelivery(delivery) {
    const { state, outcome } = applyDelivery(this.inningsState, delivery);
    const doc = {
      matchId: this.matchId,
      seq: this.seq + 1,
      game: this.game,
      innings: this.innings,
      over: outcome.over,
      ballInOver: outcome.ballInOver,
      legalBallNumber: outcome.legalBallNumber,
      battingTeam: state.battingTeam,
      bowlingTeam: state.bowlingTeam,
      striker: outcome.striker,
      nonStriker: this.inningsState.nonStriker,
      bowler: outcome.bowler,
      runs: outcome.runs,
      extras: outcome.extras,
      totalRuns: outcome.totalRuns,
      isLegal: outcome.isLegal,
      isBoundary: outcome.isBoundary,
      isWicket: outcome.isWicket,
      wicket: outcome.wicket ?? { kind: null, playerOut: null, fielder: null },
      scoreAfter: scoreSnapshot(state),
      batters: battersSnapshot(state),
      bowlerFigures: bowlerSnapshot(state),
      endOfOver: outcome.endOfOver,
      endOfInnings: outcome.endOfInnings,
    };

    let saved;
    try {
      saved = (await Ball.create(doc)).toObject();
    } catch (error) {
      if (error.code === 11000) {
        // Someone else wrote this seq (lost lease / retried insert): resync from the database.
        logger.warn('Duplicate seq detected, reloading simulator state', { seq: doc.seq });
        await this.load();
        return null;
      }
      throw error;
    }

    // Commit in-memory state only after the ball is durable.
    this.inningsState = state;
    this.seq = saved.seq;

    this.hooks.onBall?.(saved);
    Match.updateOne({ matchId: this.matchId }, { $set: { latestSeq: saved.seq, game: this.game, innings: this.innings } }).catch((error) =>
      logger.warn('Match position update failed', { error: error.message }),
    );

    if (outcome.overComplete) {
      this.runHook('onOverComplete', { matchId: this.matchId, game: this.game, innings: this.innings, over: outcome.over, runs: outcome.overRuns });
    }
    if (outcome.endOfInnings) await this.finishInnings(state);
    return saved;
  }

  async finishInnings(state) {
    const finished = { matchId: this.matchId, game: this.game, innings: this.innings, battingTeam: state.battingTeam, score: scoreSnapshot(state) };
    const teamName = (code) => this.match.teams.find((team) => team.code === code).name;
    finished.teamName = teamName(state.battingTeam);

    if (this.innings === 1) {
      this.runHook('onInningsEnd', finished);
      this.startInnings(this.game, 2, state.runs + 1);
      return;
    }

    finished.result = this.resultText(state, teamName);
    await Match.updateOne({ matchId: this.matchId }, { $set: { lastResult: finished.result } }).catch(() => {});
    this.match.lastResult = finished.result;
    this.runHook('onInningsEnd', finished);
    this.startInnings(this.game + 1, 1);
  }

  resultText(chasingState, teamName) {
    const { target, runs, wickets, battingTeam, bowlingTeam } = chasingState;
    if (runs >= target) return `${teamName(battingTeam)} won by ${MAX_WICKETS - wickets} wicket${MAX_WICKETS - wickets === 1 ? '' : 's'}`;
    if (runs === target - 1) return 'Match tied';
    const margin = target - 1 - runs;
    return `${teamName(bowlingTeam)} won by ${margin} run${margin === 1 ? '' : 's'}`;
  }

  runHook(name, payload) {
    Promise.resolve()
      .then(() => this.hooks[name]?.(payload))
      .catch((error) => logger.error(`Simulator hook ${name} failed`, { error: error.message }));
  }

  // ---------- lifecycle ----------

  async refreshLease() {
    if (!this.useLease) return;
    const wasLeader = this.isLeader;
    try {
      this.isLeader = await acquireLease(this.leaseKey, this.owner, LEASE_TTL_MS);
    } catch (error) {
      this.isLeader = false;
      logger.warn('Lease refresh failed', { error: error.message });
    }
    if (this.isLeader && !wasLeader) {
      logger.info('Simulator became leader', { matchId: this.matchId, owner: this.owner });
      this.loaded = false; // another instance may have written balls meanwhile
    }
  }

  async start() {
    if (this.running) return;
    this.running = true;
    await this.refreshLease();
    this.leaseTimer = setInterval(() => this.refreshLease(), LEASE_RENEW_MS);
    this.leaseTimer.unref?.();
    this.scheduleTick(0);
    logger.info('Simulator started', { matchId: this.matchId, intervalMs: this.intervalMs, leader: this.isLeader });
  }

  scheduleTick(delay) {
    if (!this.running) return;
    this.tickTimer = setTimeout(() => this.tick(), delay);
  }

  async tick() {
    const startedAt = Date.now();
    if (!this.paused && this.isLeader) {
      try {
        await this.enqueueBowl();
      } catch (error) {
        logger.error('Simulator tick failed, will retry', { error: error.message });
      }
    }
    this.scheduleTick(Math.max(0, this.intervalMs - (Date.now() - startedAt)));
  }

  async stop() {
    this.running = false;
    clearTimeout(this.tickTimer);
    clearTimeout(this.autoResumeTimer);
    clearInterval(this.leaseTimer);
    await this.chain;
    if (this.useLease && this.isLeader) await releaseLease(this.leaseKey, this.owner).catch(() => {});
    this.isLeader = !this.useLease;
  }

  pause() {
    this.paused = true;
    this.pausedUntil = new Date(Date.now() + this.maxPauseMs);
    clearTimeout(this.autoResumeTimer);
    this.autoResumeTimer = setTimeout(() => this.resume(), this.maxPauseMs);
    this.autoResumeTimer.unref?.();
  }

  resume() {
    this.paused = false;
    this.pausedUntil = null;
    clearTimeout(this.autoResumeTimer);
  }

  status() {
    return {
      matchId: this.matchId,
      running: this.running,
      paused: this.paused,
      pausedUntil: this.pausedUntil ?? null,
      leader: this.isLeader,
      intervalMs: this.intervalMs,
      seq: this.seq ?? null,
      game: this.game ?? null,
      innings: this.innings ?? null,
      score: this.inningsState ? scoreSnapshot(this.inningsState) : null,
    };
  }
}
