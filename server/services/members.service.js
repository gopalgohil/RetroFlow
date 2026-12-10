import permissionService from './permission.service.js';
import User from '../models/User.js';
import RetroBoard from '../models/RetroBoard.js';
import Project from '../models/Project.js';
import { isSuperAdmin, getSuperAdminEmail } from '../config/admin.config.js';
import { ApiError } from '../utils/ApiError.js';
import emailService from './email.service.js';
import env from '../config/env.js';
import { releaseAssignments } from '../utils/releaseAssignments.js';
import auditService from './audit.service.js';

class MembersService {
  async getWorkspaceMembers(userId, { page = 1, limit = 10, search = '' } = {}) {

    const [users, projects] = await Promise.all([
      User.find(
        {
          $or: [
            { role: 'admin' },
            { email: getSuperAdminEmail() },
            { status: { $in: ['pending', 'approved'] } },
            { isApproved: true },
            { isVerified: true },
          ],
        },
        'name email role projectRole status isApproved createdAt isVerified hasLoggedIn lastLogin lastActiveAt'
      ).lean(),
      Project.find({}, 'name key members lead').lean(),
    ]);

    const projectStatsMap = new Map();
    projects.forEach((proj) => {
      const leadEmail = proj.lead?.email?.toLowerCase().trim();
      if (leadEmail) {
        if (!projectStatsMap.has(leadEmail)) {
          projectStatsMap.set(leadEmail, { count: 0, roles: new Set(), names: [], isLead: true });
        }
        const stat = projectStatsMap.get(leadEmail);
        stat.count++;
        stat.roles.add('Project Lead');
        stat.names.push(proj.name || proj.key);
        stat.isLead = true;
      }

      if (Array.isArray(proj.members)) {
        proj.members.forEach((m) => {
          const mEmail = m.email?.toLowerCase().trim();
          if (!mEmail) return;
          if (!projectStatsMap.has(mEmail)) {
            projectStatsMap.set(mEmail, { count: 0, roles: new Set(), names: [], isLead: false });
          }
          const stat = projectStatsMap.get(mEmail);
          if (leadEmail !== mEmail) {
            stat.count++;
            stat.names.push(proj.name || proj.key);
          }
          if (m.role) stat.roles.add(m.role);
        });
      }
    });

    const memberMap = new Map();
    users.forEach((u) => {
      const emailLower = u.email.toLowerCase().trim();
      const isAdmin =
        u.role === 'admin' ||
        isSuperAdmin(emailLower);

      const stats = projectStatsMap.get(emailLower) || { count: 0, roles: new Set(), names: [], isLead: false };
      const roleList = Array.from(stats.roles);
      const projectRole = isAdmin
        ? 'Admin'
        : u.projectRole && u.projectRole !== 'Unassigned'
          ? u.projectRole
          : stats.isLead
            ? 'Project Lead'
            : roleList.length > 0
              ? roleList[0]
              : 'Developer';

      const nameParts = (u.name || '').trim().split(/\s+/);
      const avatar = nameParts.length >= 2
        ? (nameParts[0][0] + nameParts[1][0]).toUpperCase()
        : (u.name?.[0] || u.email[0]).toUpperCase();

      if (!isAdmin && !u.isVerified) {
        return;
      }

      const isPending = !isAdmin && (u.status === 'pending' || (!u.isApproved && u.status !== 'rejected'));
      const memberStatus = isPending ? 'pending' : u.status === 'rejected' ? 'rejected' : 'active';

      if (memberStatus === 'rejected') {
        return;
      }

      memberMap.set(emailLower, {
        id: String(u._id),
        name: u.name || u.email.split('@')[0],
        email: u.email,
        role: isAdmin ? 'Admin' : 'Team Member',
        projectRole,
        projectsCount: stats.count,
        projectNames: stats.names,
        isPrimaryLead: isSuperAdmin(emailLower),
        avatar,
        status: memberStatus,
        isApproved: Boolean(isAdmin || u.isApproved || u.status === 'approved'),
        isWhitelisted: true,
        joinedAt: u.createdAt,
        lastActiveAt: u.lastActiveAt || u.lastLogin || null,
        hasLoggedIn: Boolean(u.hasLoggedIn || u.lastLogin || u.lastActiveAt),
      });
    });

    projects.forEach((proj) => {
      if (proj.lead?.email) {
        const emailLower = proj.lead.email.toLowerCase().trim();
        if (!memberMap.has(emailLower)) {
          const stats = projectStatsMap.get(emailLower);
          memberMap.set(emailLower, {
            id: `lead-${proj.lead.id || emailLower}`,
            name: proj.lead.name || emailLower.split('@')[0],
            email: proj.lead.email,
            role: 'Project Lead',
            projectRole: 'Project Lead',
            projectsCount: stats?.count || 1,
            projectNames: stats?.names || [proj.name || proj.key],
            status: 'active',
            isWhitelisted: true,
            isPrimaryLead: isSuperAdmin(emailLower),
            avatar: proj.lead.avatar || proj.lead.name?.slice(0, 2).toUpperCase() || 'L',
            joinedAt: new Date(),
          });
        }
      }

      if (Array.isArray(proj.members)) {
        proj.members.forEach((m) => {
          const emailLower = m.email?.toLowerCase().trim();
          if (!emailLower) return;
          if (!memberMap.has(emailLower)) {
            const stats = projectStatsMap.get(emailLower);
            memberMap.set(emailLower, {
              id: m.id || `member-${emailLower}`,
              name: m.name || emailLower.split('@')[0],
              email: m.email,
              role: m.role || 'Developer',
              projectRole: m.role || 'Developer',
              projectsCount: stats?.count || 1,
              projectNames: stats?.names || [proj.name || proj.key],
              status: 'active',
              isWhitelisted: true,
              isPrimaryLead: false,
              avatar: m.avatar || m.name?.slice(0, 2).toUpperCase() || 'M',
              joinedAt: m.joinedAt || new Date(),
            });
          }
        });
      }
    });

    let allMembers = Array.from(memberMap.values());

    allMembers.sort((a, b) => {
      if (a.isPrimaryLead) return -1;
      if (b.isPrimaryLead) return 1;
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (b.status === 'pending' && a.status !== 'pending') return 1;
      return new Date(b.joinedAt || 0) - new Date(a.joinedAt || 0);
    });

    if (search && typeof search === 'string' && search.trim()) {
      const q = search.trim().toLowerCase();
      allMembers = allMembers.filter(
        (m) =>
          (m.name && m.name.toLowerCase().includes(q)) ||
          (m.email && m.email.toLowerCase().includes(q)) ||
          (m.role && m.role.toLowerCase().includes(q)) ||
          (m.projectRole && m.projectRole.toLowerCase().includes(q)) ||
          (m.status && m.status.toLowerCase().includes(q)) ||
          (Array.isArray(m.projectNames) && m.projectNames.some((p) => p && p.toLowerCase().includes(q)))
      );
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, parseInt(limit, 10) || 5);
    const totalItems = allMembers.length;
    const totalPages = Math.ceil(totalItems / limitNum) || 1;
    const startIndex = (pageNum - 1) * limitNum;
    const paginatedMembers = allMembers.slice(startIndex, startIndex + limitNum);

    const pendingRequests = Array.from(memberMap.values()).filter(
      (m) => m.status === 'pending'
    );

    return {
      members: paginatedMembers,
      pendingRequests,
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

  async whitelistDeveloper(userId, email) {
    const cleanEmail = email.toLowerCase().trim();

    await RetroBoard.updateMany(
      { createdBy: userId },
      { $addToSet: { approvedMembers: cleanEmail } }
    );

    return {
      email: cleanEmail,
      isWhitelisted: true,
    };
  }

  async removeWhitelistMember(userId, email, actor = null) {
    const cleanEmail = email.toLowerCase().trim();

    if (isSuperAdmin(cleanEmail)) {
      throw new Error('Primary Workspace Owner cannot be removed.');
    }
    if (actor && !isSuperAdmin((actor.email || '').toLowerCase().trim())) {
      const target = await User.findOne(
        { email: new RegExp(`^${cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
        'role'
      ).lean();
      if (target?.role === 'admin') {
        throw ApiError.forbidden('Only the Super Admin can remove an Admin.');
      }
    }

    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const emailRegex = new RegExp(`^${escapedEmail}$`, 'i');

    const targetUser = await User.findOne({ email: emailRegex });
    if (targetUser && String(targetUser._id) === String(userId)) {
      throw new Error('You cannot remove your own account from the workspace.');
    }

    await Project.updateMany(
      { 'lead.email': emailRegex },
      {
        $set: {
          lead: {
            id: 'lead-primary',
            name: 'Workspace Lead',
            email: getSuperAdminEmail(),
            avatar: 'WL',
          },
        },
      }
    );

    await Promise.all([
      RetroBoard.updateMany(
        {},
        { $pull: { approvedMembers: emailRegex } }
      ),
      Project.updateMany(
        {},
        { $pull: { members: { email: emailRegex } } }
      ),
      User.deleteMany({ email: emailRegex }),
    ]);
    await releaseAssignments({ email: cleanEmail });

    await auditService.record({
      action: 'member.remove', actor, targetType: 'member', targetLabel: cleanEmail,
      summary: `${cleanEmail} removed from the workspace`,
    });

    return {
      email: cleanEmail,
      removed: true,
    };
  }

  /**
   * Change a member's workspace role. Choosing "Admin" grants Workspace Admin access, and choosing
   * any other role for an existing Admin removes it. Granting or removing Admin is reserved for the
   * Super Admin; the Super Admin account itself can never be changed.
   */
  async updateMemberRole(userId, email, role, actor = null) {
    const cleanEmail = email.toLowerCase().trim();
    const cleanRole = (role || 'Developer').trim();
    const wantsAdmin = cleanRole.toLowerCase() === 'admin';
    const actorIsSuperAdmin = Boolean(actor && isSuperAdmin((actor.email || '').toLowerCase().trim()));
    if (!wantsAdmin) await permissionService.assertAssignableRole(cleanRole);

    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const user = await User.findOne({ email: new RegExp(`^${escapedEmail}$`, 'i') });
    if (!user) {
      throw new Error(`User with email "${cleanEmail}" not found.`);
    }

    if (isSuperAdmin(cleanEmail)) {
      throw ApiError.forbidden('The Super Admin account cannot be modified.');
    }

    const targetIsAdmin = user.role === 'admin';
    if ((wantsAdmin || targetIsAdmin) && !actorIsSuperAdmin) {
      throw ApiError.forbidden('Only the Super Admin can grant or remove Admin access.');
    }

    if (wantsAdmin) {
      if (user.status === 'pending' || user.status === 'rejected' || user.isApproved === false) {
        throw new Error('Approve this member before granting Admin access.');
      }
      if (!targetIsAdmin) {
        const prev = user.projectRole || 'Member';
        user.role = 'admin';
        await user.save();
        await auditService.record({
          action: 'member.role_change', actor, targetType: 'member', targetLabel: user.email,
          summary: `${user.email}: ${prev} → Admin`, changes: { from: prev, to: 'Admin' },
        });
      }
      return { email: user.email, projectRole: 'Admin', isAdmin: true };
    }

    const prevRole = targetIsAdmin ? 'Admin' : user.projectRole || 'Unassigned';
    user.projectRole = cleanRole;
    user.role = 'member';
    await user.save();
    if (prevRole !== cleanRole) {
      await auditService.record({
        action: 'member.role_change', actor, targetType: 'member', targetLabel: user.email,
        summary: `${user.email}: ${prevRole} → ${cleanRole}`, changes: { from: prevRole, to: cleanRole },
      });
    }

    // Project-wise roles: the workspace role is only the default for actions outside a project.
    // A user's role (and lead assignment) inside each project is managed from that project's
    // Team tab and is NOT overwritten here.

    return {
      email: cleanEmail,
      projectRole: cleanRole,
    };
  }

  async approveMember(adminUserId, emailOrId, assignedRole) {
    // The approve button sends the role shown in the list, which may be a label like "Pending";
    // only a real assignable role is saved, otherwise the user keeps their current role.
    if (assignedRole && !(await permissionService.isAssignableRole(assignedRole))) {
      assignedRole = null;
    }
    const cleanEmail = (emailOrId || '').toLowerCase().trim();
    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const emailRegex = new RegExp(`^${escapedEmail}$`, 'i');

    let user = await User.findOne({
      $or: [
        { email: emailRegex },
        ...(cleanEmail.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: cleanEmail }] : []),
      ],
    });

    if (user) {
      user.status = 'approved';
      user.isApproved = true;
      user.isVerified = true;
      if (assignedRole && typeof assignedRole === 'string' && assignedRole.trim()) {
        user.projectRole = assignedRole.trim();
      }
      await user.save();
    }

    const targetEmail = user?.email || cleanEmail;

    await RetroBoard.updateMany(
      {},
      { $addToSet: { approvedMembers: targetEmail.toLowerCase().trim() } }
    );

    if (user) {
      const loginUrl = (env.CLIENT_URL && !env.CLIENT_URL.includes('localhost'))
        ? `${env.CLIENT_URL}/login`
        : 'https://retro.digiflux.click/login';
      emailService.notifyUserApproved({
        user,
        role: user.projectRole || assignedRole || 'Developer',
        loginUrl,
      }).catch((err) => {
        console.error('[Brevo User Approval Notification Error]', err.message);
      });
      console.log(`\n📬 [User Approved Notification]: Dispatched approval email to ${user.email}\n`);
    }

    return {
      id: user?._id,
      email: targetEmail,
      name: user?.name || targetEmail.split('@')[0],
      projectRole: user?.projectRole || assignedRole || 'Developer',
      status: 'approved',
      isApproved: true,
    };
  }

  async rejectMember(adminUserId, emailOrId) {
    const cleanEmail = (emailOrId || '').toLowerCase().trim();

    if (isSuperAdmin(cleanEmail)) {
      throw new Error('Primary Workspace Owner cannot be rejected.');
    }

    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const emailRegex = new RegExp(`^${escapedEmail}$`, 'i');

    const user = await User.findOne({
      $or: [
        { email: emailRegex },
        ...(cleanEmail.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: cleanEmail }] : []),
      ],
    });

    if (user && user.role === 'admin') {
      throw new Error('Admin users cannot be rejected.');
    }

    const targetEmail = user?.email || cleanEmail;
    const targetUser = user ? { email: user.email, name: user.name } : { email: targetEmail, name: targetEmail.split('@')[0] };

    if (user) {
      await User.deleteOne({ _id: user._id });
    }

    await Promise.all([
      RetroBoard.updateMany({}, { $pull: { approvedMembers: targetEmail.toLowerCase().trim() } }),
      Project.updateMany({}, { $pull: { members: { email: targetEmail.toLowerCase().trim() } } }),
    ]);

    emailService.notifyUserRejected({
      user: targetUser,
      contactEmail: getSuperAdminEmail(),
    }).catch((err) => {
      console.error('[Brevo User Rejection Notification Error]', err.message);
    });
    console.log(`\n📬 [User Rejected Notification]: Dispatched rejection email to ${targetEmail} and permanently deleted user record from database\n`);

    return {
      id: user?._id,
      email: targetEmail,
      status: 'rejected',
      deleted: true,
      rejected: true,
    };
  }
}

export const membersService = new MembersService();
export default membersService;
