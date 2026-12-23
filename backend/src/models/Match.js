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
    battingTeamIndex: { type: Number, required: true, min: 0, max: 1 },
    runs: { type: Number, required: true, min: 0 },
    wickets: { type: Number, required: true, min: 0, max: 10 },
    legalBalls: { type: Number, required: true, min: 0 },
    overs: { type: Number, required: true, min: 0 },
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
      enum: ['upcoming', 'live', 'completed'],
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
      default: 20,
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
  },
  { timestamps: true }
);

module.exports = mongoose.models.Match || mongoose.model('Match', matchSchema);
