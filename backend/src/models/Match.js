const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    shortName: {
      type: String,
      required: true,
      trim: true,
    },
    logo: {
      type: String,
      trim: true,
      default: null,
    },
    providerTeamId: {
      type: Number,
      default: null,
    },
    players: {
      type: [String],
      default: [],
    },
  },
  { _id: false }
);

const inningsScoreSchema = new mongoose.Schema(
  {
    innings: { type: Number, required: true, min: 1, max: 4 },
    providerInningsId: { type: String, trim: true, default: null },
    battingTeamIndex: { type: Number, required: true, min: 0, max: 1 },
    runs: { type: Number, required: true, min: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, min: 0 },
    overs: { type: Number, required: true, min: 0 },
    extras: {
      type: new mongoose.Schema({
        wides: { type: Number, min: 0, default: 0 },
        noBalls: { type: Number, min: 0, default: 0 },
        byes: { type: Number, min: 0, default: 0 },
        legByes: { type: Number, min: 0, default: 0 },
        penalty: { type: Number, min: 0, default: 0 },
        total: { type: Number, min: 0, default: 0 },
      }, { _id: false }),
      default: null,
    },
    fallOfWickets: {
      type: [String],
      default: [],
    },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    provider: {
      type: String,
      enum: ['sportmonks', null],
      default: null,
    },
    providerFixtureId: {
      type: Number,
      default: null,
    },
    providerName: {
      type: String,
      trim: true,
      default: null,
    },
    tournament: {
      type: String,
      trim: true,
      default: null,
    },
    seriesName: {
      type: String,
      trim: true,
      default: null,
    },
    format: {
      type: String,
      trim: true,
      default: null,
    },
    startingAt: {
      type: Date,
      default: null,
    },
    venue: {
      type: String,
      trim: true,
      default: null,
    },
    cycleNumber: {
      type: Number,
      min: 1,
      default: 1,
    },
    cycleStartSeq: {
      type: Number,
      min: 1,
      default: 1,
    },
    teams: {
      type: [teamSchema],
      required: true,
      validate: {
        validator: (teams) => teams.length === 2,
        message: 'A match must have exactly two teams.',
      },
    },
    status: {
      type: String,
      enum: ['upcoming', 'live', 'completed', 'postponed', 'cancelled'],
      default: 'upcoming',
      required: true,
    },
    currentInnings: {
      type: Number,
      min: 1,
      max: 4,
      default: null,
    },
    currentScore: {
      type: Number,
      min: 0,
      default: 0,
    },
    legalBalls: {
      type: Number,
      min: 0,
      default: 0,
    },
    wickets: {
      type: Number,
      min: 0,
      max: 10,
      default: 0,
    },
    overs: {
      type: Number,
      min: 0,
      default: 0,
    },
    currentRunRate: {
      type: Number,
      min: 0,
      default: 0,
    },
    currentTarget: {
      type: Number,
      min: 1,
      default: null,
    },
    oversPerInnings: {
      type: Number,
      min: 1,
      max: 50,
      default: null,
    },
    battingTeamIndex: {
      type: Number,
      min: 0,
      max: 1,
      default: null,
    },
    bowlingTeamIndex: {
      type: Number,
      min: 0,
      max: 1,
      default: null,
    },
    currentBatsman: {
      type: String,
      trim: true,
      default: null,
    },
    nonStriker: {
      type: String,
      trim: true,
      default: null,
    },
    currentBowler: {
      type: String,
      trim: true,
      default: null,
    },
    lastBallSeq: {
      type: Number,
      min: 0,
      default: 0,
    },
    simulatorLeaseId: {
      type: String,
      default: null,
      select: false,
    },
    simulatorLeaseUntil: {
      type: Date,
      default: null,
      select: false,
    },
    inningsScores: {
      type: [inningsScoreSchema],
      default: [],
    },
    winner: {
      type: String,
      trim: true,
      default: null,
    },
    result: {
      type: String,
      trim: true,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

matchSchema.index(
  { providerFixtureId: 1 },
  { unique: true, sparse: true }
);
matchSchema.index({ status: 1, startingAt: 1 });
matchSchema.index({ status: 1, completedAt: -1 });
matchSchema.index({ 'teams.name': 1 });
matchSchema.index({ tournament: 1 });

module.exports = mongoose.models.Match || mongoose.model('Match', matchSchema);
