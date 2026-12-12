import {cronJobs} from 'convex/server';
import {internal} from './_generated/api';

const crons = cronJobs();

crons.daily('sweep jobs', {hourUTC: 4}, internal.model.jobs.sweep);

export default crons;
