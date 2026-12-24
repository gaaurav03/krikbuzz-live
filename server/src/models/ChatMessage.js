import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    userRole: { type: String, default: 'fan' },
    text: { type: String, required: true, maxlength: 280 },
    moderation: {
      provider: { type: String, required: true }, // 'gemini' | 'rules'
      verdict: { type: String, required: true }, // 'allowed'
      aiStatus: { type: String, default: 'ok' }, // 'ok' | 'disabled' | 'unavailable'
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

chatMessageSchema.methods.toPublicJSON = function toPublicJSON() {
  return {
    id: this._id.toString(),
    matchId: this.matchId,
    userId: this.userId.toString(),
    userName: this.userName,
    userRole: this.userRole,
    text: this.text,
    createdAt: this.createdAt,
  };
};

export const ChatMessage = mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema);
