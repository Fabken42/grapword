import mongoose, { Schema, type Document, type Model } from "mongoose";

export interface IWordBlacklist extends Document {
  _id: mongoose.Types.ObjectId;
  word: string;
  reading: string;
  category: string;
  createdAt: Date;
  updatedAt: Date;
}

const WordBlacklistSchema = new Schema<IWordBlacklist>(
  {
    word: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 100,
    },
    reading: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },
    category: {
      type: String,
      trim: true,
      default: "manual",
      maxlength: 60,
    },
  },
  {
    timestamps: true,
    collection: "word_blacklist",
  }
);

WordBlacklistSchema.index({ createdAt: -1 });

export const WordBlacklist: Model<IWordBlacklist> =
  mongoose.models.WordBlacklist ||
  mongoose.model<IWordBlacklist>("WordBlacklist", WordBlacklistSchema);
