import { cronJobs } from 'convex/server';
import { internal } from './_generated/api';

const crons = cronJobs();

crons.daily('sweep jobs', { hourUTC: 4 }, internal.model.jobs.sweep);
crons.daily(
  'sweep logs',
  { hourUTC: 4, minuteUTC: 30 },
  internal.model.logs.sweep,
);

crons.daily(
  'sweep deleted projects',
  { hourUTC: 5 },
  internal.model.projects.sweepDeleted,
);

export default crons;
