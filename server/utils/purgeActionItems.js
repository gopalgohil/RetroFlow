import Project from '../models/Project.js';
import RetroBoard from '../models/RetroBoard.js';

const unique = (list) => [...new Set(list.filter(Boolean).map(String))];

/** Query for a board by _id or share token (a token used as _id would throw a CastError). */
export const boardQuery = (...refs) => {
  const tokens = unique(refs);
  const ids = tokens.filter((t) => /^[0-9a-fA-F]{24}$/.test(t));
  return {
    $or: [{ shareToken: { $in: tokens } }, ...(ids.length ? [{ _id: { $in: ids } }] : [])],
  };
};

/** Deletes every task that came from this retro, in all sprints of all projects. */
export async function purgeRetroActionItems(refs, cards = []) {
  const tokens = unique(refs);
  const cardIds = unique(cards.map((c) => c.cardId));
  if (!tokens.length) return;

  const match = {
    $or: [
      { sourceRetroId: { $in: tokens } },
      ...(cardIds.length ? [{ cardId: { $in: cardIds } }] : []),
    ],
  };
  const projects = await Project.find({ 'sprints.items': { $elemMatch: match } }, '_id').lean();
  if (!projects.length) return;
  const ids = projects.map((p) => p._id);

  await Project.collection.updateMany(
    { _id: { $in: ids } },
    { $pull: { 'sprints.$[s].items': match } },
    { arrayFilters: [{ 's.items.0': { $exists: true } }] }
  );

  for (const project of await Project.find({ _id: { $in: ids } })) {
    for (const sp of project.sprints) {
      const points = (list) => list.reduce((n, i) => n + (Number(i.storyPoints) || 0), 0);
      sp.totalStoryPoints = points(sp.items);
      sp.completedStoryPoints = points(sp.items.filter((i) => i.status === 'done'));
    }
    await project.save();
  }
}

/**
 * After a sprint is deleted: flag its retro cards as removed, so they neither show in anyone's
 * Action Items nor get copied back into a sprint. The cards stay on the retro board.
 */
export async function releaseSprintCards(project, sprint) {
  const boardIds = unique((project.retrospectives || []).flatMap((r) => [r.id, r.shareToken]));
  const own = {
    $or: [
      { projectId: project._id },
      { projectId: null, projectKey: project.key },
      ...(boardIds.length ? boardQuery(...boardIds).$or : []),
    ],
  };
  const flag = { $set: { 'cards.$[c].isSprintRemoved': true } };
  const items = sprint.items || [];

  const cardIds = unique(
    items.flatMap((i) => [i.cardId, i.id, (i.id || '').replace(/^act-/, '')])
  );
  const or = [
    ...(cardIds.length ? [{ 'c.cardId': { $in: cardIds } }] : []),
    ...(sprint.name ? [{ 'c.assignedSprintName': sprint.name }] : []),
  ];
  if (or.length) {
    const scope = RetroBoard.find(own).cast(RetroBoard);
    await RetroBoard.collection.updateMany(
      { ...scope, 'cards.0': { $exists: true } }, flag, { arrayFilters: [{ $or: or }] }
    );
  }

  // Older tasks have no card id: match by text, only inside the retro they came from.
  for (const item of items.filter((i) => !i.cardId && i.sourceRetroId && i.title)) {
    const scope = RetroBoard.find(boardQuery(item.sourceRetroId)).cast(RetroBoard);
    await RetroBoard.collection.updateMany(
      { ...scope, 'cards.0': { $exists: true } }, flag, { arrayFilters: [{ 'c.text': item.title }] }
    );
  }
}
