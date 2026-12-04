import { z } from 'zod';
import { emailValidation, isAllowedCompanyEmail } from './auth.js';

const COMPANY_EMAIL_MESSAGE = 'Only official @digiflux.io or @internal.digiflux.io emails are allowed';
const companyEmailValidation = emailValidation.refine((val) => isAllowedCompanyEmail(val), {
  message: COMPANY_EMAIL_MESSAGE,
});

const memberInputSchema = z.object({
  name: z
    .string({ required_error: 'Member name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be under 80 characters'),
  email: companyEmailValidation,
  role: z
    .enum(['Manager', 'Developer', 'QA', 'QA / Tester', 'DevOps', 'Project Lead', 'Viewer'])
    .default('Developer'),
});

export const createProjectSchema = z.object({
  name: z
    .string({ required_error: 'Project name is required' })
    .trim()
    .min(2, 'Project name must be at least 2 characters')
    .max(120, 'Project name must be under 120 characters'),
  key: z
    .string({ required_error: 'Project key is required' })
    .trim()
    .min(2, 'Key must be at least 2 characters')
    .max(8, 'Key must be at most 8 characters')
    .regex(/^[A-Za-z0-9]+$/, 'Key must be alphanumeric'),
  description: z
    .string({ required_error: 'Project description is required' })
    .trim()
    .min(3, 'Project description must be at least 3 characters')
    .max(1000, 'Project description must be under 1000 characters'),
  type: z.enum(['scrum', 'kanban']).default('scrum'),
  cadence: z.enum(['1_week', '2_weeks', '3_weeks', 'custom']).default('2_weeks'),
  customCadenceDays: z.coerce.number().min(1).max(90).optional(),
  autoMonthlyRetro: z.boolean().optional().default(true),
  leadId: z.string().optional(),
  lead: z
    .object({
      id: z.string().optional(),
      name: z.string().min(2, 'Lead name is required'),
      email: z
        .string()
        .email('Valid lead email is required')
        .refine((val) => isAllowedCompanyEmail(val), { message: COMPANY_EMAIL_MESSAGE }),
      role: z.enum(['Manager', 'Developer', 'QA', 'QA / Tester', 'DevOps', 'Project Lead', 'Viewer']).optional().default('Manager'),
      avatar: z.string().optional(),
    })
    .optional(),
  members: z
    .array(memberInputSchema)
    .min(1, 'Please assign at least one team member to the project')
    .default([]),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  type: z.enum(['scrum', 'kanban']).optional(),
  cadence: z.enum(['1_week', '2_weeks', '3_weeks', 'custom']).optional(),
  customCadenceDays: z.coerce.number().min(1).max(90).optional(),
  healthStatus: z.enum(['on_track', 'at_risk', 'delayed']).optional(),
  autoMonthlyRetro: z.boolean().optional(),
});

export const addMemberSchema = memberInputSchema;

export const exportActionItemsSchema = z.object({
  sprintId: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string().optional(),
        cardId: z.string().optional(),
        title: z
          .string({ required_error: 'Action item title is required' })
          .trim()
          .min(1, 'Action item title is required'),
        description: z.string().trim().optional().default(''),
        priority: z.enum(['low', 'medium', 'high', 'critical']).optional().default('high'),
        storyPoints: z.number().min(0).max(100).optional().default(3),
        assignee: z
          .object({
            name: z.string(),
            email: z.string().optional(),
            avatar: z.string().optional(),
          })
          .optional(),
        sourceRetroId: z.string().optional(),
        sourceRetroTitle: z.string().optional(),
        dueDate: z.string().nullable().optional(),
      })
    )
    .min(1, 'At least one action item is required for export'),
});

export const updateSprintItemStatusSchema = z
  .object({
    status: z.enum(['todo', 'in_progress', 'in_review', 'done']).optional(),
    dueDate: z.string().nullable().optional(),
    assignee: z
      .object({
        name: z.string(),
        email: z.string().optional(),
        avatar: z.string().optional(),
      })
      .nullable()
      .optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined || data.dueDate !== undefined || data.assignee !== undefined,
    {
      message: 'Either status, dueDate, or assignee must be provided',
    }
  );

export const createSprintSchema = z
  .object({
    name: z.string().trim().max(150).optional(),
    startDate: z
      .string({ required_error: 'Start date is required' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be in YYYY-MM-DD format'),
    endDate: z
      .string({ required_error: 'End date is required' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be in YYYY-MM-DD format'),
    goal: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) => {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      return !isNaN(start) && !isNaN(end) && end >= start;
    },
    {
      message: 'End date cannot be earlier than start date',
      path: ['endDate'],
    }
  )
  .refine(
    (data) => {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      const diffDays = Math.round((end - start) / 86400000);
      return diffDays <= 90;
    },
    {
      message: 'Sprint duration cannot exceed 90 days',
      path: ['endDate'],
    }
  );

export const updateSprintDatesSchema = z
  .object({
    startDate: z
      .string({ required_error: 'Start date is required' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be in YYYY-MM-DD format'),
    endDate: z
      .string({ required_error: 'End date is required' })
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be in YYYY-MM-DD format'),
    goal: z.string().trim().max(500).optional(),
    name: z.string().trim().max(150).optional(),
  })
  .refine(
    (data) => {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      return !isNaN(start) && !isNaN(end) && end >= start;
    },
    {
      message: 'End date cannot be earlier than start date',
      path: ['endDate'],
    }
  )
  .refine(
    (data) => {
      const start = new Date(data.startDate).getTime();
      const end = new Date(data.endDate).getTime();
      const diffDays = Math.round((end - start) / 86400000);
      return diffDays <= 90;
    },
    {
      message: 'Sprint duration cannot exceed 90 days',
      path: ['endDate'],
    }
  );

export const inviteProjectMembersSchema = z.object({
  emails: z
    .array(companyEmailValidation)
    .min(1, 'At least one email address must be selected to send invitations'),
  message: z.string().trim().max(500).optional(),
});
