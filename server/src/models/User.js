import mongoose from 'mongoose';

export const ROLES = Object.freeze({ FAN: 'fan', ADMIN: 'admin' });

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    role: { type: String, enum: Object.values(ROLES), default: ROLES.FAN },
  },
  { timestamps: true },
);

userSchema.methods.toPublicJSON = function toPublicJSON() {
  return { id: this._id.toString(), email: this.email, name: this.name, role: this.role };
};

export const User = mongoose.models.User || mongoose.model('User', userSchema);
