import Project from '../models/Project.js';
import RetroBoard from '../models/RetroBoard.js';

const escapeRegex = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Takes a removed member off their unfinished tasks (they become "Not assigned").
 * Finished tasks keep their assignee as history. Retro cards must be cleared too, because
 * syncProjectRetrospectives copies the card's assignee back onto the sprint item.
 *
 * @param {object} member  { email, name }
 * @param {object|null} project  limit to this project; null = every project in the workspace
 */
export async function releaseAssignments({ email, name }, project = null) {
  const cleanEmail = (email || '').trim();
  if (!cleanEmail) return;
  const emailRx = new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, 'i');

  // Some assignments hold only a name. Use it only when nobody left in the project shares it.
  const cleanName = (name || '').trim().toLowerCase();
  const nameIsUnique =
    Boolean(project && cleanName) &&
    ![...(project.members || []), project.lead].some(
      (m) =>
        (m?.name || '').trim().toLowerCase() === cleanName &&
        (m?.email || '').trim().toLowerCase() !== cleanEmail.toLowerCase()
    );
  const nameRx = nameIsUnique ? new RegExp(`^\\s*${escapeRegex(cleanName)}\\s*$`, 'i') : null;

  const openAndAssigned = (id, field) => ({
    [`${id}.status`]: { $ne: 'done' },
    $or: [
      { [`${id}.${field}.email`]: emailRx },
      ...(nameRx ? [{ [`${id}.${field}.email`]: { $in: [null, ''] }, [`${id}.${field}.name`]: nameRx }] : []),
    ],
  });

  const boardScope = project
    ? { $or: [{ projectId: project._id }, { projectId: null, projectKey: project.key }] }
    : {};

  // Native collection: one atomic update, no Mongoose casting of the nested filters.
  // Cards first, so a sync running in between cannot copy the old assignee back.
  await RetroBoard.collection.updateMany(
    { ...boardScope, 'cards.0': { $exists: true } },
    { $set: { 'cards.$[c].assignedTo': { name: null, email: null, avatar: null } } },
    { arrayFilters: [openAndAssigned('c', 'assignedTo')] }
  );
  await Project.collection.updateMany(
    { ...(project ? { _id: project._id } : {}), 'sprints.0': { $exists: true } },
    { $unset: { 'sprints.$[s].items.$[i].assignee': '' } },
    { arrayFilters: [{ 's.items.0': { $exists: true } }, openAndAssigned('i', 'assignee')] }
  );
}
