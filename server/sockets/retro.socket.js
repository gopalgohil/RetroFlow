import crypto from 'crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import RetroBoard from '../models/RetroBoard.js';
import Project from '../models/Project.js';
import User from '../models/User.js';
import projectService from '../services/project.service.js';
import permissionService from '../services/permission.service.js';
import retroService from '../services/retro.service.js';
import { isSuperAdmin } from '../config/admin.config.js';
import { verifyToken } from '../utils/token.js';
import { isAllowedCompanyEmail } from '../validations/auth.js';

const joinRetroSchema = z.object({
  shareToken: z.string().min(1, 'Missing shareToken'),
  token: z.string().optional(),
  user: z
    .object({
      name: z.string().max(100).optional(),
      email: z.string().optional(),
      role: z.string().max(50).optional(),
    })
    .optional(),
});

const cardAddSchema = z.object({
  shareToken: z.string().min(1, 'Share token is required'),
  topicId: z.string().min(1, 'Topic ID is required'),
  text: z.string().trim().min(1, 'Card text cannot be empty').max(2000, 'Card text cannot exceed 2000 characters'),
  author: z.string().max(100).optional(),
  authorEmail: z.string().optional(),
  token: z.string().optional(),
});

const cardEditSchema = z.object({
  shareToken: z.string().min(1, 'Share token is required'),
  cardId: z.string().min(1, 'Card ID is required'),
  text: z.string().trim().max(2000, 'Card text cannot exceed 2000 characters').optional(),
  assignedTo: z
    .object({
      name: z.string(),
      email: z.string().optional(),
      avatar: z.string().optional(),
    })
    .nullable()
    .optional(),
  token: z.string().optional(),
});

const cardMoveSchema = z.object({
  shareToken: z.string().min(1, 'Share token is required'),
  cardId: z.string().min(1, 'Card ID is required'),
  targetTopicId: z.string().min(1, 'Target topic ID is required'),
  token: z.string().optional(),
});

const cardsReorderSchema = z.object({
  shareToken: z.string().min(1, 'Share token is required'),
  topicId: z.string().min(1, 'Topic ID is required'),
  cardIds: z.array(z.string().min(1)).min(1, 'cardIds must contain at least 1 card ID'),
  token: z.string().optional(),
});

const cardDeleteSchema = z.object({
  shareToken: z.string().min(1, 'Share token is required'),
  cardId: z.string().min(1, 'Card ID is required'),
  token: z.string().optional(),
  author: z.string().optional(),
  authorEmail: z.string().optional(),
  role: z.string().optional(),
});

const cardVoteSchema = z.object({
  shareToken: z.string().min(1, 'Share token is required'),
  cardId: z.string().min(1, 'Card ID is required'),
  voter: z.string().max(100).optional(),
  voterEmail: z.string().optional(),
  token: z.string().optional(),
});

function checkSocketRateLimit(socket, maxEvents = 30, windowMs = 1000) {
  const now = Date.now();
  if (!socket._rateLimitState || now > socket._rateLimitState.resetAt) {
    socket._rateLimitState = { count: 1, resetAt: now + windowMs };
    return true;
  }
  socket._rateLimitState.count++;
  return socket._rateLimitState.count <= maxEvents;
}

let retroNamespaceInstance = null;

export function getRetroNamespace() {
  return retroNamespaceInstance;
}

export function initRetroSocket(io) {
  const retroNamespace = io.of('/retro');
  retroNamespaceInstance = retroNamespace;

  retroNamespace.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization &&
        socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.split(' ')[1]
          : null);

      if (token) {
        try {
          const decoded = verifyToken(token);
          if (decoded && isAllowedCompanyEmail(decoded.email)) {
            const email = (decoded.email || '').toLowerCase().trim();
            let userName = decoded.name;
            // Load the current role from the DB so permission checks use fresh data, not the token.
            const userQuery = decoded.id && mongoose.Types.ObjectId.isValid(decoded.id)
              ? { _id: decoded.id }
              : { email };
            const u = await User.findOne(userQuery)
              .select('name email role projectRole status isApproved')
              .lean();
            if ((!userName || (email && userName === email.split('@')[0])) && u?.name) userName = u.name;
            socket.user = {
              id: decoded.id || decoded._id,
              name: userName || (email ? email.split('@')[0] : 'Teammate'),
              email,
              role: u?.role || decoded.role || 'member',
              projectRole: u?.projectRole || decoded.projectRole || null,
              status: u?.status,
              isApproved: u?.isApproved,
              isGuest: Boolean(decoded.isGuest),
              isTokenVerified: true,
            };
          }
        } catch (tokenErr) {
        }
      }
      next();
    } catch (err) {
      next();
    }
  });

  retroNamespace.on('connection', (socket) => {
    let currentShareToken = null;
    let currentUser = null;

    socket.use(([event, ...args], next) => {
      if (!checkSocketRateLimit(socket, 30, 1000)) {
        console.warn(`[Socket Security] Rate limit exceeded on socket ${socket.id} for event: ${event}`);
        return next(new Error('Rate limit exceeded. Please slow down event requests.'));
      }
      next();
    });

    function getAuthenticatedUser(payload) {
      const tokenCandidate = payload?.token || socket.handshake.auth?.token;
      if (tokenCandidate) {
        try {
          const decoded = verifyToken(tokenCandidate);
          if (decoded && isAllowedCompanyEmail(decoded.email)) {
            const email = (decoded.email || '').toLowerCase().trim();
            let userName = decoded.name;
            if (socket.user?.name && (!userName || userName === email.split('@')[0])) {
              userName = socket.user.name;
            }
            const sameUser = socket.user && socket.user.email === email;
            return {
              id: decoded.id || decoded._id,
              name: userName || (email ? email.split('@')[0] : 'Teammate'),
              email,
              role: (sameUser && socket.user.role) || decoded.role || 'member',
              projectRole: (sameUser && socket.user.projectRole) || decoded.projectRole || null,
              status: sameUser ? socket.user.status : undefined,
              isApproved: sameUser ? socket.user.isApproved : undefined,
              isGuest: Boolean(decoded.isGuest),
              isTokenVerified: true,
            };
          }
        } catch (e) {}
      }

      // socket.user is only ever set from a verified company-email token.
      if (socket.user && socket.user.email && isAllowedCompanyEmail(socket.user.email)) {
        return socket.user;
      }

      return null;
    }

    socket.on('join:retro', async (payload, callback) => {
      try {
        const parsed = joinRetroSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid input data' });
          return;
        }

        const { shareToken, user } = parsed.data;

        currentShareToken = shareToken;
        const verifiedUser = getAuthenticatedUser(payload);
        if (verifiedUser) {
          if (!verifiedUser.email && user?.email) {
            verifiedUser.email = user.email.toLowerCase().trim();
          }
          if (user?.role && !verifiedUser.role) {
            verifiedUser.role = user.role;
          }
          socket.user = verifiedUser;
          currentUser = verifiedUser;
        } else {
          currentUser = user
            ? {
                name: (user.name || 'Teammate').trim(),
                email: (user.email || '').toLowerCase().trim(),
                role: (user.role || 'developer').toLowerCase().trim(),
                isGuest: true,
              }
            : { name: 'Teammate', email: '', role: 'developer', isGuest: true };
        }

        const session = await RetroBoard.findOne({ shareToken }).populate('projectId').lean();
        if (!session) {
          if (callback) callback({ error: 'Retrospective session not found' });
          return;
        }

        let linkedProject = session.projectId && typeof session.projectId === 'object' ? session.projectId : null;
        if (!linkedProject) {
          linkedProject = await Project.findOne({
            $or: [
              ...(session.projectId ? [{ _id: session.projectId }] : []),
              ...(session.projectKey ? [{ key: session.projectKey }] : []),
              { 'retrospectives.shareToken': shareToken },
            ],
          }).select('lead members key name').lean();
        }

        const isAuthorized = checkCanAccessRetro(session, linkedProject, currentUser);
        if (!isAuthorized) {
          console.warn(
            `[Socket Security] Unauthorized join:retro access blocked for ${
              currentUser?.email || currentUser?.name || 'unauthenticated guest'
            } on retro ${shareToken}`
          );
          if (callback) {
            callback({
              error: 'Access Denied: You must be an assigned member of this project to join this retrospective.',
            });
          }
          return;
        }

        const roomName = `retro:${shareToken}`;
        socket.join(roomName);

        if (callback) {
          callback({
            success: true,
            cards: session?.cards || [],    
            room: roomName,
          });
        }

        socket.to(roomName).emit('participant:joined', {
          user: currentUser,
          timestamp: new Date(),
        });

        const participantEmail = currentUser?.email?.toLowerCase()?.trim();
        if (participantEmail) {
          RetroBoard.updateOne(
            { shareToken, 'attendees.email': participantEmail },
            {
              $set: {
                'attendees.$.lastActiveAt': new Date(),
                ...(currentUser.name ? { 'attendees.$.name': currentUser.name } : {}),
                ...(currentUser.id ? { 'attendees.$.userId': currentUser.id } : {}),
              },
            }
          ).then(async (res) => {
            if (res.matchedCount === 0) {
              await RetroBoard.updateOne(
                { shareToken },
                {
                  $push: {
                    attendees: {
                      userId: currentUser.id || null,
                      name: currentUser.name || participantEmail.split('@')[0],
                      email: participantEmail,
                      role: currentUser.role || 'Developer',
                      joinedAt: new Date(),
                      lastActiveAt: new Date(),
                    },
                  },
                }
              );
            }
          }).catch(() => {});
        }
      } catch (err) {
        console.error('[Socket] join:retro error:', err);
        if (callback) callback({ error: 'Failed to join session room' });
      }
    });

    socket.on('card:add', async (payload, callback) => {
      try {
        const parsed = cardAddSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid card data' });
          return;
        }

        const { shareToken, topicId, text } = parsed.data;

        const authUser = getAuthenticatedUser(payload);
        if (!authUser) {
          if (callback) {
            callback({ error: 'Authentication required to add cards. Please log in with your company account.' });
          }
          return;
        }
        const boardForCheck = await RetroBoard.findOne(
          { shareToken },
          'projectId projectKey shareToken createdBy'
        ).lean();
        if (boardForCheck && !(await checkBoardPermission(boardForCheck, authUser, 'cards.create'))) {
          if (callback) callback({ error: 'Permission denied: Your role cannot add cards.' });
          return;
        }

        let authorName = (authUser.name || 'Developer').trim();
        const authorEmail = authUser.email.toLowerCase().trim();

        if (authorEmail && (!authorName || authorName === authorEmail.split('@')[0] || authorName === 'Developer' || authorName === 'Teammate')) {
          const dbUser = await User.findOne({ email: authorEmail }).select('name').lean();
          if (dbUser?.name) {
            authorName = dbUser.name;
          }
        }

        const newCard = {
          cardId: crypto.randomUUID(),
          topicId,
          text: text.trim(),
          author: authorName,
          authorEmail: authorEmail,
          votes: 0,
          voters: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        const updatedBoard = await RetroBoard.findOneAndUpdate(
          { shareToken },
          { $push: { cards: newCard } },
          { new: true }
        );

        if (!updatedBoard) {
          if (callback) callback({ error: 'Retrospective session not found' });
          return;
        }

        const roomName = `retro:${shareToken}`;
        retroNamespace.to(roomName).emit('card:created', newCard);

        projectService.syncRetroBoardToProjects(shareToken, retroNamespace).catch(() => {});

        if (callback) callback({ success: true, card: newCard });
      } catch (err) {
        console.error('[Socket] card:add error:', err);
        if (callback) callback({ error: 'Failed to save card' });
      }
    });

    socket.on('card:edit', async (payload, callback) => {
      try {
        const parsed = cardEditSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid edit data' });
          return;
        }

        const { shareToken, cardId, text, assignedTo } = parsed.data;

        const authUser = getAuthenticatedUser(payload);
        if (!authUser) {
          if (callback) {
            callback({ error: 'Authentication required to edit cards. Please log in or rejoin the session.' });
          }
          return;
        }

        const existingBoard = await RetroBoard.findOne(
          { shareToken, 'cards.cardId': cardId },
          { 'cards.$': 1, projectId: 1, projectKey: 1, shareToken: 1, createdBy: 1, facilitatorEmail: 1, ownerEmail: 1 }
        ).lean();
        await attachLinkedProject(existingBoard);

        if (!existingBoard || !existingBoard.cards || existingBoard.cards.length === 0) {
          if (callback) callback({ error: 'Card or session not found' });
          return;
        }

        const targetCard = existingBoard.cards[0];
        const targetEmail = (targetCard.authorEmail || '').toLowerCase().trim();
        const userEmail = (authUser.email || '').toLowerCase().trim();
        const targetAuthor = (targetCard.author || '').toLowerCase().trim();
        const userName = (authUser.name || '').toLowerCase().trim();

        const isAuthor =
          Boolean(userEmail && targetEmail && userEmail === targetEmail) ||
          Boolean(!targetEmail && targetAuthor && userName && userName === targetAuthor);

        if (text !== undefined) {
          const canEdit = await checkBoardPermission(existingBoard, authUser, isAuthor ? 'cards.update' : 'cards.edit_others');
          if (!canEdit) {
            if (callback) {
              callback({
                error: isAuthor
                  ? 'Permission denied: Your role cannot edit cards.'
                  : "Permission denied: Your role cannot edit other people's cards.",
              });
            }
            return;
          }
        }

        if (assignedTo !== undefined && !(await checkBoardPermission(existingBoard, authUser, 'cards.assign'))) {
          if (callback) {
            callback({ error: 'Permission denied: Your role cannot assign action items.' });
          }
          return;
        }

        // Only allow assignedTo on action item cards
        if (assignedTo !== undefined && assignedTo !== null) {
          const actionTopics = (existingBoard.topics || []).filter((t) => {
            const title = (t.title || '').toLowerCase();
            return (
              title.includes('action') ||
              title.includes('deliverable') ||
              title.includes('task') ||
              t.topicId === 'topic-3'
            );
          });
          const actionTopicIds = new Set(actionTopics.map((t) => t.topicId));
          if (actionTopicIds.size > 0 && !actionTopicIds.has(targetCard.topicId)) {
            if (callback) {
              callback({ error: 'Only Action Items can be assigned to team members.' });
            }
            return;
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
          if (formattedAssignee && authUser) {
            setUpdates['cards.$.givenBy'] = (authUser.name || authUser.email?.split('@')[0] || '').trim() || null;
          }
        }

        const updatedBoard = await RetroBoard.findOneAndUpdate(
          { shareToken, 'cards.cardId': cardId },
          { $set: setUpdates },
          { new: true }
        );

        if (!updatedBoard) {
          if (callback) callback({ error: 'Card or session not found' });
          return;
        }

        if (assignedTo !== undefined) {
          await projectService.syncCardAssigneeToSprint(shareToken, cardId, assignedTo, setUpdates['cards.$.givenBy']);
        }

        const roomName = `retro:${shareToken}`;
        retroNamespace.to(roomName).emit('card:updated', {
          cardId,
          text: trimmedText,
          assignedTo: setUpdates['cards.$.assignedTo'],
          updatedAt: updatedTime,
        });

        if (updatedBoard?.cards) {
          retroNamespace.to(roomName).emit('cards:exported', {
            cards: updatedBoard.cards,
          });
        }

        if (callback) callback({ success: true, text: trimmedText, assignedTo: setUpdates['cards.$.assignedTo'] });
      } catch (err) {
        console.error('[Socket] card:edit error:', err);
        if (callback) callback({ error: 'Failed to update card' });
      }
    });

    // Ensures board.projectId holds the linked project document (lead + members),
    // so per-project role checks work even when the board was loaded without populate.
    async function attachLinkedProject(board) {
      if (!board) return board;
      if (board.projectId && typeof board.projectId === 'object' && Array.isArray(board.projectId.members)) {
        return board;
      }
      const or = [
        ...(board.projectId ? [{ _id: board.projectId }] : []),
        ...(board.projectKey ? [{ key: board.projectKey }] : []),
        ...(board.shareToken ? [{ 'retrospectives.shareToken': board.shareToken }] : []),
      ];
      if (or.length === 0) return board;
      const project = await Project.findOne({ $or: or }, 'key lead members').lean();
      if (project) board.projectId = project;
      return board;
    }

    function checkAdminOrManager(board, requester) {
      if (!requester) return false;
      const requesterEmail = (requester?.email || '').toLowerCase().trim();
      const requesterRole = (requester?.role || '').toLowerCase().trim();
      const requesterProjectRole = (requester?.projectRole || '').toLowerCase().trim();

      const isWsAdmin =
        requesterRole === 'admin' ||
        requesterRole.includes('admin') ||
        requesterProjectRole === 'admin' ||
        isSuperAdmin(requesterEmail);

      if (isWsAdmin) return true;

      // Manager/Lead rights are per project: they come only from this board's linked
      // project (checked below), never from the user's global role/projectRole.

      if (board?.createdBy) {
        const createdById =
          typeof board.createdBy === 'object'
            ? String(board.createdBy._id || board.createdBy.id || '')
            : String(board.createdBy);
        const createdByEmail =
          typeof board.createdBy === 'object'
            ? (board.createdBy.email || '').toLowerCase().trim()
            : '';
        if (
          (requester?.id && createdById === String(requester.id)) ||
          (requesterEmail && createdByEmail === requesterEmail)
        ) {
          return true;
        }
      }

      return false;
    }

    // Dynamic permission check for a retro board action (keys from the Roles & Permissions matrix).
    // Workspace Admins and the board's creator always pass; everyone else needs the permission
    // in the board's project (or their workspace role if they are not a project member).
    async function checkBoardPermission(board, requester, key) {
      if (!requester) return false;
      // Re-read the role so granting/removing Admin or changing roles applies without reconnecting.
      if (requester.email) {
        const fresh = await User.findOne(
          { email: requester.email.toLowerCase().trim() },
          'role projectRole status isApproved'
        ).lean();
        if (fresh) {
          requester = {
            ...requester,
            role: fresh.role,
            projectRole: fresh.projectRole,
            status: fresh.status,
            isApproved: fresh.isApproved,
          };
        }
      }
      if (checkAdminOrManager(board, requester)) return true;
      await attachLinkedProject(board);
      const linkedProject = board?.projectId && typeof board.projectId === 'object' ? board.projectId : null;
      return permissionService.hasBoardPermission(linkedProject, requester, key);
    }

    function checkCanAccessRetro(board, linkedProj, user) {
      if (!user || !user.isTokenVerified) return false;
      const userEmail = (user.email || '').toLowerCase().trim();
      if (!userEmail) return false;

      const userRole = (user.role || '').toLowerCase().trim();
      const userProjectRole = (user.projectRole || '').toLowerCase().trim();
      const isWsAdmin =
        userRole === 'admin' ||
        userRole.includes('admin') ||
        userProjectRole === 'admin' ||
        isSuperAdmin(userEmail);
      if (isWsAdmin) return true;

      if (board?.createdBy) {
        const createdById =
          typeof board.createdBy === 'object'
            ? String(board.createdBy._id || board.createdBy.id || '')
            : String(board.createdBy);
        const createdByEmail =
          typeof board.createdBy === 'object'
            ? (board.createdBy.email || '').toLowerCase().trim()
            : '';
        if (
          (user.id && createdById === String(user.id)) ||
          (createdByEmail && createdByEmail === userEmail)
        ) {
          return true;
        }
      }

      if (Array.isArray(board?.approvedMembers)) {
        const isApproved = board.approvedMembers.some(
          (m) => (typeof m === 'string' ? m : m.email || '').toLowerCase().trim() === userEmail
        );
        if (isApproved) return true;
      }

      const project =
        linkedProj ||
        ((board?.projectId && typeof board.projectId === 'object') ? board.projectId : null) ||
        ((board?.project && typeof board.project === 'object') ? board.project : null);

      if (project) {
        const leadEmail = (project.lead?.email || '').toLowerCase().trim();
        if (leadEmail && leadEmail === userEmail) return true;

        if (Array.isArray(project.members)) {
          const isMember = project.members.some(
            (m) => (m.email || '').toLowerCase().trim() === userEmail
          );
          if (isMember) return true;
        }
      }

      return false;
    }

    socket.on('card:move', async (payload, callback) => {
      try {
        const parsed = cardMoveSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid move data' });
          return;
        }

        const { shareToken, cardId, targetTopicId } = parsed.data;

        const requester = getAuthenticatedUser(payload);
        if (!requester) {
          if (callback) callback({ error: 'Authentication required to move cards.' });
          return;
        }

        const board = await RetroBoard.findOne({ shareToken }).populate('projectId').lean();
        if (!board) {
          if (callback) callback({ error: 'Card or session not found' });
          return;
        }
        await attachLinkedProject(board);

        if (!(await checkBoardPermission(board, requester, 'cards.move'))) {
          console.warn(
            `[Socket Security] Unauthorized cross-question card move blocked for user ${
              requester?.email || requester?.name || 'anonymous'
            }`
          );
          if (callback) {
            callback({
              error: 'Permission denied: Your role cannot move cards between questions.',
            });
          }
          return;
        }

        const targetCard = board.cards?.find((c) => c.cardId === cardId);
        if (targetCard && (targetCard.isExportedToActionItems || targetCard.assignedSprintName || targetCard.assignedTo?.name)) {
          if (callback) callback({ error: 'Assigned action item cards cannot be moved.' });
          return;
        }

        const updatedTime = new Date();

        const updatedBoard = await RetroBoard.findOneAndUpdate(
          { shareToken, 'cards.cardId': cardId },
          {
            $set: {
              'cards.$.topicId': targetTopicId,
              'cards.$.updatedAt': updatedTime,
            },
          },
          { new: true }
        );

        if (!updatedBoard) {
          if (callback) callback({ error: 'Card or session not found' });
          return;
        }

        const roomName = `retro:${shareToken}`;
        retroNamespace.to(roomName).emit('card:moved', {
          cardId,
          targetTopicId,
          updatedAt: updatedTime,
        });

        if (callback) callback({ success: true, cardId, targetTopicId });
      } catch (err) {
        console.error('[Socket] card:move error:', err);
        if (callback) callback({ error: 'Failed to move card' });
      }
    });

    socket.on('cards:reorder', async (payload, callback) => {
      try {
        const parsed = cardsReorderSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid reorder data' });
          return;
        }

        const { shareToken, topicId, cardIds } = parsed.data;

        const requester = getAuthenticatedUser(payload);
        if (!requester) {
          if (callback) callback({ error: 'Authentication required to reorder cards.' });
          return;
        }

        const board = await RetroBoard.findOne({ shareToken }).populate('projectId').lean();
        if (!board) {
          if (callback) callback({ error: 'Session not found' });
          return;
        }
        await attachLinkedProject(board);

        if (!(await checkBoardPermission(board, requester, 'cards.move'))) {
          console.warn(
            `[Socket Security] Unauthorized cards reorder blocked for user ${
              requester?.email || requester?.name || 'anonymous'
            }`
          );
          if (callback) {
            callback({
              error: 'Permission denied: Your role cannot reorder cards.',
            });
          }
          return;
        }

        const result = await retroService.reorderCards(shareToken, topicId, cardIds, requester);

        const roomName = `retro:${shareToken}`;
        retroNamespace.to(roomName).emit('cards:reordered', result);

        if (callback) callback({ success: true, ...result });
      } catch (err) {
        console.error('[Socket] cards:reorder error:', err);
        if (callback) callback({ error: 'Failed to reorder cards' });
      }
    });

    socket.on('card:delete', async (payload, callback) => {
      try {
        const parsed = cardDeleteSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid delete data' });
          return;
        }

        const { shareToken, cardId } = parsed.data;

        const authUser = getAuthenticatedUser(payload);
        if (!authUser) {
          if (callback) {
            callback({ error: 'Authentication required to delete cards. Please log in or rejoin the session.' });
          }
          return;
        }

        const board = await RetroBoard.findOne(
          { shareToken, 'cards.cardId': cardId },
          { createdBy: 1, projectId: 1, projectKey: 1, shareToken: 1, 'cards.$': 1 }
        ).populate('projectId').lean();
        await attachLinkedProject(board);

        if (!board || !board.cards || board.cards.length === 0) {
          if (callback) callback({ error: 'Card or session not found' });
          return;
        }

        const targetCard = board.cards[0];
        const targetEmail = (targetCard.authorEmail || '').toLowerCase().trim();
        const userEmail = (authUser.email || '').toLowerCase().trim();
        const targetAuthor = (targetCard.author || '').toLowerCase().trim();
        const userName = (authUser.name || '').toLowerCase().trim();

        const isAuthor =
          Boolean(userEmail && targetEmail && userEmail === targetEmail) ||
          Boolean(targetAuthor && userName && userName === targetAuthor);

        const isPrivileged = await checkBoardPermission(board, authUser, 'cards.delete_others');
        const canDeleteOwn = isAuthor && (await checkBoardPermission(board, authUser, 'cards.delete'));

        if (!isPrivileged && !canDeleteOwn) {
          console.warn(
            `[Socket Security] Unauthorized card deletion attempt on card ${cardId} by ${
              authUser.email || authUser.name
            }`
          );
          if (callback) {
            callback({ error: 'Permission denied: Your role cannot delete this card.' });
          }
          return;
        }

        const updatedBoard = await RetroBoard.findOneAndUpdate(
          { shareToken },
          { $pull: { cards: { cardId } } },
          { new: true }
        );

        if (!updatedBoard) {
          if (callback) callback({ error: 'Session not found' });
          return;
        }

        const roomName = `retro:${shareToken}`;
        retroNamespace.to(roomName).emit('card:deleted', { cardId });

        projectService.syncRetroBoardToProjects(shareToken, retroNamespace).catch(() => {});

        if (callback) callback({ success: true, cardId });
      } catch (err) {
        console.error('[Socket] card:delete error:', err);
        if (callback) callback({ error: 'Failed to remove card' });
      }
    });

    socket.on('card:vote', async (payload, callback) => {
      try {
        const parsed = cardVoteSchema.safeParse(payload);
        if (!parsed.success) {
          if (callback) callback({ error: parsed.error.issues[0]?.message || 'Invalid vote data' });
          return;
        }

        const { shareToken, cardId } = parsed.data;

        const authUser = getAuthenticatedUser(payload);
        if (!authUser) {
          if (callback) {
            callback({ error: 'Authentication required to vote. Please log in with your company account.' });
          }
          return;
        }
        const voterName = (authUser.name || 'Developer').trim();
        const normalizedEmail = authUser.email.toLowerCase().trim();
        const voterIdentifier = normalizedEmail || voterName;

        const cardDoc = await RetroBoard.findOne(
          { shareToken, 'cards.cardId': cardId },
          { 'cards.$': 1 }
        ).lean();

        if (!cardDoc || !cardDoc.cards || cardDoc.cards.length === 0) {
          if (callback) callback({ error: 'Card or session not found' });
          return;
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
            { shareToken, 'cards.cardId': cardId },
            {
              $pull: { 'cards.$.voters': { $in: pullCandidates } },
              $inc: { 'cards.$.votes': -1 },
            },
            { new: true }
          );
          hasVoted = false;
        } else {
          updatedBoard = await RetroBoard.findOneAndUpdate(
            { shareToken, 'cards.cardId': cardId },
            {
              $addToSet: { 'cards.$.voters': voterIdentifier },
              $inc: { 'cards.$.votes': 1 },
            },
            { new: true }
          );
          hasVoted = true;
        }

        if (!updatedBoard) {
          if (callback) callback({ error: 'Failed to update vote' });
          return;
        }

        const updatedCard = updatedBoard.cards.find((c) => c.cardId === cardId);
        const latestVotes = Math.max(0, updatedCard?.votes || 0);
        const latestVoters = updatedCard?.voters || [];

        const roomName = `retro:${shareToken}`;
        retroNamespace.to(roomName).emit('card:voted', {
          cardId,
          votes: latestVotes,
          voters: latestVoters,
        });

        if (callback) {
          callback({
            success: true,
            votes: latestVotes,
            voters: latestVoters,
            hasVoted,
            action: hasVoted ? 'liked' : 'unliked',
          });
        }
      } catch (err) {
        console.error('[Socket] card:vote error:', err);
        if (callback) callback({ error: 'Failed to toggle vote' });
      }
    });

    socket.on('session:end', async (payload, callback) => {
      try {
        const { shareToken, retroId } = payload || {};
        const query = shareToken ? { shareToken } : { _id: retroId };
        const board = await RetroBoard.findOne(query).populate('projectId');
        if (!board) {
          if (callback) callback({ error: 'Retrospective session not found' });
          return;
        }

        let linkedProject = board.projectId && typeof board.projectId === 'object' ? board.projectId : null;
        if (!linkedProject) {
          linkedProject = await Project.findOne({
            $or: [
              ...(board.projectId ? [{ _id: board.projectId }] : []),
              ...(board.projectKey ? [{ key: board.projectKey }] : []),
              { 'retrospectives.shareToken': board.shareToken },
            ],
          }).lean();
          if (linkedProject) {
            board.projectId = linkedProject;
          }
        }

        const requester = getAuthenticatedUser(payload);
        if (!(await checkBoardPermission(board, requester, 'retros.end_session'))) {
          console.warn(
            `[Socket Security] Unauthorized session:end attempt blocked for user ${
              requester?.email || requester?.name || 'unknown'
            }`
          );
          if (callback) {
            callback({
              error: 'Permission denied: Your role cannot end this session.',
            });
          }
          return;
        }

        board.status = 'completed';
        await board.save();

        if (board.projectId || board.projectKey) {
          const projectQuery = board.projectId && board.projectId._id
            ? { _id: board.projectId._id }
            : (board.projectId ? { _id: board.projectId } : { key: board.projectKey });

          const updateSet = { 'retrospectives.$.status': 'completed' };
          const m = await Project.updateOne(
            { ...projectQuery, 'retrospectives.shareToken': board.shareToken },
            { $set: updateSet }
          );
          if (!m || m.matchedCount === 0) {
            await Project.updateOne(
              { ...projectQuery, 'retrospectives.id': board._id.toString() },
              { $set: updateSet }
            );
          }
        }

        const roomName = `retro:${board.shareToken}`;
        retroNamespace.to(roomName).emit('session:ended', {
          status: 'completed',
          retroId: board._id,
          shareToken: board.shareToken,
        });

        if (callback) callback({ success: true, status: 'completed' });
      } catch (err) {
        console.error('[Socket] session:end error:', err);
        if (callback) callback({ error: 'Failed to end session' });
      }
    });

    socket.on('session:reopen', async (payload, callback) => {
      try {
        const { shareToken, retroId } = payload || {};
        const query = shareToken ? { shareToken } : { _id: retroId };
        const board = await RetroBoard.findOne(query).populate('projectId');
        if (!board) {
          if (callback) callback({ error: 'Retrospective session not found' });
          return;
        }

        let linkedProject = board.projectId && typeof board.projectId === 'object' ? board.projectId : null;
        if (!linkedProject) {
          linkedProject = await Project.findOne({
            $or: [
              ...(board.projectId ? [{ _id: board.projectId }] : []),
              ...(board.projectKey ? [{ key: board.projectKey }] : []),
              { 'retrospectives.shareToken': board.shareToken },
            ],
          }).lean();
          if (linkedProject) {
            board.projectId = linkedProject;
          }
        }

        const requester = getAuthenticatedUser(payload);
        if (!(await checkBoardPermission(board, requester, 'retros.end_session'))) {
          console.warn(
            `[Socket Security] Unauthorized session:reopen attempt blocked for user ${
              requester?.email || requester?.name || 'unknown'
            }`
          );
          if (callback) {
            callback({
              error: 'Permission denied: Your role cannot reopen this session.',
            });
          }
          return;
        }

        board.status = 'active';
        await board.save();

        if (board.projectId || board.projectKey) {
          const projectQuery = board.projectId && board.projectId._id
            ? { _id: board.projectId._id }
            : (board.projectId ? { _id: board.projectId } : { key: board.projectKey });

          const updateSet = { 'retrospectives.$.status': 'active' };
          const m = await Project.updateOne(
            { ...projectQuery, 'retrospectives.shareToken': board.shareToken },
            { $set: updateSet }
          );
          if (!m || m.matchedCount === 0) {
            await Project.updateOne(
              { ...projectQuery, 'retrospectives.id': board._id.toString() },
              { $set: updateSet }
            );
          }
        }

        const roomName = `retro:${board.shareToken}`;
        retroNamespace.to(roomName).emit('session:reopened', {
          status: 'active',
          retroId: board._id,
          shareToken: board.shareToken,
        });

        if (callback) callback({ success: true, status: 'active' });
      } catch (err) {
        console.error('[Socket] session:reopen error:', err);
        if (callback) callback({ error: 'Failed to reopen session' });
      }
    });

    socket.on('disconnect', () => {
      if (currentShareToken) {
        const roomName = `retro:${currentShareToken}`;
        socket.to(roomName).emit('participant:left', {
          user: currentUser,
          timestamp: new Date(),
        });
      }
    });
  });

  return retroNamespace;
}

export default initRetroSocket;
