import mongoose from 'mongoose';
import crypto from 'crypto';

const backlogItemSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      default: () => `item-${crypto.randomUUID().slice(0, 8)}`,
    },
    cardId: {
      type: String,
      trim: true,
      default: null,
    },
    title: {
      type: String,
      required: [true, 'Item title is required'],
      trim: true,
      maxlength: 1000,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    type: {
      type: String,
      enum: ['story', 'task', 'bug', 'action_item'],
      default: 'story',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      default: 'medium',
    },
    status: {
      type: String,
      enum: ['todo', 'in_progress', 'in_review', 'done'],
      default: 'todo',
    },
    dueDate: {
      type: String,
      trim: true,
      default: null,
    },
    storyPoints: {
      type: Number,
      default: 3,
      min: 0,
      max: 100,
    },
    assignee: {
      name: { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true },
      avatar: { type: String, trim: true },
    },
    givenBy: { type: String, trim: true },
    managerName: { type: String, trim: true },
    // Set automatically whenever the status changes (see stampStatusDates in project.service.js).
    inProgressAt: { type: Date, default: null },
    inReviewAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    completedBy: { type: String, trim: true, default: null },
    sourceRetroId: { type: String },
    sourceRetroTitle: { type: String },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false, strict: false }
);

const sprintSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      default: () => `sprint-${crypto.randomUUID().slice(0, 8)}`,
    },
    name: {
      type: String,
      required: [true, 'Sprint name is required'],
      trim: true,
      maxlength: 150,
    },
    number: {
      type: Number,
      required: true,
      default: 1,
    },
    status: {
      type: String,
      enum: ['active', 'pending', 'completed', 'upcoming'],
      default: 'pending',
    },
    startDate: {
      type: String,
      default: () => new Date().toISOString().split('T')[0],
    },
    endDate: {
      type: String,
      default: () => {
        const now = new Date();
        return new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)).toISOString().split('T')[0];
      },
    },
    goal: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
    },
    daysLeft: {
      type: Number,
      default: 14,
    },
    totalStoryPoints: {
      type: Number,
      default: 0,
    },
    completedStoryPoints: {
      type: Number,
      default: 0,
    },
    openBlockers: {
      type: Number,
      default: 0,
    },
    items: [backlogItemSchema],
  },
  { _id: false }
);

const projectMemberSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      default: () => `m-${crypto.randomUUID().slice(0, 8)}`,
    },
    name: {
      type: String,
      required: [true, 'Member name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Member email is required'],
      trim: true,
      lowercase: true,
    },
    role: {
      type: String,
      trim: true,
      default: 'Developer',
    },
    avatar: {
      type: String,
      default: 'DEV',
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const projectRetroLinkSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    shareToken: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    scheduledDate: { type: String, default: () => new Date().toISOString().split('T')[0] },
    startDate: { type: String, default: null },
    endDate: { type: String, default: null },
    status: {
      type: String,
      enum: ['active', 'completed', 'draft'],
      default: 'active',
    },
    sprintName: { type: String, default: 'Sprint Active' },
    topicsCount: { type: Number, default: 3 },
    cardsCount: { type: Number, default: 0 },
    actionItemsCount: { type: Number, default: 0 },
    // Action cards on the retro board that nobody has been assigned to yet (not in any sprint backlog).
    unassignedCardsCount: { type: Number, default: 0 },
    actionItemsExported: { type: Boolean, default: false },
  },
  { _id: false }
);

const velocityMetricSchema = new mongoose.Schema(
  {
    sprintName: { type: String, required: true },
    committedPoints: { type: Number, default: 0 },
    completedPoints: { type: Number, default: 0 },
  },
  { _id: false }
);

const projectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Project name is required'],
      trim: true,
      maxlength: 120,
    },
    key: {
      type: String,
      required: [true, 'Project key is required'],
      uppercase: true,
      trim: true,
      maxlength: 10,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    type: {
      type: String,
      enum: ['scrum', 'kanban'],
      default: 'scrum',
    },
    healthStatus: {
      type: String,
      enum: ['on_track', 'at_risk', 'delayed'],
      default: 'on_track',
      index: true,
    },
    cadence: {
      type: String,
      enum: ['1_week', '2_weeks', '3_weeks', 'custom'],
      default: '2_weeks',
    },
    customCadenceDays: {
      type: Number,
      default: 14,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    autoMonthlyRetro: {
      type: Boolean,
      default: true,
    },
    lead: {
      id: { type: String, default: 'lead-1' },
      name: { type: String, default: 'Project Lead' },
      email: { type: String, default: () => (process.env.SUPER_ADMIN_EMAIL || 'admin@retroflow.io').toLowerCase().trim() },
      avatar: { type: String, default: 'PL' },
    },
    members: [projectMemberSchema],
    sprints: [sprintSchema],
    retrospectives: [projectRetroLinkSchema],
    velocityHistory: [velocityMetricSchema],
    // Stable per-project action item numbers (shown as KEY-<n>, e.g. MOLT-12).
    // actionItemNumbers maps an item's identity (its card id or item id) to its number.
    actionItemCounter: {
      type: Number,
      default: 0,
    },
    actionItemNumbers: {
      type: Map,
      of: Number,
      default: undefined,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: (doc, ret) => {
        ret.id = ret._id.toString();
        ret.activeSprint = ret.sprints?.find((s) => s.status === 'active') || ret.sprints?.[0] || null;
        return ret;
      },
    },
  }
);

projectSchema.index({ key: 1 });
projectSchema.index({ key: 1, createdBy: 1 });
projectSchema.index({ 'members.email': 1 });
projectSchema.index({ 'lead.email': 1 });
projectSchema.index({ createdAt: -1 });

export const Project = mongoose.model('Project', projectSchema);
export default Project;
