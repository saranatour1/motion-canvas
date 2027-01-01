import { type FunctionReference, anyApi } from 'convex/server';
import { type GenericId as Id } from 'convex/values';

export const api: PublicApiType = anyApi as unknown as PublicApiType;
export const internal: InternalApiType = anyApi as unknown as InternalApiType;

export type PublicApiType = {
  api: {
    actions: {
      add: FunctionReference<
        'mutation',
        'public',
        {
          code?: string;
          id?: string;
          layer?: 'front' | 'back';
          name?: string;
          project: string;
          scene: string;
          type: string;
          values?: Record<string, string | number | boolean>;
        },
        { rev: number }
      >;
      animate: FunctionReference<
        'mutation',
        'public',
        {
          amount?: number;
          beats?: number;
          bpm?: number;
          duration?: number;
          fps?: number;
          ids: Array<string>;
          order?: 'together' | 'sequence';
          preset: 'bounce' | 'pulse' | 'shake' | 'sway' | 'spin';
          project: string;
          stagger?: number;
          start?: number;
          times?: Array<number>;
        },
        { rev: number }
      >;
      captions: FunctionReference<
        'mutation',
        'public',
        {
          cues: Array<{
            end: number;
            start: number;
            text: string;
            words?: Array<{ end: number; start: number; text: string }>;
          }>;
          id?: string;
          project: string;
          scene?: string;
        },
        { rev: number }
      >;
      clip: FunctionReference<
        'mutation',
        'public',
        { end?: number; id: string; project: string; start?: number },
        { rev: number }
      >;
      keyframes: FunctionReference<
        'mutation',
        'public',
        {
          fps?: number;
          id: string;
          keyframes: Array<{
            easing?:
              | 'easeInOutCubic'
              | 'linear'
              | 'easeInCubic'
              | 'easeOutCubic'
              | 'easeInOutSine'
              | 'easeInOutBack'
              | 'easeOutBack'
              | 'easeOutElastic'
              | 'easeOutBounce'
              | 'hold';
            time: number;
            values: Record<string, string | number | boolean>;
          }>;
          project: string;
        },
        { rev: number }
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { id: string; project: string },
        { rev: number }
      >;
      trim: FunctionReference<
        'mutation',
        'public',
        { fps?: number; from: number; id: string; project: string; to: number },
        { rev: number }
      >;
      unkey: FunctionReference<
        'mutation',
        'public',
        {
          fields?: Array<string>;
          id: string;
          keyframes?: Array<string>;
          project: string;
        },
        { rev: number }
      >;
      update: FunctionReference<
        'mutation',
        'public',
        {
          code?: string;
          hidden?: boolean;
          id: string;
          name?: string;
          project: string;
          values?: Record<string, string | number | boolean>;
        },
        { rev: number }
      >;
    };
    board: {
      add: FunctionReference<
        'mutation',
        'public',
        {
          issues: Array<{
            assignee?: { id?: string; kind: 'person' | 'agent'; name: string };
            draft?: string;
            notes?: string;
            parent?: string;
            project?: string;
            review?: 'needed' | 'reviewing' | 'approved' | 'changes';
            status?: 'todo' | 'in_progress' | 'done' | 'cancelled' | 'failed';
            title: string;
          }>;
          project?: string;
        },
        Array<{ id: string; number: number }>
      >;
      change: FunctionReference<
        'mutation',
        'public',
        {
          changes: Array<{
            assignee?: {
              id?: string;
              kind: 'person' | 'agent';
              name: string;
            } | null;
            draft?: string | null;
            id: string;
            note?: string;
            notes?: string | null;
            parent?: string | null;
            project?: string | null;
            result?: string;
            review?: 'needed' | 'reviewing' | 'approved' | 'changes' | null;
            status?: 'todo' | 'in_progress' | 'done' | 'cancelled' | 'failed';
            title?: string;
          }>;
          project?: string;
        },
        null
      >;
      issue: FunctionReference<
        'query',
        'public',
        { id: string; project?: string },
        {
          children: Array<{
            _creationTime: number;
            _id: string;
            assignee?: { id?: string; kind: 'person' | 'agent'; name: string };
            board: string;
            by: { id?: string; kind: 'person' | 'agent'; name: string };
            draft?: string;
            notes?: string;
            number: number;
            parent?: string;
            project?: string;
            result?: string;
            review?: 'needed' | 'reviewing' | 'approved' | 'changes';
            reviewer?: { id?: string; kind: 'person' | 'agent'; name: string };
            rounds?: number;
            status: 'todo' | 'in_progress' | 'done' | 'cancelled' | 'failed';
            title: string;
            updatedAt: number;
          }>;
          events: Array<{
            _creationTime: number;
            _id: string;
            at: number;
            board: string;
            by: { id?: string; kind: 'person' | 'agent'; name: string };
            from?: string;
            issue: string;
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
            note?: string;
            to?: string;
          }>;
          issue: {
            _creationTime: number;
            _id: string;
            assignee?: { id?: string; kind: 'person' | 'agent'; name: string };
            board: string;
            by: { id?: string; kind: 'person' | 'agent'; name: string };
            draft?: string;
            notes?: string;
            number: number;
            parent?: string;
            project?: string;
            result?: string;
            review?: 'needed' | 'reviewing' | 'approved' | 'changes';
            reviewer?: { id?: string; kind: 'person' | 'agent'; name: string };
            rounds?: number;
            status: 'todo' | 'in_progress' | 'done' | 'cancelled' | 'failed';
            title: string;
            updatedAt: number;
          };
        }
      >;
      list: FunctionReference<
        'query',
        'public',
        { project?: string },
        Array<{
          _creationTime: number;
          _id: string;
          assignee?: { id?: string; kind: 'person' | 'agent'; name: string };
          board: string;
          by: { id?: string; kind: 'person' | 'agent'; name: string };
          draft?: string;
          notes?: string;
          number: number;
          parent?: string;
          project?: string;
          result?: string;
          review?: 'needed' | 'reviewing' | 'approved' | 'changes';
          reviewer?: { id?: string; kind: 'person' | 'agent'; name: string };
          rounds?: number;
          status: 'todo' | 'in_progress' | 'done' | 'cancelled' | 'failed';
          title: string;
          updatedAt: number;
        }>
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { ids: Array<string>; project?: string },
        null
      >;
      team: FunctionReference<
        'query',
        'public',
        { project?: string },
        Array<{ id?: string; kind: 'person' | 'agent'; name: string }>
      >;
    };
    captions: {
      job: FunctionReference<
        'query',
        'public',
        { id: string },
        {
          captions?: string;
          cost?: number;
          error?: string;
          id: string;
          item?: string;
          progress?: number;
          project: string;
          startedAt: number;
          status: 'running' | 'done' | 'failed';
          updatedAt: number;
          url?: string;
        } | null
      >;
      transcribe: FunctionReference<
        'mutation',
        'public',
        {
          fps?: number;
          into?: string;
          item: string;
          language?: string;
          project: string;
        },
        Id<'jobs'>
      >;
    };
    clips: {
      forProject: FunctionReference<
        'query',
        'public',
        { project: string },
        {
          clip: {
            at: number;
            baseRev: number;
            by: string;
            feedback?: string;
            kind?: string;
            pitch: string;
            project: string;
            rev: number;
            reviewedAt?: number;
            size?: { height: number; width: number };
            status: 'pending' | 'approved' | 'rejected';
            title: string;
            via?: { app: string; person?: Id<'users'>; tool: string };
          } | null;
          clips: Array<{
            at: number;
            baseRev: number;
            by: string;
            feedback?: string;
            kind?: string;
            pitch: string;
            project: string;
            rev: number;
            reviewedAt?: number;
            size?: { height: number; width: number };
            status: 'pending' | 'approved' | 'rejected';
            title: string;
            via?: { app: string; person?: Id<'users'>; tool: string };
          }>;
          parent: { name: string; rev: number } | null;
        } | null
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { project: string },
        null
      >;
      review: FunctionReference<
        'mutation',
        'public',
        {
          feedback?: string;
          project: string;
          status: 'pending' | 'approved' | 'rejected';
        },
        null
      >;
    };
    cursors: {
      forProject: FunctionReference<
        'query',
        'public',
        { project: string },
        Array<{
          at: number;
          id: Id<'users'>;
          image?: string;
          item?: string;
          name: string;
          x: number;
          y: number;
        }>
      >;
      move: FunctionReference<
        'mutation',
        'public',
        { item?: string; project: string; x?: number; y?: number },
        null
      >;
    };
    exports: {
      claim: FunctionReference<
        'mutation',
        'public',
        { id: Id<'exports'>; session?: string; token: string },
        {
          claim: number;
          items: Array<any>;
          project: string;
          scale: number;
          size?: { height: number; width: number };
        } | null
      >;
      finish: FunctionReference<
        'action',
        'public',
        { claim: number; error?: string; id: Id<'exports'>; token: string },
        null
      >;
      pending: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{ id: Id<'exports'>; token: string }>
      >;
      progress: FunctionReference<
        'mutation',
        'public',
        { claim: number; done: number; id: Id<'exports'>; token: string },
        null
      >;
      reserve: FunctionReference<
        'mutation',
        'public',
        {
          claim: number;
          hash: string;
          id: Id<'exports'>;
          size: number;
          token: string;
        },
        { uploadUrl: string | null }
      >;
    };
    frames: {
      finish: FunctionReference<
        'mutation',
        'public',
        {
          error?: string;
          id: Id<'frames'>;
          image?: Id<'_storage'>;
          note?: string;
        },
        null
      >;
      pending: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{
          frame: number;
          id: Id<'frames'>;
          item?: string;
          project: string;
          scene?: string;
          width: number;
        }>
      >;
      uploadUrl: FunctionReference<
        'mutation',
        'public',
        Record<string, never>,
        string
      >;
    };
    history: {
      activity: FunctionReference<
        'query',
        'public',
        { limit?: number; project: string },
        Array<
          | {
              at: number;
              by: string;
              items: Array<string>;
              person?: string;
              rev: number;
              via?: { app: string; tool: string };
            }
          | {
              at: number;
              by: string;
              checkpoint: string;
              person?: string;
              rev: number;
              via?: { app: string; tool: string };
            }
        >
      >;
      diff: FunctionReference<
        'query',
        'public',
        { project: string; rev: number },
        {
          items: Array<{
            change: 'added' | 'removed' | 'changed';
            fields: Array<string>;
            id: string;
            name: string;
          }>;
          kept: boolean;
          rev: number;
        } | null
      >;
      restore: FunctionReference<
        'action',
        'public',
        { project: string; rev: number },
        { rev: number }
      >;
    };
    mcp: {
      authorize: FunctionReference<
        'action',
        'public',
        { approve: boolean; requestId: string; userCode?: string },
        any
      >;
      createApiKey: FunctionReference<
        'action',
        'public',
        { name: string; scopes?: Array<string> },
        any
      >;
      getAuthRequest: FunctionReference<
        'query',
        'public',
        { requestId: string },
        any
      >;
      listConnections: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        any
      >;
      revokeConnection: FunctionReference<
        'mutation',
        'public',
        { id: string },
        any
      >;
    };
    media: {
      confirm: FunctionReference<'action', 'public', { hash: string }, string>;
      link: FunctionReference<'action', 'public', { hash: string }, string>;
      list: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{
          hash: string;
          listened: boolean;
          name: string | null;
          size: number;
          src: string;
          transcribed: boolean;
          type: string;
          uploadedAt: number;
        }>
      >;
      listen: FunctionReference<
        'mutation',
        'public',
        {
          hash: string;
          sound:
            | {
                beats: ArrayBuffer;
                bpm: number;
                duration: number;
                levels: ArrayBuffer;
                onsets: ArrayBuffer;
                rate: number;
              }
            | {
                beats: Array<number>;
                bpm: number;
                duration: number;
                levels: Array<number>;
                onsets: Array<number>;
                rate: number;
              };
        },
        null
      >;
      release: FunctionReference<'mutation', 'public', { hash: string }, null>;
      remove: FunctionReference<'mutation', 'public', { hash: string }, null>;
      reserve: FunctionReference<
        'mutation',
        'public',
        { hash: string; name?: string; size: number; type: string },
        { src: string; uploadUrl: string | null }
      >;
    };
    orgs: {
      create: FunctionReference<
        'mutation',
        'public',
        { name: string },
        Id<'organizations'>
      >;
      emailSender: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        { from: string; ready: boolean }
      >;
      get: FunctionReference<
        'query',
        'public',
        { org: Id<'organizations'> },
        {
          abilities: Array<
            | 'projects.view'
            | 'projects.edit'
            | 'projects.add'
            | 'projects.remove'
            | 'members.invite'
            | 'members.manage'
            | 'org.rename'
            | 'org.delete'
          >;
          id: Id<'organizations'>;
          invites?: { admin: string; member: string; viewer: string };
          members: Array<{
            here?: { at: number; project: string };
            id: Id<'users'>;
            image?: string;
            joinedAt: number;
            name: string;
            role: 'owner' | 'admin' | 'member' | 'viewer';
          }>;
          name: string;
          projects: Array<{
            here: Array<{ at: number; user: Id<'users'> }>;
            mine: boolean;
            name: string;
            owner: string;
            project: string;
            updatedAt: number;
          }>;
          role: 'owner' | 'admin' | 'member' | 'viewer';
          you: Id<'users'>;
        } | null
      >;
      inviteByEmail: FunctionReference<
        'action',
        'public',
        {
          email: string;
          org: Id<'organizations'>;
          role: 'admin' | 'member' | 'viewer';
        },
        { from: string; to: string }
      >;
      join: FunctionReference<
        'mutation',
        'public',
        { code: string },
        Id<'organizations'>
      >;
      mine: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{
          abilities: Array<
            | 'projects.view'
            | 'projects.edit'
            | 'projects.add'
            | 'projects.remove'
            | 'members.invite'
            | 'members.manage'
            | 'org.rename'
            | 'org.delete'
          >;
          id: Id<'organizations'>;
          name: string;
          role: 'owner' | 'admin' | 'member' | 'viewer';
        }>
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { org: Id<'organizations'> },
        null
      >;
      removeMember: FunctionReference<
        'mutation',
        'public',
        { org: Id<'organizations'>; person: Id<'users'> },
        null
      >;
      rename: FunctionReference<
        'mutation',
        'public',
        { name: string; org: Id<'organizations'> },
        null
      >;
      resetInvites: FunctionReference<
        'mutation',
        'public',
        { org: Id<'organizations'> },
        { admin: string; member: string; viewer: string }
      >;
      setProject: FunctionReference<
        'mutation',
        'public',
        { org?: Id<'organizations'>; project: string },
        null
      >;
      setRole: FunctionReference<
        'mutation',
        'public',
        {
          org: Id<'organizations'>;
          person: Id<'users'>;
          role: 'owner' | 'admin' | 'member' | 'viewer';
        },
        null
      >;
    };
    passkeys: {
      finishAdd: FunctionReference<
        'mutation',
        'public',
        {
          response: {
            clientExtensionResults: Record<string, never>;
            id: string;
            rawId: string;
            response: {
              attestationObject: string;
              clientDataJSON: string;
              transports?: Array<string>;
            };
            type: 'public-key';
          };
        },
        { success: false; userError: { error: string } } | { success: true }
      >;
      list: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{ createdAt: number; name?: string; passkeyId: string }>
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { passkeyId: string },
        { success: false; userError: { error: string } } | { success: true }
      >;
      finishConfirm: FunctionReference<
        'mutation',
        'public',
        {
          response: {
            clientExtensionResults: Record<string, never>;
            id: string;
            rawId: string;
            response: {
              authenticatorData: string;
              clientDataJSON: string;
              signature: string;
              userHandle?: string;
            };
            type: 'public-key';
          };
        },
        { success: false; userError: { error: string } } | { success: true }
      >;
      startConfirm: FunctionReference<
        'mutation',
        'public',
        Record<string, never>,
        {
          allowCredentials: Array<{
            id: string;
            transports?: Array<string>;
            type: 'public-key';
          }>;
          challenge: string;
          rpId: string;
          timeout: number;
          userVerification: 'required';
        }
      >;
      startAdd: FunctionReference<
        'mutation',
        'public',
        Record<string, never>,
        | { success: false; userError: { error: string } }
        | {
            options: {
              attestation: 'none';
              authenticatorSelection: {
                requireResidentKey: true;
                residentKey: 'required';
                userVerification: 'required';
              };
              challenge: string;
              excludeCredentials: Array<{
                id: string;
                transports?: Array<string>;
                type: 'public-key';
              }>;
              pubKeyCredParams: Array<{ alg: number; type: 'public-key' }>;
              rp: { id: string; name: string };
              timeout: number;
              user: { displayName: string; id: string; name: string };
            };
            success: true;
          }
      >;
    };
    projects: {
      apply: FunctionReference<
        'mutation',
        'public',
        {
          name: string;
          operations: Array<
            | { index: number; item: any; op: 'put' }
            | { id: string; op: 'remove' }
          >;
        },
        { rev: number }
      >;
      create: FunctionReference<'mutation', 'public', { name: string }, string>;
      duplicate: FunctionReference<
        'mutation',
        'public',
        { name: string },
        string
      >;
      head: FunctionReference<
        'query',
        'public',
        { name: string },
        { rev: number; size?: { height: number; width: number } } | null
      >;
      list: FunctionReference<
        'query',
        'public',
        {
          deleted?: boolean;
          paginationOpts: {
            cursor: string | null;
            endCursor?: string | null;
            id?: number;
            maximumBytesRead?: number;
            maximumRowsRead?: number;
            numItems: number;
          };
        },
        {
          continueCursor: string;
          isDone: boolean;
          page: Array<{
            deletedAt?: number;
            name: string;
            poster?: { kind: 'video' | 'image'; src: string };
            size?: { height: number; width: number };
            updatedAt: number;
          }>;
          pageStatus?: 'SplitRecommended' | 'SplitRequired' | null;
          splitCursor?: string | null;
        }
      >;
      load: FunctionReference<
        'query',
        'public',
        { name: string },
        {
          document: { items: Array<any>; schemaVersion: number };
          rev: number;
          size?: { height: number; width: number };
        } | null
      >;
      purge: FunctionReference<
        'mutation',
        'public',
        { names: Array<string> },
        null
      >;
      rename: FunctionReference<
        'mutation',
        'public',
        { name: string; to: string },
        string
      >;
      setDeleted: FunctionReference<
        'mutation',
        'public',
        { deleted: boolean; name: string },
        null
      >;
      setSize: FunctionReference<
        'mutation',
        'public',
        { height: number; name: string; width: number },
        { height: number; width: number }
      >;
      since: FunctionReference<
        'query',
        'public',
        { name: string; rev: number },
        | {
            reload: true;
            rev: number;
            size?: { height: number; width: number };
          }
        | {
            changes: Array<{ operations: Array<any>; rev: number }>;
            rev: number;
            size?: { height: number; width: number };
          }
        | null
      >;
    };
    sessions: {
      end: FunctionReference<'mutation', 'public', { project: string }, null>;
      forProject: FunctionReference<
        'query',
        'public',
        { project: string },
        {
          links?: { edit: string; view: string };
          live: boolean;
          org?: {
            canRemove: boolean;
            id: Id<'organizations'>;
            name: string;
            people: Array<{
              here?: {
                at: number;
                item?: string;
                scene?: string;
                view?: string;
              };
              id: Id<'users'>;
              image?: string;
              name: string;
              role: 'owner' | 'admin' | 'member' | 'viewer';
            }>;
          };
          orgs?: Array<{ id: Id<'organizations'>; name: string }>;
          owner: {
            here?: { at: number; item?: string; scene?: string; view?: string };
            id: Id<'users'>;
            image?: string;
            name: string;
          };
          people: Array<{
            here?: { at: number; item?: string; scene?: string; view?: string };
            id: Id<'users'>;
            image?: string;
            joinedAt: number;
            name: string;
            role: 'edit' | 'view';
          }>;
          role: 'owner' | 'edit' | 'view';
          shared: string;
          you: Id<'users'>;
        } | null
      >;
      here: FunctionReference<
        'mutation',
        'public',
        { item?: string; project: string; scene?: string },
        null
      >;
      join: FunctionReference<'mutation', 'public', { code: string }, string>;
      joined: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{
          name: string;
          org?: string;
          owner: string;
          project: string;
          role: 'edit' | 'view';
          updatedAt: number;
        }>
      >;
      newLinks: FunctionReference<
        'mutation',
        'public',
        { project: string },
        { edit: string; view: string }
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { person: Id<'users'>; project: string },
        null
      >;
      setRole: FunctionReference<
        'mutation',
        'public',
        { person: Id<'users'>; project: string; role: 'edit' | 'view' },
        null
      >;
      start: FunctionReference<
        'mutation',
        'public',
        { project: string },
        { edit: string; view: string }
      >;
    };
    shards: {
      forProject: FunctionReference<
        'query',
        'public',
        { project: string },
        Array<{
          ask?: boolean;
          claimedAt?: number;
          claimedBy?: string;
          from?: number;
          group: string;
          id: Id<'shards'>;
          items?: Array<string>;
          name: string;
          result?: string;
          rev?: number;
          scene?: string;
          status: 'open' | 'claimed' | 'done' | 'failed';
          task: string;
          to?: number;
        }>
      >;
      retry: FunctionReference<
        'mutation',
        'public',
        { id: Id<'shards'> },
        null
      >;
    };
    skills: {
      list: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        Array<{
          name: string;
          versions: Array<{
            at: number;
            body: string;
            by: string;
            change: string;
            description: string;
            project?: string;
            version: number;
            via?: { app: string; person?: Id<'users'>; tool: string };
          }>;
        }>
      >;
      remove: FunctionReference<'mutation', 'public', { name: string }, null>;
      restore: FunctionReference<
        'mutation',
        'public',
        { name: string; version: number },
        { name: string; version: number }
      >;
      write: FunctionReference<
        'mutation',
        'public',
        {
          body: string;
          change: string;
          description?: string;
          name: string;
          project?: string;
          version?: number;
        },
        { name: string; version: number }
      >;
    };
    steps: {
      details: FunctionReference<
        'query',
        'public',
        { id: Id<'logs'>; project: string },
        string | null
      >;
      forProject: FunctionReference<
        'query',
        'public',
        { project: string },
        Array<{
          agent: string;
          app: string;
          at: number;
          durationMs?: number;
          frame?: number;
          id: Id<'logs'>;
          items?: Array<string>;
          kind: 'read' | 'edit' | 'coordinate';
          level: 'info' | 'warn' | 'error';
          message?: string;
          person?: Id<'users'>;
          rev?: number;
          scene?: string;
          shard?: Id<'jobs'> | Id<'shards'>;
          status: 'running' | 'done' | 'failed';
          steps?: number;
          tool: string;
        }>
      >;
    };
    transcripts: {
      forFile: FunctionReference<
        'query',
        'public',
        { src: string },
        {
          lines: Array<number>;
          words: Array<{
            end: number;
            filler?: boolean;
            speaker?: number;
            start: number;
            text: string;
          }>;
        } | null
      >;
    };
    uploadParts: {
      begin: FunctionReference<
        'action',
        'public',
        { hash: string; name?: string; size: number; type: string },
        | { src: string; stored: true }
        | {
            finishing: boolean;
            partSize: number;
            src: string;
            stored: false;
            uploaded: Array<number>;
          }
      >;
      parts: FunctionReference<
        'action',
        'public',
        { hash: string; parts: Array<number> },
        Array<{ part: number; url: string }>
      >;
    };
    uploads: {
      finish: FunctionReference<'mutation', 'public', { hash: string }, null>;
      state: FunctionReference<
        'query',
        'public',
        { hash: string },
        | { src: string; state: 'stored' }
        | { error: string | null; state: 'uploading' | 'finishing' | 'failed' }
        | null
      >;
    };
    users: {
      me: FunctionReference<
        'query',
        'public',
        Record<string, never>,
        {
          _creationTime: number;
          _id: Id<'users'>;
          githubId?: string;
          githubLogin?: string;
          image?: string;
          name?: string;
          needsPasskey: boolean;
          needsUsername: boolean;
          passkeys?: number;
          uploadedBytes?: number;
        } | null
      >;
      setUsername: FunctionReference<
        'mutation',
        'public',
        { username: string },
        { success: false; userError: { error: string } } | { success: true }
      >;
    };
    versions: {
      create: FunctionReference<
        'mutation',
        'public',
        { project: string },
        string
      >;
      forProject: FunctionReference<
        'query',
        'public',
        { project: string },
        null | {
          original: {
            poster?: { kind: 'video' | 'image'; src: string };
            project: string;
            title: string;
            updatedAt: number;
          };
          versions: Array<{
            poster?: { kind: 'video' | 'image'; src: string };
            project: string;
            title: string;
            updatedAt: number;
          }>;
        }
      >;
      remove: FunctionReference<
        'mutation',
        'public',
        { project: string },
        null
      >;
      rename: FunctionReference<
        'mutation',
        'public',
        { project: string; title: string },
        null
      >;
      setPoster: FunctionReference<
        'mutation',
        'public',
        { poster?: { kind: 'video' | 'image'; src: string }; project: string },
        null
      >;
    };
  };
  auth: {
    completeSignInWithGithub: FunctionReference<
      'mutation',
      'public',
      { code: string; state: string },
      | {
          status: 'complete';
          tokens: {
            accessToken: string;
            refreshToken: string;
            refreshTokenExpiresAt: number;
            userId: string;
          };
        }
      | { status: 'error'; userError: { error: 'INVALID_CODE' } }
    >;
    finishSignInWithUsernamePasskey: FunctionReference<
      'mutation',
      'public',
      {
        response: {
          clientExtensionResults: Record<string, never>;
          id: string;
          rawId: string;
          response: {
            authenticatorData: string;
            clientDataJSON: string;
            signature: string;
            userHandle?: string;
          };
          type: 'public-key';
        };
      },
      | {
          status: 'complete';
          tokens: {
            accessToken: string;
            refreshToken: string;
            refreshTokenExpiresAt: number;
            userId: string;
          };
          username: string | null;
        }
      | {
          status: 'error';
          userError:
            | { error: 'UNKNOWN_CREDENTIAL' }
            | { error: 'CHALLENGE_EXPIRED' }
            | { error: 'PROTOCOL_ERROR' };
        }
    >;
    isAuthenticated: FunctionReference<
      'query',
      'public',
      Record<string, never>,
      boolean
    >;
    refreshSession: FunctionReference<
      'mutation',
      'public',
      { refreshToken: string },
      | {
          kind: 'rotated';
          tokens: {
            accessToken: string;
            refreshToken: string;
            refreshTokenExpiresAt: number;
            userId: string;
          };
        }
      | { kind: 'noSession' }
    >;
    signOut: FunctionReference<
      'mutation',
      'public',
      { refreshToken: string },
      null
    >;
    startSignInWithGithub: FunctionReference<
      'mutation',
      'public',
      { redirectTo: string },
      { redirect: string; state: string }
    >;
    startAutofillSignInWithUsernamePasskey: FunctionReference<
      'mutation',
      'public',
      Record<string, never>,
      {
        options: {
          allowCredentials: Array<{
            id: string;
            transports?: Array<string>;
            type: 'public-key';
          }>;
          challenge: string;
          rpId: string;
          timeout: number;
          userVerification: 'required';
        };
      }
    >;
  };
};
export type InternalApiType = {};
