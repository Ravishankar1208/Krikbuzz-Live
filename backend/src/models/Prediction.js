const mongoose = require('mongoose');

const predictionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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
    innings: {
      type: Number,
      required: true,
      min: 1,
      max: 2,
    },
    overNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    predictedBucket: {
      type: String,
      required: true,
      enum: ['0-5', '6-10', '11+'],
    },
    points: {
      type: Number,
      min: 0,
      default: 0,
    },
    status: {
      type: String,
      enum: ['pending', 'locked', 'scored', 'unavailable'],
      default: 'pending',
    },
    actualRuns: {
      type: Number,
      min: 0,
      default: null,
    },
    resultReason: {
      type: String,
      enum: ['innings-ended', 'match-ended'],
      default: null,
    },
  },
  { timestamps: true }
);

predictionSchema.index(
  { userId: 1, matchId: 1, cycleNumber: 1, innings: 1, overNumber: 1 },
  { unique: true }
);
predictionSchema.index({ matchId: 1, points: -1 });
predictionSchema.index({ status: 1, userId: 1, points: 1 });
predictionSchema.index({ matchId: 1, status: 1, userId: 1, points: 1 });
predictionSchema.index({
  matchId: 1,
  cycleNumber: 1,
  innings: 1,
  overNumber: 1,
  status: 1,
});

module.exports =
  mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);
