import mongoose from 'mongoose';

// Append-only record of who changed roles / permissions / member roles, and when.
const auditLogSchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: true,
      enum: [
        'role.create', 'role.update', 'role.delete',
        'member.role_change', 'member.remove',
        'project_member.role_change', 'project_member.add', 'project_member.remove', 'project_member.invite',
      ],
      index: true,
    },
    actorEmail: { type: String, default: 'system', index: true },
    actorName: { type: String, default: '' },
    targetType: { type: String, default: '' }, // role | member | project_member
    targetLabel: { type: String, default: '' }, // e.g. role label or member email
    projectName: { type: String, default: '' },
    summary: { type: String, default: '' },
    changes: { type: mongoose.Schema.Types.Mixed, default: {} },
    ip: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
auditLogSchema.index({ createdAt: -1 });

const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
export default AuditLog;
