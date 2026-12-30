import { defineSchema, defineTable } from 'convex/server';
import { eventFields, issueFields } from './validators';

export default defineSchema({
  issues: defineTable(issueFields)
    .index('by_board_number', ['board', 'number'])
    .index('by_board_project', ['board', 'project', 'number'])
    .index('by_parent', ['parent'])
    .index('by_board_assignee', [
      'board',
      'status',
      'assignee.kind',
      'assignee.id',
    ]),
  events: defineTable(eventFields).index('by_issue', ['issue']),
});
