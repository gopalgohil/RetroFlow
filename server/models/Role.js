import mongoose from 'mongoose';

const roleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Role name is required'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^[a-z][a-z0-9_]{1,39}$/, 'Role name must be lowercase letters, numbers or underscores (e.g. qa_engineer)'],
    },
    label: {
      type: String,
      required: [true, 'Role label is required'],
      trim: true,
      maxlength: 50,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    type: {
      type: String,
      enum: ['super_admin', 'system', 'custom'],
      default: 'custom',
    },
    permissions: {
      type: [String],
      default: [],
    },
    // Permission keys already handed to this role by a one-time migration, so an Admin who later
    // removes one is not overruled on the next start.
    migratedKeys: {
      type: [String],
      default: [],
    },
    createdBy: {
      type: String,
      default: null,
    },
    updatedBy: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

const Role = mongoose.models.Role || mongoose.model('Role', roleSchema);
export default Role;
