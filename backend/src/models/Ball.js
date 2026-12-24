const mongoose = require('mongoose');

const extrasSchema = new mongoose.Schema(
  {
    wides: { type: Number, min: 0, default: 0 },
    noBalls: { type: Number, min: 0, default: 0 },
    byes: { type: Number, min: 0, default: 0 },
    legByes: { type: Number, min: 0, default: 0 },
    penalty: { type: Number, min: 0, default: 0 },
    total: { type: Number, min: 0, default: 0 },
  },
  { _id: false }
);

const wicketSchema = new mongoose.Schema(
  {
    isWicket: { type: Boolean, default: false },
    kind: {
      type: String,
      enum: [
        'bowled',
        'caught',
        'lbw',
        'runOut',
        'stumped',
        'hitWicket',
        'obstructingField',
        'retiredOut',
        'hitBallTwice',
      ],
      default: null,
    },
    playerOut: {
      type: String,
      trim: true,
      default: null,
    },
  },
  { _id: false }
);

const ballSchema = new mongoose.Schema(
  {
    match: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Match',
      required: true,
    },
    matchId: {
      type: String,
      required: true,
      trim: true,
    },
    cycleNumber: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    seq: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Sequence number must be an integer.',
      },
    },
    providerDeliveryId: {
      type: String,
      trim: true,
      default: null,
    },
    overIndex: {
      type: Number,
      min: 0,
      validate: {
        validator: (value) => value == null || Number.isInteger(value),
        message: 'Over index must be an integer.',
      },
    },
    legalBallNumber: {
      type: Number,
      min: 1,
      max: 6,
      validate: {
        validator: (value) => value == null || Number.isInteger(value),
        message: 'Legal ball number must be an integer.',
      },
    },
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
    },
    providerInningsId: {
      type: String,
      trim: true,
      default: null,
    },
    overNumber: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'Over number must be an integer.',
      },
    },
    ballNumber: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Ball number must be an integer.',
      },
    },
    batter: {
      type: String,
      trim: true,
      default: null,
    },
    bowler: {
      type: String,
      trim: true,
      default: null,
    },
    batterRuns: {
      type: Number,
      min: 0,
      default: 0,
    },
    extras: {
      type: extrasSchema,
      default: () => ({}),
    },
    totalRuns: {
      type: Number,
      min: 0,
      required: true,
    },
    wicket: {
      type: wicketSchema,
      default: () => ({}),
    },
    deliveryType: {
      type: String,
      enum: ['normal', 'wide', 'no-ball', 'bye', 'leg-bye'],
      default: 'normal',
      required: true,
    },
  },
  { timestamps: true }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index(
  { matchId: 1, providerDeliveryId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerDeliveryId: { $type: 'string' } },
  }
);
ballSchema.index({
  matchId: 1,
  cycleNumber: 1,
  innings: 1,
  overNumber: 1,
  seq: 1,
});

module.exports = mongoose.models.Ball || mongoose.model('Ball', ballSchema);
