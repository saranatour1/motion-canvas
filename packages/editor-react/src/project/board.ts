export type IssueStatus =
  | 'todo'
  | 'in_progress'
  | 'done'
  | 'cancelled'
  | 'failed';

export type IssueReview = 'needed' | 'reviewing' | 'approved' | 'changes';

/** A person or an agent on the board. An agent with no `id` is any agent. */
export interface BoardMember {
  kind: 'person' | 'agent';
  id?: string;
  name: string;
}

export interface BoardIssue {
  id: string;
  number: number;
  title: string;
  notes?: string;
  status: IssueStatus;
  review?: IssueReview;
  /** How many times it was sent for review. */
  rounds?: number;
  reviewer?: BoardMember;
  /** The video it is for. */
  project?: string;
  /** The draft its changes wait in until the review approves them. */
  draft?: string;
  parent?: string;
  assignee?: BoardMember;
  /** What the assignee reported when they finished. */
  result?: string;
  by: BoardMember;
  updatedAt: number;
}

/** Something that happened to an issue. */
export interface BoardEvent {
  id: string;
  by: BoardMember;
  at: number;
  kind:
    | 'created'
    | 'title'
    | 'notes'
    | 'status'
    | 'review'
    | 'assignee'
    | 'project'
    | 'parent'
    | 'draft'
    | 'result'
    | 'comment';
  from?: string;
  to?: string;
  note?: string;
}

export interface NewIssue {
  title: string;
  notes?: string;
  status?: IssueStatus;
  project?: string;
  parent?: string;
  assignee?: BoardMember;
}

/** A change to one issue; `null` clears a field. */
export interface IssueChange {
  id: string;
  title?: string;
  notes?: string | null;
  status?: IssueStatus;
  review?: IssueReview | null;
  project?: string | null;
  parent?: string | null;
  assignee?: BoardMember | null;
  note?: string;
}

/** The person's board of issues for their videos. */
export interface TaskBoard {
  /** Newest first, or `undefined` while they load. */
  issues: BoardIssue[] | undefined;
  /** Who issues can be assigned to. */
  team: BoardMember[] | undefined;
  /** The videos issues can be for. */
  videos: string[];
  /** What happened to an issue, newest first. */
  history: (id: string) => Promise<BoardEvent[]>;
  add: (issues: NewIssue[]) => Promise<unknown>;
  /** Changes many issues at once. Approving a review merges its draft. */
  change: (changes: IssueChange[]) => Promise<unknown>;
  remove: (ids: string[]) => Promise<unknown>;
}
