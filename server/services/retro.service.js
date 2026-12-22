import mongoose from 'mongoose';
import RetroBoard from '../models/RetroBoard.js';
import Project from '../models/Project.js';
import User from '../models/User.js';
import projectService from './project.service.js';
import emailService from './email.service.js';
import { ApiError } from '../utils/ApiError.js';
import { generateToken, verifyToken } from '../utils/token.js';
import crypto from 'crypto';
import { isSuperAdmin, getSuperAdminEmail } from '../config/admin.config.js';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import { isAllowedCompanyEmail } from '../validations/auth.js';
import permissionService from './permission.service.js';
import { purgeRetroActionItems } from '../utils/purgeActionItems.js';

// Returns the project a retro board belongs to (with lead + members), so Manager/Lead
// permissions are checked per project instead of from the user's global role.
async function resolveLinkedProject(board) {
  if (!board) return null;
  if (board.projectId && typeof board.projectId === 'object' && Array.isArray(board.projectId.members)) {
    return board.projectId;
  }
  if (board.project && typeof board.project === 'object' && Array.isArray(board.project.members)) {
    return board.project;
  }
  const or = [
    ...(board.projectId ? [{ _id: board.projectId }] : []),
    ...(board.projectKey ? [{ key: board.projectKey }] : []),
    ...(board.shareToken ? [{ 'retrospectives.shareToken': board.shareToken }] : []),
  ];
  if (or.length === 0) return null;
  return Project.findOne({ $or: or }, 'key lead members').lean();
}

class RetroService {
  async createRetro(userId, payload) {
    const formattedTopics = (payload.topics || []).map((t, idx) => ({
      topicId: t.topicId || crypto.randomUUID(),
      title: t.title.trim(),
      description: t.description ? t.description.trim() : '',
      icon: t.icon || 'smile',
      color: t.color || '#10B981',
      order: typeof t.order === 'number' ? t.order : idx,
    }));

    let approvedMembers = Array.isArray(payload.approvedMembers)
      ? payload.approvedMembers.map((e) => e.toLowerCase().trim()).filter(Boolean)
      : [];

    let linkedProject = null;
    if (payload.projectId || payload.projectKey) {
      const idOrKey = payload.projectId || payload.projectKey;
      const isValidObjectId = mongoose.Types.ObjectId.isValid(idOrKey);
      linkedProject = await Project.findOne(
        isValidObjectId
          ? { $or: [{ _id: idOrKey }, { key: String(idOrKey).toUpperCase() }] }
          : { key: String(idOrKey).toUpperCase() }
      );
    }

    let targetSprint = null;
    let sprintLabel = payload.sprintName || null;

    if (linkedProject) {
      const activeRetro = (linkedProject.retrospectives || []).find(
        (r) => r.status !== 'completed' && r.status !== 'closed'
      );

      if (activeRetro) {
        const err = new Error(
          `Project "${linkedProject.name}" already has an active retrospective session ("${activeRetro.title}"). Please end or complete the current active session before creating a new sprint retrospective.`
        );
        err.statusCode = 400;
        throw err;
      }

      if (payload.startDate && payload.endDate) {
        const toDay = (v) => {
          const d = new Date(v);
          return Number.isNaN(d.getTime()) ? null : d.toISOString().split('T')[0];
        };
        const newStart = toDay(payload.startDate);
        const newEnd = toDay(payload.endDate);
        if (!newStart || !newEnd) {
          const err = new Error('Start date and end date must be valid dates.');
          err.statusCode = 400;
          throw err;
        }
        const clash = (linkedProject.retrospectives || []).find((r) => {
          if (!r.startDate || !r.endDate) return false;
          const rStart = String(r.startDate).slice(0, 10);
          const rEnd = String(r.endDate).slice(0, 10);
          return newStart <= rEnd && newEnd >= rStart;
        });
        if (clash) {
          const err = new Error(
            `A retrospective already exists in this period ("${clash.title}", ${String(clash.startDate).slice(0, 10)} to ${String(clash.endDate).slice(0, 10)}). Please choose dates that don't overlap.`
          );
          err.statusCode = 400;
          throw err;
        }
      }

      const projectMemberEmails = linkedProject.members.map((m) => m.email.toLowerCase().trim());
      approvedMembers = Array.from(new Set([...approvedMembers, ...projectMemberEmails]));

      let sprintNum = null;
      if (payload.sprintName) {
        const match = payload.sprintName.match(/\d+/);
        if (match) sprintNum = parseInt(match[0], 10);
      }
      if (!sprintNum && payload.title) {
        const match = payload.title.match(/sprint\s*(\d+)/i);
        if (match) sprintNum = parseInt(match[1], 10);
      }
      if (!sprintNum) {
        sprintNum = (linkedProject.retrospectives?.length || 0) + 1;
      }

      sprintLabel = `Sprint ${sprintNum}`;

      targetSprint =
        linkedProject.sprints?.find(
          (s) => s.number === sprintNum || s.name.toLowerCase().startsWith(`sprint ${sprintNum}`)
        ) ||
        linkedProject.sprints?.find((s) => s.status === 'active') ||
        linkedProject.sprints?.[0] ||
        null;

      if (!targetSprint) {
        const cadenceDays =
          linkedProject.cadence === '1_week' ? 7 : linkedProject.cadence === '3_weeks' ? 21 : 14;
        let sStart = payload.startDate ? new Date(payload.startDate).toISOString().split('T')[0] : null;
        if (!sStart) {
          const allEndDates = [];
          (linkedProject.retrospectives || []).forEach((r) => {
            if (r.endDate) allEndDates.push(new Date(r.endDate));
          });
          (linkedProject.sprints || []).forEach((s) => {
            if (s.endDate) allEndDates.push(new Date(s.endDate));
          });
          allEndDates.sort((a, b) => b.getTime() - a.getTime());
          if (allEndDates.length > 0 && !isNaN(allEndDates[0].getTime())) {
            const nextDay = new Date(Date.UTC(allEndDates[0].getUTCFullYear(), allEndDates[0].getUTCMonth(), allEndDates[0].getUTCDate() + 1));
            sStart = nextDay.toISOString().split('T')[0];
          } else {
            sStart = new Date().toISOString().split('T')[0];
          }
        }
        const sEnd = payload.endDate
          ? new Date(payload.endDate).toISOString().split('T')[0]
          : (() => {
              const sDate = new Date(sStart);
              return new Date(sDate.getTime() + cadenceDays * 86400000).toISOString().split('T')[0];
            })();
        const totalDays = Math.max(1, Math.ceil((new Date(sEnd).getTime() - new Date(sStart).getTime()) / 86400000));
        const rawRemaining = Math.ceil((new Date(sEnd).getTime() - Date.now()) / 86400000);

        targetSprint = {
          id: `sprint-${crypto.randomBytes(4).toString('hex')}`,
          name: `Sprint ${sprintNum} - Execution & Backlog`,
          number: sprintNum,
          status: linkedProject.sprints.length === 0 ? 'active' : 'pending',
          startDate: sStart,
          endDate: sEnd,
          goal: `Sprint ${sprintNum} deliverables and retrospective action items.`,
          daysLeft: Math.max(0, Math.min(totalDays, rawRemaining)),
          totalStoryPoints: 0,
          completedStoryPoints: 0,
          openBlockers: 0,
          items: [],
        };
        linkedProject.sprints.push(targetSprint);
      } else {
        // If target sprint already exists, sync its dates and status with the newly created retro
        if (payload.startDate) {
          targetSprint.startDate = new Date(payload.startDate).toISOString().split('T')[0];
        }
        if (payload.endDate) {
          targetSprint.endDate = new Date(payload.endDate).toISOString().split('T')[0];
        }
        if (targetSprint.startDate && targetSprint.endDate) {
          const sEnd = new Date(targetSprint.endDate).getTime();
          const sStart = new Date(targetSprint.startDate).getTime();
          const totalDays = Math.max(1, Math.ceil((sEnd - sStart) / 86400000));
          const rawRemaining = Math.ceil((sEnd - Date.now()) / 86400000);
          targetSprint.daysLeft = targetSprint.status === 'completed' ? 0 : Math.max(0, Math.min(totalDays, rawRemaining));
        }
        if (payload.status === 'active' || !targetSprint.status || targetSprint.status === 'pending') {
          targetSprint.status = 'active';
        }
      }
    }

    const retro = await RetroBoard.create({
      ...payload,
      approvedMembers,
      projectId: linkedProject ? linkedProject._id : (payload.projectId || null),
      projectKey: linkedProject ? linkedProject.key : (payload.projectKey || null),
      sprintId: targetSprint ? targetSprint.id : (payload.sprintId || null),
      sprintName: sprintLabel || (linkedProject?.activeSprint ? linkedProject.activeSprint.name.split(' - ')[0] : null),
      isProjectScoped: payload.isProjectScoped !== undefined ? payload.isProjectScoped : !!linkedProject,
      topics: formattedTopics,
      createdBy: userId,
    });

    if (linkedProject) {
      const exists = linkedProject.retrospectives.some(
        (r) => r.id === retro._id.toString() || r.shareToken === retro.shareToken
      );

      if (!exists) {
        linkedProject.retrospectives.unshift({
          id: retro._id.toString(),
          shareToken: retro.shareToken,
          title: retro.title,
          scheduledDate: retro.scheduledDate
            ? new Date(retro.scheduledDate).toISOString().split('T')[0]
            : new Date().toISOString().split('T')[0],
          startDate: retro.startDate
            ? new Date(retro.startDate).toISOString().split('T')[0]
            : null,
          endDate: retro.endDate
            ? new Date(retro.endDate).toISOString().split('T')[0]
            : null,
          status: retro.status || 'active',
          sprintName: sprintLabel || 'Sprint Active',
          topicsCount: retro.topics.length,
          cardsCount: 0,
          actionItemsCount: 0,
          actionItemsExported: false,
        });
      }

      await linkedProject.save();
    }

    return retro;
  }

  async getUserRetros(userOrId, filters = {}) {
    const userId = typeof userOrId === 'object' ? userOrId._id || userOrId.id : userOrId;
    const userRole = typeof userOrId === 'object' ? userOrId.role : null;
    const userEmail =
      typeof userOrId === 'object' && userOrId.email ? userOrId.email.toLowerCase().trim() : null;

    const conditions = [];

    if (userRole === 'admin' || isSuperAdmin(userEmail)) {
    } else {
      let memberProjectIds = [];
      if (userEmail) {
        try {
          const userProjects = await Project.find({
            isArchived: { $ne: true },
            $or: [
              { 'lead.email': { $regex: new RegExp(`^${userEmail}$`, 'i') } },
              { 'members.email': { $regex: new RegExp(`^${userEmail}$`, 'i') } },
            ],
          }).select('_id');
          memberProjectIds = userProjects.map((p) => p._id);
        } catch {}
      }

      const orConditions = [{ createdBy: userId }];

      if (memberProjectIds.length > 0) {
        orConditions.push({ projectId: { $in: memberProjectIds } });
      }

      if (userEmail) {
        const emailRegex = new RegExp(`^${userEmail}$`, 'i');
        orConditions.push({
          approvedMembers: { $in: [userEmail, emailRegex] },
          $or: [
            { projectId: null },
            { projectId: { $exists: false } },
            ...(memberProjectIds.length > 0 ? [{ projectId: { $in: memberProjectIds } }] : []),
          ],
        });
      }

      conditions.push({ $or: orConditions });
    }

    try {
      const activeProjects = await Project.find({ isArchived: { $ne: true } }).select('_id key').lean();
      const activeProjectIds = activeProjects.map((p) => p._id);
      const activeProjectKeys = activeProjects.map((p) => p.key).filter(Boolean);

      conditions.push({
        $or: [
          { projectId: { $in: activeProjectIds } },
          { projectKey: { $in: activeProjectKeys } },
          {
            $and: [
              { $or: [{ projectId: null }, { projectId: { $exists: false } }] },
              { $or: [{ projectKey: null }, { projectKey: { $exists: false } }, { projectKey: '' }] },
            ],
          },
        ],
      });
    } catch (projErr) {
      console.warn('[getAllRetrospectives] Failed to load active projects for orphan filtering:', projErr);
    }

    if (filters.status && filters.status !== 'all') {
      conditions.push({ status: filters.status });
    }

    if (filters.search && filters.search.trim()) {
      const searchRegex = { $regex: filters.search.trim(), $options: 'i' };
      conditions.push({
        $or: [
          { title: searchRegex },
          { description: searchRegex },
          { projectKey: searchRegex },
          { sprintName: searchRegex },
          { 'topics.title': searchRegex },
        ],
      });
    }

    const finalQuery =
      conditions.length === 0
        ? {}
        : conditions.length === 1
        ? conditions[0]
        : { $and: conditions };

    if (filters.page || (filters.limit && String(filters.limit).toLowerCase() !== 'all')) {
      const pageNum = Math.max(1, parseInt(filters.page, 10) || 1);
      const limitNum = Math.min(50, Math.max(1, parseInt(filters.limit, 10) || 9));
      const skip = (pageNum - 1) * limitNum;

      const [totalItems, retros] = await Promise.all([
        RetroBoard.countDocuments(finalQuery),
        RetroBoard.find(finalQuery)
          .populate('createdBy', 'name email')
          .populate('projectId', 'name key')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
      ]);

      const totalPages = Math.ceil(totalItems / limitNum) || 1;

      return {
        retros,
        pagination: {
          page: pageNum,
          limit: limitNum,
          totalItems,
          totalPages,
          hasNextPage: pageNum < totalPages,
          hasPrevPage: pageNum > 1,
        },
      };
    }

    const retros = await RetroBoard.find(finalQuery)
      .populate('createdBy', 'name email')
      .populate('projectId', 'name key')
      .sort({ createdAt: -1 })
      .lean();

    return retros;
  }

  buildSeedRetroData(identifier, retroLink, project, creatorId = null) {
    const isPgi13 = identifier === 'retro-pgi-13' || retroLink?.shareToken === 'retro-pgi-13';
    const isPgi14 = identifier === 'retro-pgi-14' || retroLink?.shareToken === 'retro-pgi-14';
    const isPgi12 = identifier === 'retro-pgi-12' || retroLink?.shareToken === 'retro-pgi-12';

    const title = retroLink?.title || (
      isPgi13 ? 'Sprint 13 Retro: Stripe 3DS V2' :
      isPgi14 ? 'Sprint 14 Mid-Cycle Sync' :
      isPgi12 ? 'Sprint 12 Post-Mortem & Flow' :
      `${project?.name || 'Agile Project'} - Retrospective`
    );

    const sprintName = retroLink?.sprintName || (
      isPgi13 ? 'Sprint 13' :
      isPgi14 ? 'Sprint 14 (Active)' :
      isPgi12 ? 'Sprint 12' :
      'Sprint Retrospective'
    );

    const topics = [
      { topicId: 'topic-1', title: 'What went well? 🚀', description: 'Celebrations, wins, and team velocity achievements', icon: 'smile', color: '#10B981', order: 0 },
      { topicId: 'topic-2', title: "What didn't go well?", description: 'Challenges, misses, or things that went wrong', icon: 'frown', color: '#F59E0B', order: 1 },
      { topicId: 'topic-3', title: 'What could be improved? ⚠️', description: 'Frictions, blockers, delays, or architectural debt', icon: 'frown', color: '#F43F5E', order: 2 },
      { topicId: 'topic-4', title: 'Action Items 🎯', description: 'Concrete backlog deliverables for the upcoming sprint', icon: 'target', color: '#0EA5E9', order: 3 },
    ];

    let cards = [];
    if (isPgi13) {
      cards = [
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-1',
          text: 'Stripe 3DS V2 challenge flow completed and tested cleanly with sandbox issuing banks.',
          author: 'Sarah Jenkins',
          authorEmail: 'sarah.j@retroflow.io',
          votes: 6,
          voters: ['sarah.j@retroflow.io', getSuperAdminEmail(), 'priya.s@retroflow.io'],
          createdAt: new Date(Date.now() - 12 * 86400000),
          updatedAt: new Date(Date.now() - 12 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-1',
          text: 'Webhook signature validation middleware added with zero false negatives.',
          author: 'Marcus Chen',
          authorEmail: 'marcus.c@retroflow.io',
          votes: 5,
          voters: ['marcus.c@retroflow.io', 'sarah.j@retroflow.io'],
          createdAt: new Date(Date.now() - 11 * 86400000),
          updatedAt: new Date(Date.now() - 11 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-1',
          text: 'Idempotency key caching prevents duplicate customer credit charges under network retries.',
          author: 'Gopal',
          authorEmail: getSuperAdminEmail(),
          votes: 8,
          voters: [getSuperAdminEmail(), 'priya.s@retroflow.io', 'marcus.c@retroflow.io'],
          createdAt: new Date(Date.now() - 10 * 86400000),
          updatedAt: new Date(Date.now() - 10 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-2',
          text: 'Sandbox environment experienced intermittent 504 timeouts from test card payment gateway.',
          author: 'Priya Sharma',
          authorEmail: 'priya.s@retroflow.io',
          votes: 4,
          voters: ['priya.s@retroflow.io', 'david.m@retroflow.io'],
          createdAt: new Date(Date.now() - 9 * 86400000),
          updatedAt: new Date(Date.now() - 9 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-2',
          text: 'End-to-end integration tests took 18 minutes to run in CI/CD pipeline, slowing down PR reviews.',
          author: 'Marcus Chen',
          authorEmail: 'marcus.c@retroflow.io',
          votes: 7,
          voters: ['marcus.c@retroflow.io', 'sarah.j@retroflow.io', 'david.m@retroflow.io'],
          createdAt: new Date(Date.now() - 8 * 86400000),
          updatedAt: new Date(Date.now() - 8 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-3',
          text: 'Split CI test pipeline into parallel matrix execution to reduce run to under 5 mins.',
          author: 'Marcus Chen',
          authorEmail: 'marcus.c@retroflow.io',
          votes: 5,
          voters: ['marcus.c@retroflow.io', getSuperAdminEmail()],
          createdAt: new Date(Date.now() - 7 * 86400000),
          updatedAt: new Date(Date.now() - 7 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-3',
          text: 'Update Stripe webhook secret rotation runbook in engineering documentation.',
          author: 'Sarah Jenkins',
          authorEmail: 'sarah.j@retroflow.io',
          votes: 4,
          voters: ['sarah.j@retroflow.io', 'priya.s@retroflow.io'],
          createdAt: new Date(Date.now() - 6 * 86400000),
          updatedAt: new Date(Date.now() - 6 * 86400000),
        },
      ];
    } else if (isPgi14) {
      cards = [
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-1',
          text: 'Webhook retry queue latency dropped by 45% after Redis connection pool optimizations.',
          author: 'Sarah Jenkins',
          authorEmail: 'sarah.j@retroflow.io',
          votes: 4,
          voters: ['sarah.j@retroflow.io', 'priya.s@retroflow.io'],
          createdAt: new Date(Date.now() - 3 * 86400000),
          updatedAt: new Date(Date.now() - 3 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-2',
          text: 'Need clearer alerting on DLQ (Dead Letter Queue) message overflows in staging.',
          author: 'Priya Sharma',
          authorEmail: 'priya.s@retroflow.io',
          votes: 5,
          voters: ['priya.s@retroflow.io', getSuperAdminEmail()],
          createdAt: new Date(Date.now() - 2 * 86400000),
          updatedAt: new Date(Date.now() - 2 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-3',
          text: 'Setup Slack webhook notification channel for unhandled refund failure webhooks.',
          author: 'Gopal',
          authorEmail: getSuperAdminEmail(),
          votes: 6,
          voters: [getSuperAdminEmail(), 'marcus.c@retroflow.io'],
          createdAt: new Date(Date.now() - 1 * 86400000),
          updatedAt: new Date(Date.now() - 1 * 86400000),
        },
      ];
    } else if (isPgi12) {
      cards = [
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-1',
          text: 'Zero downtime achieved during database migration to multi-currency schema.',
          author: 'Marcus Chen',
          authorEmail: 'marcus.c@retroflow.io',
          votes: 5,
          voters: ['marcus.c@retroflow.io', 'sarah.j@retroflow.io'],
          createdAt: new Date(Date.now() - 20 * 86400000),
          updatedAt: new Date(Date.now() - 20 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-2',
          text: 'Documentation on multi-currency exchange rate rounding rules was missing.',
          author: 'David Miller',
          authorEmail: 'david.m@retroflow.io',
          votes: 3,
          voters: ['david.m@retroflow.io'],
          createdAt: new Date(Date.now() - 19 * 86400000),
          updatedAt: new Date(Date.now() - 19 * 86400000),
        },
        {
          cardId: crypto.randomUUID(),
          topicId: 'topic-3',
          text: 'Publish currency rounding standard doc in team repository.',
          author: 'David Miller',
          authorEmail: 'david.m@retroflow.io',
          votes: 4,
          voters: ['david.m@retroflow.io', getSuperAdminEmail()],
          createdAt: new Date(Date.now() - 18 * 86400000),
          updatedAt: new Date(Date.now() - 18 * 86400000),
        },
      ];
    }

    const memberEmails = new Set();
    if (project?.lead?.email) memberEmails.add(project.lead.email.toLowerCase().trim());
    if (Array.isArray(project?.members)) {
      project.members.forEach((m) => {
        if (m.email) memberEmails.add(m.email.toLowerCase().trim());
      });
    }

    return {
      title,
      description: `Collaborative retrospective session for ${project?.name || 'Project'} (${project?.key || 'Agile'}).`,
      shareToken: retroLink?.shareToken || identifier,
      scheduledDate: retroLink?.scheduledDate ? new Date(retroLink.scheduledDate) : new Date(),
      status: retroLink?.status || 'active',
      approvalRequired: false,
      revealMode: false,
      votingLimit: 1,
      backgroundTheme: 'standard',
      topics,
      approvedMembers: Array.from(memberEmails),
      projectId: project?._id || null,
      projectKey: project?.key || null,
      sprintName,
      isProjectScoped: true,
      createdBy: creatorId || project?.createdBy || null,
      cards,
    };
  }

  async getRetroByIdOrToken(identifier, userId = null) {
    let query;
    if (identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)) {
      query = { _id: identifier };
    } else {
      query = { shareToken: identifier };
    }

    let retro = await RetroBoard.findOne(query).populate('createdBy', 'name email');

    if (!retro) {
      let linkedProject = await Project.findOne({
        $or: [
          { 'retrospectives.shareToken': identifier },
          { 'retrospectives.id': identifier },
        ],
      });

      if (linkedProject) {
        const retroLink = (linkedProject.retrospectives || []).find(
          (r) => r.shareToken === identifier || r.id === identifier
        );
        let creatorId = linkedProject.createdBy || userId;
        if (!creatorId) {
          const adminUser = await User.findOne({ $or: [{ role: 'admin' }, { email: getSuperAdminEmail() }] });
          creatorId = adminUser?._id || null;
        }
        const seedPayload = this.buildSeedRetroData(identifier, retroLink, linkedProject, creatorId);
        retro = await RetroBoard.create(seedPayload);
        retro = await RetroBoard.findById(retro._id).populate('createdBy', 'name email');
      }
    }

    if (!retro) {
      throw ApiError.notFound('Retrospective session not found.');
    }

    const retroObj = retro.toObject();
    let linkedProjectDoc = null;
    try {
      if (retro.projectId) {
        linkedProjectDoc = await Project.findById(retro.projectId).select('lead members key name sprints').lean();
      } else if (retro.projectKey) {
        linkedProjectDoc = await Project.findOne({ key: retro.projectKey }).select('lead members key name sprints').lean();
      } else {
        linkedProjectDoc = await Project.findOne({
          $or: [
            { 'retrospectives.shareToken': retro.shareToken },
            { 'retrospectives.id': retro._id.toString() },
          ],
        }).select('lead members key name sprints').lean();
      }

      if (linkedProjectDoc) {
        retroObj.project = linkedProjectDoc;

        const projectEmails = (linkedProjectDoc.members || []).map((m) => m.email?.toLowerCase().trim()).filter(Boolean);
        if (linkedProjectDoc.lead?.email) projectEmails.push(linkedProjectDoc.lead.email.toLowerCase().trim());

        let updatedApproved = false;
        projectEmails.forEach((email) => {
          if (!retro.approvedMembers.includes(email)) {
            retro.approvedMembers.push(email);
            updatedApproved = true;
          }
        });

        let cardsModified = false;
        const retroIdStr = retro._id ? retro._id.toString() : '';
        const shareTokenStr = retro.shareToken || '';

        if (Array.isArray(linkedProjectDoc.sprints)) {
          for (const sp of linkedProjectDoc.sprints) {
            if (!Array.isArray(sp.items)) continue;
            for (const item of sp.items) {
              const matchesSource =
                item.sourceRetroId === retroIdStr ||
                item.sourceRetroId === shareTokenStr ||
                (item.sourceRetroTitle && item.sourceRetroTitle === retro.title);

              if (matchesSource) {
                const targetCard = (retro.cards || []).find(
                  (c) =>
                    (item.cardId && (c.cardId === item.cardId || (c._id && c._id.toString() === item.cardId))) ||
                    (item.id && (c.cardId === item.id || (c._id && c._id.toString() === item.id))) ||
                    (c.text && item.title && c.text.trim().toLowerCase() === item.title.trim().toLowerCase())
                );

                if (targetCard) {
                  const hasAssignedDifference =
                    !targetCard.isExportedToActionItems ||
                    !targetCard.assignedSprintName ||
                    (item.assignee?.name && targetCard.assignedTo?.name !== item.assignee.name);

                  if (hasAssignedDifference) {
                    if (item.assignee) {
                      targetCard.assignedTo = item.assignee;
                    }
                    targetCard.assignedSprintName = sp.name;
                    targetCard.isExportedToActionItems = true;
                    cardsModified = true;
                  }
                }
              }
            }
          }
        }

        if (cardsModified) {
          retro.markModified('cards');
        }

        if (updatedApproved || cardsModified) {
          await retro.save();
          retroObj.cards = retro.cards;
        }
      }
    } catch (syncErr) {
      console.warn('[getRetroByIdOrToken] Failed to sync project details or action items:', syncErr);
    }

    return retroObj;
  }

  async updateRetro(retroId, currentUser, payload) {
    let query;
    if (typeof retroId === 'string' && retroId.length === 24 && /^[0-9a-fA-F]{24}$/.test(retroId)) {
      query = { _id: retroId };
    } else {
      query = { $or: [{ _id: retroId }, { shareToken: retroId }] };
    }

    let retro = await RetroBoard.findOne(query);

    if (!retro) {
      const linkedProject = await Project.findOne({
        $or: [
          { 'retrospectives.shareToken': retroId },
          { 'retrospectives.id': retroId },
        ],
      });

      if (linkedProject) {
        const retroLink = (linkedProject.retrospectives || []).find(
          (r) => r.shareToken === retroId || r.id === retroId
        );
        let creatorId = linkedProject.createdBy || (currentUser?._id || currentUser);
        if (!creatorId) {
          const adminUser = await User.findOne({ $or: [{ role: 'admin' }, { email: getSuperAdminEmail() }] });
          creatorId = adminUser?._id || null;
        }
        const seedPayload = this.buildSeedRetroData(retroId, retroLink, linkedProject, creatorId);
        retro = await RetroBoard.create(seedPayload);
      }
    }

    if (!retro) {
      throw ApiError.notFound('Retrospective session not found.');
    }

    const userId = (currentUser?._id || currentUser || '').toString();
    const userRole = (currentUser?.role || '').toLowerCase();
    const userEmail = (currentUser?.email || '').toLowerCase().trim();

    const isAdmin =
      userRole === 'admin' ||
      isSuperAdmin(userEmail);

    const isCreator =
      retro.createdBy &&
      (retro.createdBy.toString() === userId ||
       (retro.createdBy._id && retro.createdBy._id.toString() === userId));

    let hasProjectPermission = false;
    let linkedProjectDoc = null;
    if (retro.projectId || retro.projectKey) {
      try {
        const project = await Project.findOne(
          retro.projectId ? { _id: retro.projectId } : { key: retro.projectKey }
        ).lean();

        if (project) {
          const isProjectLead = project.lead?.email?.toLowerCase().trim() === userEmail;
          const isProjectMgr = project.members?.some(
            (m) => m.email?.toLowerCase().trim() === userEmail && (m.role === 'Manager' || m.role === 'Project Lead')
          );
          const isProjectMember = project.members?.some(
            (m) => m.email?.toLowerCase().trim() === userEmail
          );
          if (isProjectLead || isProjectMgr || isProjectMember) {
            hasProjectPermission = true;
          }
          linkedProjectDoc = project;
        }
      } catch (err) {
        console.warn('[updateRetro] Project permission check error:', err);
      }
    }

    const isApprovedParticipant =
      retro.approvedMembers && userEmail &&
      retro.approvedMembers.map((e) => e.toLowerCase().trim()).includes(userEmail);

    if (!isAdmin && !isCreator && !hasProjectPermission && !isApprovedParticipant) {
      throw ApiError.forbidden('Retrospective session not found or you do not have permission to edit it.');
    }

    if (retro.status === 'completed' && payload.status !== 'active') {
      throw ApiError.forbidden('Closed or completed retrospective sessions cannot be edited.');
    }

    // Dynamic permissions for project retros: status change = "retros.end_session", other edits = "retros.update".
    const isStatusChange = Boolean(payload.status && payload.status !== retro.status);
    const otherFields = Object.keys(payload || {}).filter((k) => k !== 'status');
    if (linkedProjectDoc && !isAdmin && !isCreator) {
      if (isStatusChange && !(await permissionService.hasProjectPermission(linkedProjectDoc, currentUser, 'retros.end_session'))) {
        throw ApiError.forbidden('Permission denied: Your role cannot complete or reopen retrospectives in this project.');
      }
      if (otherFields.length > 0 && !(await permissionService.hasProjectPermission(linkedProjectDoc, currentUser, 'retros.update'))) {
        throw ApiError.forbidden('Permission denied: Your role cannot edit retrospectives in this project.');
      }
    } else if (isStatusChange && !isAdmin && !isCreator) {
      throw ApiError.forbidden('Permission denied: Only the session creator or a Workspace Admin can complete or reopen this retrospective.');
    }

    if (payload.topics) {
      payload.topics = payload.topics.map((t, idx) => ({
        topicId: t.topicId || crypto.randomUUID(),
        title: t.title.trim(),
        description: t.description ? t.description.trim() : '',
        icon: t.icon || 'smile',
        color: t.color || '#10B981',
        order: typeof t.order === 'number' ? t.order : idx,
      }));

      const updatedTopicIds = new Set(payload.topics.map((t) => t.topicId));
      if (Array.isArray(retro.cards)) {
        retro.cards = retro.cards.filter((card) => updatedTopicIds.has(card.topicId));
      }
    }

    const wasCompleted = retro.status === 'completed';
    Object.assign(retro, payload);

    // When a retro is ended/completed, record today as its actual endDate so the next retro starts the following day.
    if (!wasCompleted && retro.status === 'completed' && payload.endDate === undefined) {
      const todayStr = new Date().toISOString().split('T')[0];
      const todayDate = new Date(`${todayStr}T00:00:00.000Z`);
      retro.endDate = todayDate;
      if (retro.startDate) {
        const startStr = new Date(retro.startDate).toISOString().split('T')[0];
        if (startStr > todayStr) {
          retro.startDate = todayDate;
        }
      }
    }

    await retro.save();

    if (retro.projectId || retro.projectKey) {
      try {
        const pQuery = retro.projectId
          ? (mongoose.Types.ObjectId.isValid(retro.projectId)
              ? { $or: [{ _id: retro.projectId }, { key: String(retro.projectId).toUpperCase() }] }
              : { key: String(retro.projectId).toUpperCase() })
          : { key: String(retro.projectKey).toUpperCase() };

        const linkedProject = await Project.findOne(pQuery);
        if (linkedProject) {
          const retroStartStr = retro.startDate ? new Date(retro.startDate).toISOString().split('T')[0] : null;
          const retroEndStr = retro.endDate ? new Date(retro.endDate).toISOString().split('T')[0] : null;

          let sprintNum = 1;
          const sMatch = (retro.sprintName || retro.title || '').match(/\d+/);
          if (sMatch) sprintNum = parseInt(sMatch[0], 10);

          // 1. Sync in retrospectives array
          let retroItem = (linkedProject.retrospectives || []).find(
            (r) =>
              (r.shareToken && r.shareToken === retro.shareToken) ||
              (r.id && (r.id === retro._id.toString() || r.id === retro.id))
          );
          if (!retroItem) {
            retroItem = (linkedProject.retrospectives || []).find((r) => {
              const m = (r.sprintName || r.title || '').match(/\d+/);
              return m && parseInt(m[0], 10) === sprintNum;
            });
          }

          if (retroItem) {
            retroItem.title = retro.title;
            retroItem.scheduledDate = retro.scheduledDate;
            retroItem.startDate = retroStartStr;
            retroItem.endDate = retroEndStr;
            retroItem.status = retro.status;
            if (retro.sprintName) retroItem.sprintName = retro.sprintName;
            linkedProject.markModified('retrospectives');
          }

          // 2. Sync in sprints array
          const matchingSprint = (linkedProject.sprints || []).find(
            (s) => s.number === sprintNum || (s.name && s.name.toLowerCase().startsWith(`sprint ${sprintNum}`))
          );
          if (matchingSprint) {
            if (retroStartStr) matchingSprint.startDate = retroStartStr;
            if (retroEndStr) matchingSprint.endDate = retroEndStr;
            if (matchingSprint.startDate && matchingSprint.endDate) {
              const sEnd = new Date(matchingSprint.endDate).getTime();
              const sStart = new Date(matchingSprint.startDate).getTime();
              const totalDays = Math.max(1, Math.ceil((sEnd - sStart) / 86400000));
              const rawRemaining = Math.ceil((sEnd - Date.now()) / 86400000);
              matchingSprint.daysLeft = matchingSprint.status === 'completed' ? 0 : Math.max(0, Math.min(totalDays, rawRemaining));
            }
            if (retro.status === 'completed' && matchingSprint.status !== 'completed') {
              matchingSprint.status = 'completed';
              matchingSprint.daysLeft = 0;
            } else if (retro.status === 'active' && matchingSprint.status !== 'active') {
              matchingSprint.status = 'active';
            }
            linkedProject.markModified('sprints');
          }

          await linkedProject.save();

          // Full sync with helper to keep action counts and timeline dynamic
          await projectService.syncProjectRetrospectives(linkedProject);
        }
      } catch (err) {
        console.warn('[updateRetro] Project sync warning:', err);
      }
    }

    return retro;
  }

  async deleteRetro(retroId, currentUser) {
    const userId = currentUser?._id || currentUser;
    const userRole = (currentUser?.role || '').toLowerCase();
    const userEmail = (currentUser?.email || '').toLowerCase().trim();

    const isAdmin =
      userRole === 'admin' ||
      isSuperAdmin(userEmail);

    let deleteQuery;
    if (typeof retroId === 'string' && retroId.length === 24 && /^[0-9a-fA-F]{24}$/.test(retroId)) {
      deleteQuery = { _id: retroId };
    } else {
      deleteQuery = { $or: [{ _id: retroId }, { shareToken: retroId }] };
    }

    // Admins, the retro's creator, or anyone whose role has "retros.delete" in the retro's project.
    let canDeleteAny = isAdmin;
    if (!canDeleteAny) {
      const existing = await RetroBoard.findOne(deleteQuery, 'projectId projectKey shareToken').lean();
      const project = existing ? await resolveLinkedProject(existing) : null;
      if (project) {
        canDeleteAny = await permissionService.hasProjectPermission(project, currentUser, 'retros.delete');
      }
    }

    let retro;
    if (canDeleteAny) {
      retro = await RetroBoard.findOneAndDelete(deleteQuery);
    } else {
      retro = await RetroBoard.findOneAndDelete({ ...deleteQuery, createdBy: userId });
    }

    if (!retro) {
      throw ApiError.notFound('Retrospective session not found or you do not have permission to delete it.');
    }

    try {
      const tokensToRemove = [
        retro._id ? retro._id.toString() : null,
        retro.shareToken,
        retroId,
      ].filter(Boolean);

      await Project.updateMany(
        {
          $or: [
            { 'retrospectives.id': { $in: tokensToRemove } },
            { 'retrospectives.shareToken': { $in: tokensToRemove } },
          ],
        },
        {
          $pull: {
            retrospectives: {
              $or: [
                { id: { $in: tokensToRemove } },
                { shareToken: { $in: tokensToRemove } },
              ],
            },
          },
        }
      );
    } catch (err) {
      console.warn('[RetroService] Error cascading retro delete to projects:', err.message);
    }

    await purgeRetroActionItems([retro._id, retro.shareToken, retroId], retro.cards);

    return { id: retroId, deleted: true };
  }

  async inviteTeammate(retroId, currentUser, { email, message }) {
    let query;
    if (typeof retroId === 'string' && retroId.length === 24 && /^[0-9a-fA-F]{24}$/.test(retroId)) {
      query = { _id: retroId };
    } else {
      query = { $or: [{ _id: retroId }, { shareToken: retroId }] };
    }

    const retro = await RetroBoard.findOne(query).populate('createdBy', 'name email');

    if (!retro) {
      throw ApiError.notFound('Retrospective session not found or you do not have permission to invite teammates.');
    }

    const userId = (currentUser?._id || currentUser || '').toString();
    const userRole = (currentUser?.role || '').toLowerCase();
    const userEmail = (currentUser?.email || '').toLowerCase().trim();

    const isAdmin = userRole === 'admin' || isSuperAdmin(userEmail);

    const isCreator =
      retro.createdBy &&
      (retro.createdBy.toString() === userId ||
       (retro.createdBy._id && retro.createdBy._id.toString() === userId));

    let hasProjectPermission = false;
    if (retro.projectId || retro.projectKey) {
      try {
        const project = await Project.findOne(
          retro.projectId ? { _id: retro.projectId } : { key: retro.projectKey }
        ).lean();

        if (project) {
          hasProjectPermission = await permissionService.hasProjectPermission(project, currentUser, 'retros.share');
        }
      } catch (err) {}
    }

    if (!isAdmin && !isCreator && !hasProjectPermission) {
      throw ApiError.forbidden('Permission denied: Your role cannot invite teammates to this retrospective.');
    }

    // Completed retros are read-only: no new members can be invited.
    if (retro.status === 'completed') {
      throw ApiError.badRequest('Completed retros cannot accept new invites.');
    }

    const normalizedEmail = email.toLowerCase().trim();

    if (!isAllowedCompanyEmail(normalizedEmail)) {
      throw ApiError.badRequest('Only official @digiflux.io or @internal.digiflux.io emails are allowed for invitations.');
    }

    if (!retro.approvedMembers.includes(normalizedEmail)) {
      retro.approvedMembers.push(normalizedEmail);
      await retro.save();
    }

    const magicToken = jwt.sign(
      {
        email: normalizedEmail,
        shareToken: retro.shareToken,
        retroId: retro._id.toString(),
        role: 'developer',
        purpose: 'retro_magic_invite',
      },
      env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    const clientUrl = (env.CLIENT_URL && !env.CLIENT_URL.includes('localhost'))
      ? env.CLIENT_URL
      : 'https://retro.digiflux.click';
    const inviteUrl = `${clientUrl}/retro/${retro.shareToken}?invite=${magicToken}`;
    const senderName = retro.createdBy?.name || 'Your Workspace Admin';

    const htmlContent = emailService.getRetroInvitationTemplate({
      retroTitle: retro.title,
      inviteUrl,
      senderName,
      description: retro.description,
      customMessage: message,
      topics: retro.topics,
      isMagicInvite: true,
      recipientEmail: normalizedEmail,
    });

    console.log(`\n📬 [Retro Magic Invitation Email dispatched to ${normalizedEmail}] for Session "${retro.title}" (${inviteUrl})\n`);

    await emailService.sendEmail({
      to: normalizedEmail,
      subject: `Invitation: Join "${retro.title}" Retrospective (1-Click Magic Entry)`,
      htmlContent,
    });

    return {
      success: true,
      email: normalizedEmail,
      shareToken: retro.shareToken,
      magicToken,
      inviteUrl,
      message: `Invitation email sent successfully to ${normalizedEmail}`,
    };
  }

  async verifyMagicInvite(shareToken, magicToken) {
    if (!magicToken) {
      throw ApiError.badRequest('Magic invite token is required');
    }

    let decoded;
    try {
      decoded = jwt.verify(magicToken, env.JWT_SECRET);
    } catch (err) {
      throw ApiError.unauthorized('Invalid or expired magic invitation link. Please request a new invitation.');
    }

    if (decoded.purpose !== 'retro_magic_invite') {
      throw ApiError.unauthorized('Invalid token purpose.');
    }

    if (decoded.shareToken !== shareToken) {
      throw ApiError.badRequest('This invitation link is not for this retrospective session.');
    }

    const retro = await RetroBoard.findOne({ shareToken }).select(
      '_id title shareToken status approvedMembers createdBy projectId projectKey'
    );
    if (!retro) {
      throw ApiError.notFound('Retrospective session not found.');
    }

    const normalizedEmail = decoded.email?.toLowerCase().trim();
    if (!normalizedEmail) {
      throw ApiError.badRequest('Invalid token payload: missing email.');
    }
    if (!isAllowedCompanyEmail(normalizedEmail)) {
      throw ApiError.forbidden('Only official @digiflux.io or @internal.digiflux.io emails can accept invitations.');
    }

    const isApproved =
      Array.isArray(retro.approvedMembers) &&
      retro.approvedMembers.some((e) => e && e.toLowerCase().trim() === normalizedEmail);

    if (!isApproved) {
      throw ApiError.forbidden(
        `This invitation link is not authorized for "${normalizedEmail}". Please request an invitation from the Manager.`
      );
    }

    let linkedProject = null;
    let assignedRole = 'Developer';

    if (retro.projectId || retro.projectKey) {
      const idOrKey = retro.projectId || retro.projectKey;
      const isValidObjectId = mongoose.Types.ObjectId.isValid(idOrKey);
      linkedProject = await Project.findOne(
        isValidObjectId
          ? { $or: [{ _id: idOrKey }, { key: String(idOrKey).toUpperCase() }] }
          : { key: String(idOrKey).toUpperCase() }
      );

      if (linkedProject) {
        const isLead = linkedProject.lead?.email?.toLowerCase().trim() === normalizedEmail;
        const matchedMember = linkedProject.members?.find(
          (m) => m.email?.toLowerCase().trim() === normalizedEmail
        );

        if (isLead) {
          assignedRole = 'Project Lead';
        } else if (matchedMember) {
          assignedRole = matchedMember.role || 'Developer';
        }
      }
    }

    const guestId = `guest-${crypto.randomUUID().slice(0, 8)}`;
    const guestName = normalizedEmail
      .split('@')[0]
      .replace(/[._]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const token = generateToken(
      {
        id: guestId,
        name: guestName,
        email: normalizedEmail,
        role: assignedRole.toLowerCase(),
        isGuest: true,
      },
      '7d'
    );

    return {
      valid: true,
      token,
      email: normalizedEmail,
      name: guestName,
      shareToken: retro.shareToken,
      retroId: retro._id,
      retroTitle: retro.title,
      role: assignedRole,
      isGuest: true,
      project: linkedProject
        ? {
            id: linkedProject._id.toString(),
            key: linkedProject.key,
            name: linkedProject.name,
          }
        : null,
    };
  }

  async joinParticipant(shareToken, { name, email }) {
    if (!name || !name.trim()) {
      throw ApiError.badRequest('Display name is required to join retrospective');
    }

    const trimmedName = name.trim();
    const normalizedEmail = email ? email.toLowerCase().trim() : '';
    if (!normalizedEmail) {
      throw ApiError.badRequest('Valid email address is required to join this retrospective session.');
    }
    if (!isAllowedCompanyEmail(normalizedEmail)) {
      throw ApiError.forbidden('Only official @digiflux.io or @internal.digiflux.io emails can join retrospective sessions.');
    }

    const retro = await RetroBoard.findOne({ shareToken });
    if (!retro) {
      throw ApiError.notFound('Retrospective session not found.');
    }

    let linkedProject = null;
    let assignedRole = 'Developer';

    if (retro.projectId || retro.projectKey) {
      const idOrKey = retro.projectId || retro.projectKey;
      const isValidObjectId = mongoose.Types.ObjectId.isValid(idOrKey);
      linkedProject = await Project.findOne(
        isValidObjectId
          ? { $or: [{ _id: idOrKey }, { key: String(idOrKey).toUpperCase() }] }
          : { key: String(idOrKey).toUpperCase() }
      );

      if (linkedProject && normalizedEmail) {
        const isLead = linkedProject.lead?.email?.toLowerCase().trim() === normalizedEmail;
        const matchedMember = linkedProject.members?.find(
          (m) => m.email?.toLowerCase().trim() === normalizedEmail
        );

        if (isLead) {
          assignedRole = 'Project Lead';
        } else if (matchedMember) {
          assignedRole = matchedMember.role || 'Developer';
        }
      }
    }

    const isApproved =
      Array.isArray(retro.approvedMembers) &&
      retro.approvedMembers.some(
        (e) => e && e.toLowerCase().trim() === normalizedEmail
      );

    let isLeadOrAdmin = false;
    if (linkedProject) {
      isLeadOrAdmin =
        linkedProject.lead?.email?.toLowerCase().trim() === normalizedEmail ||
        (Array.isArray(linkedProject.members) &&
          linkedProject.members.some(
            (m) =>
              m.email?.toLowerCase().trim() === normalizedEmail &&
              (m.role?.toLowerCase() === 'manager' || m.role?.toLowerCase() === 'admin')
          ));
    }

    const userAccount = await User.findOne({ email: normalizedEmail }).select('role');
    const isWorkspaceAdmin = userAccount && userAccount.role === 'admin';

    if (!isApproved && !isLeadOrAdmin && !isWorkspaceAdmin) {
      throw ApiError.forbidden(
        `Access Denied: "${normalizedEmail}" is not invited to this retrospective session. Only users invited by the Admin or Manager can join.`
      );
    }

    if (!Array.isArray(retro.attendees)) {
      retro.attendees = [];
    }
    const existingAttendee = retro.attendees.find(
      (a) => a.email?.toLowerCase().trim() === normalizedEmail
    );
    if (existingAttendee) {
      existingAttendee.lastActiveAt = new Date();
      existingAttendee.name = trimmedName || existingAttendee.name;
      existingAttendee.role = assignedRole || existingAttendee.role;
    } else {
      retro.attendees.push({
        userId: `guest-${crypto.randomUUID().slice(0, 8)}`,
        name: trimmedName,
        email: normalizedEmail,
        role: assignedRole,
        joinedAt: new Date(),
        lastActiveAt: new Date(),
      });
    }

    await retro.save();

    const guestId = `guest-${crypto.randomUUID().slice(0, 8)}`;
    const userRole = assignedRole;

    const token = generateToken(
      {
        id: guestId,
        name: trimmedName,
        email: normalizedEmail,
        role: userRole.toLowerCase(),
        isGuest: true,
      },
      '7d'
    );

    const userProfile = {
      id: guestId,
      name: trimmedName,
      email: normalizedEmail,
      role: userRole,
      isGuest: true,
    };

    return {
      token,
      user: userProfile,
      project: linkedProject
        ? {
            id: linkedProject._id.toString(),
            key: linkedProject.key,
            name: linkedProject.name,
          }
        : null,
      retro: {
        id: retro._id.toString(),
        shareToken: retro.shareToken,
        title: retro.title,
        projectId: retro.projectId?.toString() || linkedProject?._id.toString() || null,
        projectKey: retro.projectKey || linkedProject?.key || null,
        sprintName: retro.sprintName || null,
      },
    };
  }

  async addCard(identifier, { topicId, text, author, authorEmail }, user = null) {
    if (!topicId || !text?.trim()) {
      throw ApiError.badRequest('Topic ID and text are required');
    }

    const query = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier }
      : { shareToken: identifier };

    // Signed-in users need "cards.create" (guests joining via invite link are not role-based).
    if (user) {
      const board = await RetroBoard.findOne(query, 'projectId projectKey shareToken').lean();
      if (board && !(await permissionService.hasBoardPermission(await resolveLinkedProject(board), user, 'cards.create'))) {
        throw ApiError.forbidden('Permission denied: Your role cannot add cards.');
      }
    }

    const newCard = {
      cardId: crypto.randomUUID(),
      topicId,
      text: text.trim(),
      author: (author || 'Developer').trim(),
      authorEmail: authorEmail || '',
      votes: 0,
      voters: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const retro = await RetroBoard.findOneAndUpdate(
      query,
      { $push: { cards: newCard } },
      { new: true }
    );

    if (!retro) {
      throw ApiError.notFound('Retrospective session not found');
    }

    if (retro.shareToken) {
      projectService.syncRetroBoardToProjects(retro.shareToken).catch(() => {});
    }

    return newCard;
  }

  async updateCard(identifier, cardId, { text, assignedTo }, user = null) {
    if (!cardId) {
      throw ApiError.badRequest('Card ID is required');
    }
    if (text === undefined && assignedTo === undefined) {
      throw ApiError.badRequest('Either text or assignedTo is required');
    }

    const boardQuery = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier }
      : { shareToken: identifier };

    const retroBoardDoc = await RetroBoard.findOne(boardQuery).populate('projectId');
    if (!retroBoardDoc) {
      throw ApiError.notFound('Retrospective session not found');
    }

    const targetCard = retroBoardDoc.cards.find(
      (c) => c.cardId === cardId || (c._id && c._id.toString() === cardId)
    );
    if (!targetCard) {
      throw ApiError.notFound('Card or retrospective session not found');
    }

    if (user) {
      const userEmail = (user.email || '').toLowerCase().trim();
      const targetEmail = (targetCard.authorEmail || '').toLowerCase().trim();
      const targetAuthor = (targetCard.author || '').toLowerCase().trim();
      const userName = (user.name || '').toLowerCase().trim();

      const isAuthor =
        Boolean(userEmail && targetEmail && userEmail === targetEmail) ||
        Boolean(!targetEmail && targetAuthor && userName && userName === targetAuthor);

      const isOwner =
        user.role === 'admin' ||
        isSuperAdmin(userEmail) ||
        userEmail === retroBoardDoc.facilitatorEmail?.toLowerCase().trim();
      const boardProject = await resolveLinkedProject(retroBoardDoc);
      const can = async (key) => isOwner || permissionService.hasBoardPermission(boardProject, user, key);

      if (text !== undefined) {
        const allowed = isAuthor ? await can('cards.update') : await can('cards.edit_others');
        if (!allowed) {
          throw ApiError.forbidden(
            isAuthor ? 'Permission denied: Your role cannot edit cards.' : "Permission denied: Your role cannot edit other people's cards."
          );
        }
      }
      if (assignedTo !== undefined && !(await can('cards.assign'))) {
        throw ApiError.forbidden('Permission denied: Your role cannot assign action items.');
      }
    }

    const updatedTime = new Date();
    const setUpdates = {
      'cards.$.updatedAt': updatedTime,
    };

    let trimmedText = targetCard.text;
    if (text !== undefined && text !== null) {
      trimmedText = text.trim();
      setUpdates['cards.$.text'] = trimmedText;
    }

    if (assignedTo !== undefined) {
      const formattedAssignee = (assignedTo && assignedTo.name) ? {
        name: assignedTo.name.trim(),
        email: (assignedTo.email || '').trim().toLowerCase(),
        avatar: assignedTo.avatar || assignedTo.name.trim().slice(0, 2).toUpperCase(),
      } : undefined;
      setUpdates['cards.$.assignedTo'] = formattedAssignee;
      targetCard.assignedTo = formattedAssignee;
      if (formattedAssignee && user) {
        setUpdates['cards.$.givenBy'] = (user.name || user.email?.split('@')[0] || '').trim() || null;
      }
    }

    const query = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier, 'cards.cardId': cardId }
      : { shareToken: identifier, 'cards.cardId': cardId };

    const retro = await RetroBoard.findOneAndUpdate(
      query,
      { $set: setUpdates },
      { new: true }
    );

    if (assignedTo !== undefined) {
      await projectService.syncCardAssigneeToSprint(identifier, cardId, assignedTo, setUpdates['cards.$.givenBy']);
    }

    if (retro?.shareToken) {
      projectService.syncRetroBoardToProjects(retro.shareToken).catch(() => {});
    }

    return {
      cardId,
      text: trimmedText,
      assignedTo: targetCard.assignedTo,
      updatedAt: updatedTime,
    };
  }

  async moveCard(identifier, cardId, { topicId }, user = null) {
    if (!cardId || !topicId) {
      throw ApiError.badRequest('Card ID and target Topic ID are required');
    }

    const boardQuery =
      identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
        ? { _id: identifier }
        : { shareToken: identifier };

    const existingBoard = await RetroBoard.findOne(boardQuery).populate('projectId').lean();
    if (!existingBoard) {
      throw ApiError.notFound('Retrospective session not found');
    }

    if (user) {
      const email = (user.email || '').toLowerCase().trim();
      const role = (user.role || '').toLowerCase().trim();

      const isWsAdmin =
        role === 'admin' ||
        isSuperAdmin(email);

      let isManagerOrAdmin =
        isWsAdmin;

      if (!isManagerOrAdmin && existingBoard.createdBy) {
        const createdById =
          typeof existingBoard.createdBy === 'object'
            ? String(existingBoard.createdBy._id || existingBoard.createdBy.id || '')
            : String(existingBoard.createdBy);
        const createdByEmail =
          typeof existingBoard.createdBy === 'object'
            ? (existingBoard.createdBy.email || '').toLowerCase().trim()
            : '';
        if (
          (user._id && createdById === String(user._id)) ||
          (user.id && createdById === String(user.id)) ||
          (email && createdByEmail === email)
        ) {
          isManagerOrAdmin = true;
        }
      }

      const linkedProject = await resolveLinkedProject(existingBoard);

      if (!isManagerOrAdmin) {
        isManagerOrAdmin = await permissionService.hasBoardPermission(linkedProject, user, 'cards.move');
      }

      if (!isManagerOrAdmin) {
        throw ApiError.forbidden(
          'Permission denied: Your role cannot move cards between questions.'
        );
      }
    }

    const query =
      identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
        ? { _id: identifier, 'cards.cardId': cardId }
        : { shareToken: identifier, 'cards.cardId': cardId };

    const updatedTime = new Date();

    const retro = await RetroBoard.findOneAndUpdate(
      query,
      {
        $set: {
          'cards.$.topicId': topicId,
          'cards.$.updatedAt': updatedTime,
        },
      },
      { new: true }
    );

    if (!retro) {
      throw ApiError.notFound('Card not found in retrospective session');
    }

    if (retro.shareToken) {
      projectService.syncRetroBoardToProjects(retro.shareToken).catch(() => {});
    }

    return { cardId, topicId, updatedAt: updatedTime };
  }

  async reorderCards(identifier, topicId, cardIds, user = null) {
    if (!topicId || !Array.isArray(cardIds)) {
      throw ApiError.badRequest('Topic ID and ordered cardIds array are required');
    }

    const query = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier }
      : { shareToken: identifier };

    const retro = await RetroBoard.findOne(query).populate('projectId');
    if (!retro) {
      throw ApiError.notFound('Retrospective session not found');
    }

    if (user) {
      const email = (user.email || '').toLowerCase().trim();
      const role = (user.role || '').toLowerCase().trim();

      const isWsAdmin =
        role === 'admin' ||
        isSuperAdmin(email);

      let isManagerOrAdmin =
        isWsAdmin;

      if (!isManagerOrAdmin && retro.createdBy) {
        const createdById =
          typeof retro.createdBy === 'object'
            ? String(retro.createdBy._id || retro.createdBy.id || '')
            : String(retro.createdBy);
        const createdByEmail =
          typeof retro.createdBy === 'object'
            ? (retro.createdBy.email || '').toLowerCase().trim()
            : '';
        if (
          (user._id && createdById === String(user._id)) ||
          (user.id && createdById === String(user.id)) ||
          (email && createdByEmail === email)
        ) {
          isManagerOrAdmin = true;
        }
      }

      const linkedProject = await resolveLinkedProject(retro);

      if (!isManagerOrAdmin) {
        isManagerOrAdmin = await permissionService.hasBoardPermission(linkedProject, user, 'cards.move');
      }

      if (!isManagerOrAdmin) {
        throw ApiError.forbidden(
          'Permission denied: Only Admin and Manager can reorder cards.'
        );
      }
    }

    const topicCards = (retro.cards || []).filter((c) => c.topicId === topicId);
    const cardMap = new Map();
    topicCards.forEach((c) => {
      cardMap.set(c.cardId, c);
    });

    const orderedTopicCards = [];
    cardIds.forEach((id, idx) => {
      const card = cardMap.get(id);
      if (card) {
        card.order = idx;
        orderedTopicCards.push(card);
        cardMap.delete(id);
      }
    });

    cardMap.forEach((card) => {
      card.order = orderedTopicCards.length;
      orderedTopicCards.push(card);
    });

    let topicIndex = 0;
    retro.cards = retro.cards.map((c) => {
      if (c.topicId === topicId) {
        return orderedTopicCards[topicIndex++] || c;
      }
      return c;
    });

    retro.markModified('cards');
    await retro.save();

    return { topicId, cardIds };
  }

  async deleteCard(identifier, cardId, user = null) {
    if (!cardId) {
      throw ApiError.badRequest('Card ID is required');
    }

    const cardQuery = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier, 'cards.cardId': cardId }
      : { shareToken: identifier, 'cards.cardId': cardId };

    if (user) {
      const existing = await RetroBoard.findOne(cardQuery, { createdBy: 1, projectId: 1, projectKey: 1, 'cards.$': 1 })
        .populate('projectId')
        .lean();

      if (!existing || !existing.cards || existing.cards.length === 0) {
        throw ApiError.notFound('Card or retrospective session not found');
      }

      const targetCard = existing.cards[0];
      const targetEmail = (targetCard.authorEmail || '').toLowerCase().trim();
      const userEmail = (user.email || '').toLowerCase().trim();
      const targetAuthor = (targetCard.author || '').toLowerCase().trim();
      const userName = (user.name || '').toLowerCase().trim();

      const isAuthor =
        Boolean(userEmail && targetEmail && userEmail === targetEmail) ||
        Boolean(!targetEmail && targetAuthor && userName && userName === targetAuthor);

      const email = userEmail;
      const role = (user.role || '').toLowerCase().trim();
      let isManagerOrAdmin =
        role === 'admin' ||
        isSuperAdmin(email);

      if (!isManagerOrAdmin && existing.createdBy) {
        const createdById = typeof existing.createdBy === 'object' ? String(existing.createdBy._id || existing.createdBy.id || '') : String(existing.createdBy);
        const createdByEmail = typeof existing.createdBy === 'object' ? (existing.createdBy.email || '').toLowerCase().trim() : '';
        if ((user._id && createdById === String(user._id)) || (user.id && createdById === String(user.id)) || (email && createdByEmail === email)) {
          isManagerOrAdmin = true;
        }
      }

      const linkedProject = await resolveLinkedProject(existing);

      if (!isManagerOrAdmin) {
        isManagerOrAdmin = await permissionService.hasBoardPermission(linkedProject, user, 'cards.delete_others');
      }

      if (!isManagerOrAdmin) {
        if (!isAuthor) {
          throw ApiError.forbidden("Permission denied: Your role cannot delete other people's cards.");
        }
        if (!(await permissionService.hasBoardPermission(linkedProject, user, 'cards.delete'))) {
          throw ApiError.forbidden('Permission denied: Your role cannot delete cards.');
        }
      }
    }

    const query = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier }
      : { shareToken: identifier };

    const retro = await RetroBoard.findOneAndUpdate(
      query,
      { $pull: { cards: { cardId } } },
      { new: true }
    );

    if (!retro) {
      throw ApiError.notFound('Retrospective session not found');
    }

    if (retro.shareToken) {
      projectService.syncRetroBoardToProjects(retro.shareToken).catch(() => {});
    }

    return { success: true, cardId, shareToken: retro.shareToken };
  }

  async voteCard(identifier, cardId, voter = null, voterEmail = null) {
    if (!cardId) {
      throw ApiError.badRequest('Card ID is required');
    }

    const query = identifier.length === 24 && /^[0-9a-fA-F]{24}$/.test(identifier)
      ? { _id: identifier }
      : { shareToken: identifier };

    const voterName = (voter || 'Developer').trim();
    const normalizedEmail = (voterEmail || '').toLowerCase().trim();
    const voterIdentifier = normalizedEmail || voterName;

    const cardDoc = await RetroBoard.findOne(
      { ...query, 'cards.cardId': cardId },
      { 'cards.$': 1 }
    ).lean();

    if (!cardDoc || !cardDoc.cards || cardDoc.cards.length === 0) {
      throw ApiError.notFound('Card not found');
    }

    const currentCard = cardDoc.cards[0];
    const existingVoters = Array.isArray(currentCard.voters) ? currentCard.voters : [];
    const isAlreadyVoted = existingVoters.some((v) => {
      const vLower = (v || '').toLowerCase().trim();
      return (
        (normalizedEmail && (vLower === normalizedEmail || vLower.includes(normalizedEmail))) ||
        (voterName && vLower === voterName.toLowerCase().trim())
      );
    });

    let updatedBoard;
    let hasVoted = false;

    if (isAlreadyVoted) {
      const pullCandidates = [voterIdentifier, normalizedEmail, voterName].filter(Boolean);
      updatedBoard = await RetroBoard.findOneAndUpdate(
        { ...query, 'cards.cardId': cardId },
        {
          $pull: { 'cards.$.voters': { $in: pullCandidates } },
          $inc: { 'cards.$.votes': -1 },
        },
        { new: true }
      );
      hasVoted = false;
    } else {
      updatedBoard = await RetroBoard.findOneAndUpdate(
        { ...query, 'cards.cardId': cardId },
        {
          $addToSet: { 'cards.$.voters': voterIdentifier },
          $inc: { 'cards.$.votes': 1 },
        },
        { new: true }
      );
      hasVoted = true;
    }

    if (!updatedBoard) {
      throw ApiError.badRequest('Failed to update vote state');
    }

    const updatedCard = updatedBoard.cards.find((c) => c.cardId === cardId);
    const latestVotes = Math.max(0, updatedCard?.votes || 0);
    const latestVoters = updatedCard?.voters || [];

    return {
      cardId,
      votes: latestVotes,
      voters: latestVoters,
      hasVoted,
      action: hasVoted ? 'liked' : 'unliked',
    };
  }

  async getRetroAnalytics(user, { projectId = 'all', year = null } = {}) {
    const userEmail = (user.email || '').toLowerCase().trim();
    const isAdmin = user.role === 'admin' || isSuperAdmin(userEmail);

    const allProjects = await Project.find(
      isAdmin
        ? { isArchived: { $ne: true } }
        : {
            isArchived: { $ne: true },
            $or: [
              { createdBy: user._id },
              { 'lead.email': { $regex: new RegExp(`^${userEmail}$`, 'i') } },
              { 'members.email': { $regex: new RegExp(`^${userEmail}$`, 'i') } },
            ],
          },
      'name key members lead retrospectives sprints'
    ).lean();

    const projectsList = allProjects;

    if (!isAdmin && projectsList.length === 0) {
      const selectedYearNum = Number(year) || new Date().getFullYear();
      return {
        projects: [],
        availableYears: [selectedYearNum],
        selectedYear: selectedYearNum,
        selectedProjectId: 'none',
        selectedProjectName: 'No Assigned Projects',
        summary: {
          averageAttendanceRate: 0,
          totalRetros: 0,
          allTimeRetros: 0,
          totalTasks: 0,
          completedTasks: 0,
          pendingTasks: 0,
          completionRate: 0,
          totalMembers: 0,
          lowAttendanceCount: 0,
          topContributor: null,
        },
        retroTrends: [],
        retroActionAnalytics: [],
        monthlyTrends: Array.from({ length: 12 }, (_, i) => ({
          month: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i],
          monthFull: [
            'January', 'February', 'March', 'April', 'May', 'June',
            'July', 'August', 'September', 'October', 'November', 'December'
          ][i],
          monthIndex: i,
          retrosCount: 0,
          totalTasks: 0,
          completedTasks: 0,
          pendingTasks: 0,
          completionRate: 0,
          sessions: [],
        })),
        yearSummary: {
          year: selectedYearNum,
          totalRetros: 0,
          totalTasks: 0,
          completedTasks: 0,
          pendingTasks: 0,
          completionRate: 0,
        },
        memberAnalytics: [],
        noProjectsAssigned: true,
      };
    }

    const getProjectUniqueMemberCount = (p) => {
      const emailSet = new Set();
      if (Array.isArray(p.members)) {
        p.members.forEach((m) => {
          if (m.email) emailSet.add(m.email.toLowerCase().trim());
        });
      }
      if (p.lead?.email) {
        emailSet.add(p.lead.email.toLowerCase().trim());
      }
      return emailSet.size > 0 ? emailSet.size : (p.members?.length || 0);
    };

    const formattedProjects = projectsList.map((p) => ({
      id: p._id.toString(),
      name: p.name,
      key: p.key,
      memberCount: getProjectUniqueMemberCount(p),
    }));

    let targetProject = null;
    if (projectId && projectId !== 'all') {
      targetProject =
        projectsList.find(
          (p) => p._id.toString() === projectId || p.key.toUpperCase() === projectId.toUpperCase()
        ) || null;
    }

    const retroQuery = {};
    if (targetProject) {
      retroQuery.$or = [
        { projectId: targetProject._id },
        { projectKey: targetProject.key },
      ];
    } else {
      const projectIds = projectsList.map((p) => p._id);
      const projectKeys = projectsList.map((p) => p.key);
      if (isAdmin) {
        retroQuery.$or = [
          { projectId: { $in: projectIds } },
          { projectKey: { $in: projectKeys } },
          { isProjectScoped: true },
          {},
        ];
      } else {
        retroQuery.$or = [
          { projectId: { $in: projectIds } },
          { projectKey: { $in: projectKeys } },
          { createdBy: user._id },
        ];
      }
    }

    const retros = await RetroBoard.find(retroQuery)
      .sort({ scheduledDate: -1, createdAt: -1 })
      .lean();

    const memberMap = new Map(); 

    const registerMember = (email, name, role, avatar) => {
      if (!email) return;
      const normalized = email.toLowerCase().trim();
      if (!memberMap.has(normalized)) {
        memberMap.set(normalized, {
          email: normalized,
          name: name || normalized.split('@')[0],
          role: role || 'Developer',
          avatar: avatar || (name ? name.slice(0, 2).toUpperCase() : normalized[0].toUpperCase()),
          retrosAttended: 0,
          cardsShared: 0,
          votesCast: 0,
          actionItemsCount: 0,
          lastAttendedTitle: null,
          lastAttendedDate: null,
          attendedRetroIds: new Set(),
        });
      } else {
        const existing = memberMap.get(normalized);
        if (name && (!existing.name || existing.name === existing.email.split('@')[0])) {
          existing.name = name;
        }
        if (role && role !== 'Developer') {
          existing.role = role;
        }
      }
    };

    const projectsInScope = targetProject ? [targetProject] : projectsList;
    projectsInScope.forEach((proj) => {
      if (proj.lead?.email) {
        registerMember(proj.lead.email, proj.lead.name, 'Project Lead', proj.lead.avatar);
      }
      if (Array.isArray(proj.members)) {
        proj.members.forEach((m) => {
          registerMember(m.email, m.name, m.role, m.avatar);
        });
      }
    });

    retros.forEach((r) => {
      if (Array.isArray(r.attendees)) {
        r.attendees.forEach((att) => {
          registerMember(att.email, att.name, att.role, att.avatar);
        });
      }
      if (Array.isArray(r.cards)) {
        r.cards.forEach((c) => {
          if (c.authorEmail) {
            registerMember(c.authorEmail, c.author);
          }
        });
      }
    });

    const retroTrends = retros.map((r) => {
      const attendeesSet = new Set();

      if (Array.isArray(r.attendees)) {
        r.attendees.forEach((att) => {
          if (att.email) attendeesSet.add(att.email.toLowerCase().trim());
        });
      }

      if (Array.isArray(r.cards)) {
        r.cards.forEach((c) => {
          if (c.authorEmail) attendeesSet.add(c.authorEmail.toLowerCase().trim());
          if (Array.isArray(c.voters)) {
            c.voters.forEach((v) => {
              if (v && v.includes('@')) attendeesSet.add(v.toLowerCase().trim());
            });
          }
        });
      }

      if (attendeesSet.size === 0 && Array.isArray(r.approvedMembers)) {
        r.approvedMembers.forEach((em) => {
          if (em) attendeesSet.add(em.toLowerCase().trim());
        });
      }

      const attendeesCount = attendeesSet.size;

      let expectedCount = 0;
      if (r.projectId || r.projectKey) {
        const linkedP = projectsList.find(
          (p) =>
            (r.projectId && p._id.toString() === r.projectId.toString()) ||
            (r.projectKey && p.key.toUpperCase() === r.projectKey.toUpperCase())
        );
        if (linkedP) {
          expectedCount = getProjectUniqueMemberCount(linkedP);
        }
      }
      if (expectedCount === 0) {
        expectedCount = Math.max(attendeesCount, memberMap.size, 1);
      }

      const attendanceRate = Math.min(
        100,
        Math.round((attendeesCount / Math.max(expectedCount, 1)) * 100)
      );

      const cardsCount = r.cards?.length || 0;
      const actionItemsCount = (r.cards || []).filter((c) => {
        const topic = (r.topics || []).find((t) => t.topicId === c.topicId);
        return topic?.title?.toLowerCase().includes('action') || c.status === 'done';
      }).length;

      attendeesSet.forEach((email) => {
        if (memberMap.has(email)) {
          const m = memberMap.get(email);
          if (!m.attendedRetroIds.has(r._id.toString())) {
            m.attendedRetroIds.add(r._id.toString());
            m.retrosAttended += 1;
            if (
              !m.lastAttendedDate ||
              new Date(r.scheduledDate || r.createdAt) > new Date(m.lastAttendedDate)
            ) {
              m.lastAttendedTitle = r.title;
              m.lastAttendedDate = r.scheduledDate || r.createdAt;
            }
          }
        }
      });

      if (Array.isArray(r.cards)) {
        r.cards.forEach((c) => {
          const authorEmail = c.authorEmail?.toLowerCase()?.trim();
          const authorName = c.author?.toLowerCase()?.trim();
          if (authorEmail && memberMap.has(authorEmail)) {
            memberMap.get(authorEmail).cardsShared += 1;
          } else if (authorName) {
            for (const m of memberMap.values()) {
              if (
                m.name?.toLowerCase()?.trim() === authorName ||
                m.email?.split('@')[0]?.toLowerCase()?.trim() === authorName
              ) {
                m.cardsShared += 1;
                break;
              }
            }
          }

          if (Array.isArray(c.voters)) {
            c.voters.forEach((v) => {
              const vStr = v?.toLowerCase()?.trim();
              if (!vStr) return;
              if (memberMap.has(vStr)) {
                memberMap.get(vStr).votesCast += 1;
              } else {
                for (const m of memberMap.values()) {
                  const mName = m.name?.toLowerCase()?.trim();
                  const mEmailUser = m.email?.split('@')[0]?.toLowerCase()?.trim();
                  if (mName === vStr || mEmailUser === vStr) {
                    m.votesCast += 1;
                    break;
                  }
                }
              }
            });
          }
        });
      }

      const actionTopicIds = new Set();
      (r.topics || []).forEach((t) => {
        const titleLower = (t.title || '').toLowerCase();
        if (
          titleLower.includes('action') ||
          titleLower.includes('deliverable') ||
          t.icon === 'target' ||
          (t.topicId && t.topicId.toLowerCase().includes('action')) ||
          t.topicId === 'topic-3'
        ) {
          actionTopicIds.add(t.topicId);
        }
      });

      const actionCards = (r.cards || []).filter((c) => {
        if (c.topicId && actionTopicIds.has(c.topicId)) {
          return true;
        }
        if (c.type === 'action_item') {
          return true;
        }
        const textLower = (c.text || '').toLowerCase().trim();
        return (
          textLower.startsWith('action:') ||
          textLower.startsWith('[action]') ||
          textLower.startsWith('todo:')
        );
      });

      const linkedProject = projectsList.find(
        (p) =>
          (r.projectId && p._id.toString() === r.projectId.toString()) ||
          (r.projectKey && p.key.toUpperCase() === r.projectKey.toUpperCase())
      );

      const sprintItems = (linkedProject?.sprints || []).flatMap((s) => s.items || []);

      const getEffectiveStatus = (c) => {
        const matchedSprintItem = sprintItems.find(
          (si) =>
            si.id === c.cardId ||
            (si.sourceRetroId === r._id.toString() && si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()) ||
            si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()
        );
        return matchedSprintItem?.status || c.status || 'todo';
      };

      const completedCount = actionCards.filter((c) => getEffectiveStatus(c) === 'done').length;
      const inProgressCount = actionCards.filter((c) => getEffectiveStatus(c) === 'in_progress').length;
      const inReviewCount = actionCards.filter((c) => getEffectiveStatus(c) === 'in_review').length;
      const todoCount = actionCards.filter((c) => {
        const s = getEffectiveStatus(c);
        return s === 'todo' || (!s && s !== 'done');
      }).length;
      const pendingCount = actionCards.length - completedCount;
      const completionRate = actionCards.length > 0 ? Math.round((completedCount / actionCards.length) * 100) : 0;

      const projectManager =
        linkedProject?.members?.find(
          (m) => m.role === 'Manager' || m.role === 'Project Lead'
        ) || linkedProject?.lead;

      const dynamicManagerName =
        projectManager?.name ||
        linkedProject?.lead?.name ||
        r.ownerName ||
        'Project Manager';

      const dynamicManagerEmail =
        projectManager?.email ||
        linkedProject?.lead?.email ||
        null;

      const assigneesMap = new Map();
      actionCards.forEach((c) => {
        const matchedSprintItem = sprintItems.find(
          (si) =>
            si.id === c.cardId ||
            (si.sourceRetroId === r._id.toString() && si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()) ||
            si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()
        );

        const assignedObj = (c.assignedTo && typeof c.assignedTo === 'object') ? c.assignedTo : null;
        const assignedStr = (typeof c.assignedTo === 'string') ? c.assignedTo.trim() : '';

        let email = (
          c.assignedToEmail ||
          assignedObj?.email ||
          matchedSprintItem?.assignee?.email ||
          (assignedStr.includes('@') ? assignedStr : '') ||
          ''
        ).toLowerCase().trim();

        let name =
          c.assignedToName ||
          assignedObj?.name ||
          c.assignee ||
          matchedSprintItem?.assignee?.name ||
          (assignedStr && !assignedStr.includes('@') ? assignedStr : null) ||
          (email ? email.split('@')[0] : null);

        if (linkedProject?.members || linkedProject?.lead) {
          const candidateMembers = [...(linkedProject.members || [])];
          if (linkedProject.lead) candidateMembers.push(linkedProject.lead);
          const matchedMember = candidateMembers.find((m) => {
            const mEmail = (m.email || '').toLowerCase().trim();
            const mName = (m.name || '').toLowerCase().trim();
            const mHandle = mEmail.split('@')[0];
            const qName = (name || '').toLowerCase().trim();
            const qEmail = (email || '').toLowerCase().trim();
            if (qEmail && mEmail === qEmail) return true;
            if (qName && (mName === qName || mHandle === qName || mEmail === qName)) return true;
            return false;
          });
          if (matchedMember) {
            name = matchedMember.name;
            email = (matchedMember.email || '').toLowerCase().trim();
          }
        }

        if (name && name !== 'Unassigned') {
          const key = email || name.toLowerCase();
          if (!assigneesMap.has(key)) {
            const parts = name.trim().split(/\s+/);
            const initials = parts.length >= 2
              ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
              : name.slice(0, 2).toUpperCase();
            assigneesMap.set(key, {
              name,
              email: email || null,
              avatar: initials,
            });
          }
        }
      });

      const rDate = r.scheduledDate || r.startDate || r.createdAt;
      const rDateObj = rDate ? new Date(rDate) : new Date();
      const retroYear = !isNaN(rDateObj.getTime()) ? rDateObj.getFullYear() : new Date().getFullYear();

      const pRetro = (linkedProject?.retrospectives || []).find(
        (pr) => pr.id === r._id.toString() || pr.shareToken === r.shareToken
      );
      const effectiveEndDate = r.endDate || pRetro?.endDate || null;
      const effectiveStartDate = r.startDate || pRetro?.startDate || rDate;

      const itemsList = actionCards.map((c) => {
        const matchedSprintItem = sprintItems.find(
          (si) =>
            si.id === c.cardId ||
            (si.sourceRetroId === r._id.toString() && si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()) ||
            si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()
        );

        const assignedObj = (c.assignedTo && typeof c.assignedTo === 'object') ? c.assignedTo : null;
        const assignedStr = (typeof c.assignedTo === 'string') ? c.assignedTo.trim() : '';

        let assignedName =
          c.assignedToName ||
          assignedObj?.name ||
          c.assignee ||
          matchedSprintItem?.assignee?.name ||
          (assignedStr && !assignedStr.includes('@') ? assignedStr : null);

        let assignedEmail =
          c.assignedToEmail ||
          assignedObj?.email ||
          matchedSprintItem?.assignee?.email ||
          (assignedStr.includes('@') ? assignedStr : null);

        let assignedRole = null;

        if (linkedProject?.members || linkedProject?.lead) {
          const candidateMembers = [...(linkedProject.members || [])];
          if (linkedProject.lead) candidateMembers.push(linkedProject.lead);
          const matchedMember = candidateMembers.find((m) => {
            const mEmail = (m.email || '').toLowerCase().trim();
            const mName = (m.name || '').toLowerCase().trim();
            const mHandle = mEmail.split('@')[0];
            const qName = (assignedName || '').toLowerCase().trim();
            const qEmail = (assignedEmail || '').toLowerCase().trim();
            if (qEmail && mEmail === qEmail) return true;
            if (qName && (mName === qName || mHandle === qName || mEmail === qName)) return true;
            return false;
          });
          if (matchedMember) {
            assignedName = matchedMember.name;
            assignedEmail = (matchedMember.email || '').toLowerCase().trim();
            assignedRole = matchedMember.role || (matchedMember === linkedProject.lead ? 'Manager' : 'Developer');
          }
        }

        const matchedSprint = (linkedProject?.sprints || []).find((s) =>
          (s.items || []).some(
            (si) =>
              si.id === c.cardId ||
              (si.sourceRetroId === r._id.toString() && si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()) ||
              si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()
          )
        );

        const effectiveDueDate =
          matchedSprintItem?.dueDate ||
          c.dueDate ||
          matchedSprint?.endDate ||
          effectiveEndDate ||
          (rDate ? (() => {
            const d = new Date(rDate);
            return new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 0)).toISOString().split('T')[0];
          })() : null);

        return {
          id: c.cardId || (c._id ? c._id.toString() : Math.random().toString()),
          text: c.text || 'Action Item',
          status: matchedSprintItem?.status || c.status || 'todo',
          priority: (matchedSprintItem?.priority || c.priority || 'medium').toLowerCase(),
          assignedToName: assignedName && assignedName !== 'Unassigned' ? assignedName : null,
          assignedToEmail: assignedEmail || null,
          assignedToRole: assignedRole || null,
          assignedDate: matchedSprintItem?.createdAt || c.assignedDate || c.assignedAt || c.createdAt || null,
          dueDate: effectiveDueDate,
          author: c.author || null,
          givenBy: dynamicManagerName,
          managerName: dynamicManagerName,
          managerEmail: dynamicManagerEmail,
        };
      });

      return {
        id: r._id.toString(),
        shareToken: r.shareToken,
        title: r.title,
        sprintName: r.sprintName || 'Sprint Cycle',
        projectKey: r.projectKey || (linkedProject ? linkedProject.key : ''),
        projectName: linkedProject ? linkedProject.name : (targetProject ? targetProject.name : 'RetroFlow Project'),
        date: rDate,
        startDate: effectiveStartDate ? new Date(effectiveStartDate).toISOString() : null,
        endDate: effectiveEndDate ? new Date(effectiveEndDate).toISOString() : null,
        year: retroYear,
        status: r.status || 'completed',
        attendeesCount,
        expectedCount,
        attendanceRate,
        cardsCount,
        actionItemsCount: actionCards.length,
        totalTasks: actionCards.length,
        completedTasks: completedCount,
        inProgressTasks: inProgressCount,
        inReviewTasks: inReviewCount,
        todoTasks: todoCount,
        pendingTasks: pendingCount,
        completionRate,
        assignees: Array.from(assigneesMap.values()),
        managerName: dynamicManagerName,
        managerEmail: dynamicManagerEmail,
        manager: {
          name: dynamicManagerName,
          email: dynamicManagerEmail,
          avatar: (() => {
            const parts = (dynamicManagerName || '').trim().split(/\s+/);
            return parts.length >= 2
              ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
              : (dynamicManagerName || 'PM').slice(0, 2).toUpperCase();
          })(),
        },
        actionItems: itemsList,
      };
    });

    const totalRetrosCount = retros.length;
    const memberAnalytics = Array.from(memberMap.values())
      .map((m) => {
        const eligibleRetros = Math.max(totalRetrosCount, 1);
        const rate =
          totalRetrosCount > 0
            ? Math.min(100, Math.round((m.retrosAttended / eligibleRetros) * 100))
            : 0;

        let status = 'Active';
        if (rate >= 85) status = 'Consistent';
        else if (rate < 60) status = 'Low Attendance';

        return {
          email: m.email,
          name: m.name,
          avatar: m.avatar,
          role: m.role,
          retrosAttended: m.retrosAttended,
          totalEligibleRetros: totalRetrosCount,
          attendanceRate: rate,
          cardsShared: m.cardsShared,
          votesCast: m.votesCast,
          actionItemsCount: m.actionItemsCount,
          lastAttendedTitle: m.lastAttendedTitle || 'None yet',
          lastAttendedDate: m.lastAttendedDate,
          status,
        };
      })
      .sort((a, b) => b.attendanceRate - a.attendanceRate || b.cardsShared - a.cardsShared);

    const getRetroDate = (r) => {
      const dStr = r.scheduledDate || r.startDate || r.createdAt;
      const parsed = dStr ? new Date(dStr) : null;
      return parsed && !isNaN(parsed.getTime()) ? parsed : new Date();
    };

    const currentCalendarYear = new Date().getFullYear();
    const yearSet = new Set([currentCalendarYear]);
    retros.forEach((r) => {
      const d = getRetroDate(r);
      const yr = d.getFullYear();
      if (!isNaN(yr)) yearSet.add(yr);
    });
    const availableYears = Array.from(yearSet).sort((a, b) => b - a);

    const parsedYear = year ? parseInt(year, 10) : null;
    const selectedYear =
      parsedYear && !isNaN(parsedYear) && yearSet.has(parsedYear)
        ? parsedYear
        : availableYears[0];

    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const MONTH_FULL_NAMES = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];

    const monthlyTrends = Array.from({ length: 12 }, (_, idx) => ({
      month: MONTH_NAMES[idx],
      monthFull: MONTH_FULL_NAMES[idx],
      monthIndex: idx,
      retrosCount: 0,
      totalTasks: 0,
      completedTasks: 0,
      pendingTasks: 0,
      completionRate: 0,
      sessions: [],
    }));

    retros.forEach((r) => {
      const rDate = getRetroDate(r);
      if (rDate.getFullYear() === selectedYear) {
        const mIdx = rDate.getMonth();
        if (mIdx >= 0 && mIdx < 12) {
          const targetMonth = monthlyTrends[mIdx];
          targetMonth.retrosCount += 1;

          const actionTopicIds = new Set();
          (r.topics || []).forEach((t) => {
            const titleLower = (t.title || '').toLowerCase();
            if (
              titleLower.includes('action') ||
              titleLower.includes('deliverable') ||
              t.icon === 'target' ||
              (t.topicId && t.topicId.toLowerCase().includes('action')) ||
              t.topicId === 'topic-3'
            ) {
              actionTopicIds.add(t.topicId);
            }
          });

          const actionCards = (r.cards || []).filter((c) => {
            if (c.topicId && actionTopicIds.has(c.topicId)) {
              return true;
            }
            if (c.type === 'action_item') {
              return true;
            }
            const textLower = (c.text || '').toLowerCase().trim();
            return (
              textLower.startsWith('action:') ||
              textLower.startsWith('[action]') ||
              textLower.startsWith('todo:')
            );
          });

          const linkedP = projectsList.find(
            (p) =>
              (r.projectId && p._id.toString() === r.projectId.toString()) ||
              (r.projectKey && p.key.toUpperCase() === r.projectKey.toUpperCase())
          );
          const pSprintItems = (linkedP?.sprints || []).flatMap((s) => s.items || []);

          const completedCount = actionCards.filter((c) => {
            const matched = pSprintItems.find(
              (si) =>
                si.id === c.cardId ||
                (si.sourceRetroId === r._id.toString() && si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()) ||
                si.title?.toLowerCase().trim() === (c.text || '').toLowerCase().trim()
            );
            return (matched?.status || c.status) === 'done';
          }).length;
          const pendingCount = actionCards.length - completedCount;
          const totalTasksCount = actionCards.length;

          targetMonth.totalTasks += totalTasksCount;
          targetMonth.completedTasks += completedCount;
          targetMonth.pendingTasks += pendingCount;

          targetMonth.sessions.push({
            id: r._id.toString(),
            title: r.title,
            date: r.scheduledDate || r.startDate || r.createdAt,
            tasksCount: totalTasksCount,
            completedCount,
            pendingCount,
          });
        }
      }
    });

    let yearTotalRetros = 0;
    let yearTotalTasks = 0;
    let yearCompletedTasks = 0;
    let yearPendingTasks = 0;

    monthlyTrends.forEach((m) => {
      m.completionRate = m.totalTasks > 0 ? Math.round((m.completedTasks / m.totalTasks) * 100) : 0;
      yearTotalRetros += m.retrosCount;
      yearTotalTasks += m.totalTasks;
      yearCompletedTasks += m.completedTasks;
      yearPendingTasks += m.pendingTasks;
    });

    const yearSummary = {
      year: selectedYear,
      totalRetros: yearTotalRetros,
      totalTasks: yearTotalTasks,
      completedTasks: yearCompletedTasks,
      pendingTasks: yearPendingTasks,
      completionRate: yearTotalTasks > 0 ? Math.round((yearCompletedTasks / yearTotalTasks) * 100) : 0,
    };

    const averageAttendanceRate =
      retroTrends.length > 0
        ? Math.round(
            retroTrends.reduce((acc, r) => acc + r.attendanceRate, 0) / retroTrends.length
          )
        : 0;

    const lowAttendanceCount = memberAnalytics.filter((m) => m.attendanceRate < 60).length;

    const topContributor =
      memberAnalytics.length > 0
        ? memberAnalytics.reduce((prev, curr) => {
            const prevScore =
              prev.retrosAttended * 10 + prev.cardsShared * 2 + prev.votesCast;
            const currScore =
              curr.retrosAttended * 10 + curr.cardsShared * 2 + curr.votesCast;
            return currScore > prevScore ? curr : prev;
          }, memberAnalytics[0])
        : null;

    return {
      projects: formattedProjects,
      availableYears,
      selectedYear,
      selectedProjectId: projectId,
      selectedProjectName: targetProject ? targetProject.name : 'All Projects',
      summary: {
        averageAttendanceRate,
        totalRetros: yearTotalRetros,
        allTimeRetros: totalRetrosCount,
        totalTasks: yearTotalTasks,
        completedTasks: yearCompletedTasks,
        pendingTasks: yearPendingTasks,
        completionRate: yearSummary.completionRate,
        totalMembers: memberAnalytics.length,
        lowAttendanceCount,
        topContributor: topContributor
          ? {
              name: topContributor.name,
              email: topContributor.email,
              avatar: topContributor.avatar,
              role: topContributor.role,
              retrosAttended: topContributor.retrosAttended,
              attendanceRate: topContributor.attendanceRate,
              cardsShared: topContributor.cardsShared,
            }
          : null,
      },
      retroTrends,
      retroActionAnalytics: retroTrends,
      monthlyTrends,
      yearSummary,
      memberAnalytics,
    };
  }
}

export const retroService = new RetroService();
export default retroService;
