// Repair: retro cards that were assigned/exported to a sprint but are missing from the sprint
// backlog (an old export bug merged action items that shared the same text into one).
// Idempotent: a card already in any sprint backlog, or removed from one, is skipped.
import crypto from 'crypto';
import { Project } from '../models/Project.js';
import RetroBoardModel from '../models/RetroBoard.js';

const RetroBoard = RetroBoardModel.RetroBoard || RetroBoardModel;

export async function repairCollapsedActionItems(projectKey, { apply = false, log = console.log } = {}) {
  const project = await Project.findOne({ key: String(projectKey).toUpperCase() });
  if (!project) {
    log(`[Repair] Project ${projectKey} not found; nothing to do.`);
    return 0;
  }

  const retros = await RetroBoard.find({ $or: [{ projectId: project._id }, { projectKey: project.key }] });
  let added = 0;
  for (const retro of retros) {
    const exported = (retro.cards || []).filter((c) => c.isExportedToActionItems && c.assignedSprintName && !c.isSprintRemoved);
    for (const card of exported) {
      const sprint = project.sprints.find((s) => s.name === card.assignedSprintName);
      if (!sprint) { log(`[Repair]   skip card ${card.cardId}: sprint "${card.assignedSprintName}" not found`); continue; }
      const ids = new Set([card.cardId, card._id?.toString()].filter(Boolean));
      const inAnySprint = project.sprints.some((s) => (s.items || []).some((it) => ids.has(it.cardId)));
      if (inAnySprint) continue;
      const template = sprint.items.find((it) => it.sourceRetroId === retro._id.toString() || it.sourceRetroId === retro.shareToken);
      const item = {
        id: `act-${crypto.randomUUID().slice(0, 8)}`,
        cardId: card.cardId || card._id.toString(),
        title: (card.text || '').trim(),
        description: '',
        type: 'action_item',
        priority: card.priority || template?.priority || 'high',
        status: 'todo',
        dueDate: card.dueDate || template?.dueDate || sprint.endDate || null,
        storyPoints: template?.storyPoints || 3,
        assignee: card.assignedTo?.name ? { name: card.assignedTo.name, email: card.assignedTo.email, avatar: card.assignedTo.avatar } : undefined,
        givenBy: template?.givenBy,
        managerName: template?.managerName,
        sourceRetroId: template?.sourceRetroId || retro._id.toString(),
        sourceRetroTitle: template?.sourceRetroTitle || retro.title,
        createdAt: new Date(),
      };
      log(`[Repair]   ${apply ? 'ADD' : 'would add'} → ${project.key} / ${sprint.name}: card ${item.cardId}, assignee ${item.assignee?.name || '-'}, "${item.title.slice(0, 50)}..."`);
      if (apply) sprint.items.push(item);
      added++;
    }
  }

  if (apply && added) {
    for (const s of project.sprints) {
      s.totalStoryPoints = (s.items || []).reduce((a, it) => a + (Number(it.storyPoints) || 0), 0);
      s.completedStoryPoints = (s.items || []).filter((it) => it.status === 'done').reduce((a, it) => a + (Number(it.storyPoints) || 0), 0);
    }
    await project.save();
  }
  log(`[Repair] ${project.key}: ${apply ? 'added' : 'would add'} ${added} item(s).`);
  return added;
}

// Cleanup: remove a sprint action item that matches no retro card when another item in the same
// sprint (same title + same assignee) does match a card, i.e. a stale leftover of the old merged export.
export async function removeOrphanDuplicateActionItems(projectKey, { apply = false, log = console.log } = {}) {
  const project = await Project.findOne({ key: String(projectKey).toUpperCase() });
  if (!project) {
    log(`[Cleanup] Project ${projectKey} not found; nothing to do.`);
    return 0;
  }

  const retros = await RetroBoard.find({ $or: [{ projectId: project._id }, { projectKey: project.key }] });
  const norm = (s) => (s || '').toLowerCase().trim();
  const key = (title, name) => `${norm(title)}|${norm(name)}`;
  // Only cards actually exported to a sprint count as a match (other columns can share the same text).
  const exportedIds = new Set();
  const expectedPerKey = new Map(); // "sprint|title|assignee" -> number of exported cards
  for (const retro of retros) {
    for (const c of retro.cards || []) {
      if (!c.isExportedToActionItems || !c.assignedSprintName || c.isSprintRemoved) continue;
      if (c.cardId) exportedIds.add(c.cardId);
      if (c._id) exportedIds.add(c._id.toString());
      const k = `${c.assignedSprintName}|${key(c.text, c.assignedTo?.name)}`;
      expectedPerKey.set(k, (expectedPerKey.get(k) || 0) + 1);
    }
  }

  let removed = 0;
  for (const sprint of project.sprints) {
    const items = sprint.items || [];
    const groups = new Map();
    for (const it of items) {
      const k = `${sprint.name}|${key(it.title, it.assignee?.name)}`;
      if (!expectedPerKey.has(k)) continue; // not from an exported card: leave alone
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    const drop = new Set();
    for (const [k, group] of groups) {
      let extra = group.length - expectedPerKey.get(k);
      // Drop extras that match no exported card and are not done; keep the correctly linked ones.
      for (const it of group) {
        if (extra <= 0) break;
        if (it.status === 'done' || (it.cardId && exportedIds.has(it.cardId))) continue;
        drop.add(it);
        extra--;
      }
    }
    for (const it of drop) {
      log(`[Cleanup]   ${apply ? 'REMOVE' : 'would remove'} → ${project.key} / ${sprint.name}: item ${it.id}, cardId ${it.cardId || '-'}, assignee ${it.assignee?.name || '-'}, "${(it.title || '').slice(0, 50)}..."`);
      removed++;
    }
    if (apply && drop.size) {
      sprint.items = items.filter((it) => !drop.has(it));
      sprint.totalStoryPoints = sprint.items.reduce((a, it) => a + (Number(it.storyPoints) || 0), 0);
      sprint.completedStoryPoints = sprint.items.filter((it) => it.status === 'done').reduce((a, it) => a + (Number(it.storyPoints) || 0), 0);
    }
  }
  if (apply && removed) await project.save();
  log(`[Cleanup] ${project.key}: ${apply ? 'removed' : 'would remove'} ${removed} item(s).`);
  return removed;
}
