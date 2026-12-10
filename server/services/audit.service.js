import AuditLog from '../models/AuditLog.js';

const toActor = (actor) => {
  if (!actor) return { actorEmail: 'system', actorName: '' };
  if (typeof actor === 'string') return { actorEmail: actor, actorName: '' };
  return { actorEmail: actor.email || 'system', actorName: actor.name || '' };
};

class AuditService {
  /** Never throws: a failed audit write must not break the action being audited. */
  async record({ action, actor, targetType = '', targetLabel = '', projectName = '', summary = '', changes = {} }) {
    try {
      const who = toActor(actor);
      await AuditLog.create({ action, ...who, targetType, targetLabel, projectName, summary, changes });
      // Also goes to stdout so CloudWatch can search/alert on it (filter: AUDIT).
      console.log(`[AUDIT] ${action} by ${who.actorEmail} | ${summary}`);
    } catch (err) {
      console.error('[audit] failed to record', action, err.message);
    }
  }

  async list({ limit = 50, page = 1, action } = {}) {
    const size = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const skip = (Math.max(parseInt(page, 10) || 1, 1) - 1) * size;
    const filter = action ? { action } : {};
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(size).lean(),
      AuditLog.countDocuments(filter),
    ]);
    return { items, total, page: Math.floor(skip / size) + 1, pageSize: size };
  }
}

export const auditService = new AuditService();
export default auditService;
