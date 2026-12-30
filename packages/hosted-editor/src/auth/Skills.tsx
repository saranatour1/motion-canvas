import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useId, useState } from 'react';
import { dateTime, input, smallButton } from '../components/styles';
import { api } from '../lib/api';
import { messageOf } from '../lib/convex';

type Skill = FunctionReturnType<typeof api.skills.list>[number];

const area = `${input} h-auto min-h-20 w-full py-2 font-mono text-xs leading-relaxed`;

/**
 * The person's skills: playbooks agents follow for kinds of video and
 * rewrite after each one. The person can read and edit each, see what every
 * version changed and go back to one, delete it, or write a new one.
 */
export function Skills() {
  const skills = useQuery(api.skills.list);
  const [open, setOpen] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);

  return (
    <section className="flex flex-col">
      <div className="mb-1 flex items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="font-medium">Skills</h2>
          <p className="text-muted-foreground text-xs">
            Playbooks agents follow for each kind of video, and rewrite with
            what they learn from your feedback.
          </p>
        </div>
        {!writing && (
          <button
            className={smallButton}
            onClick={() => setWriting(true)}
            type="button"
          >
            New skill
          </button>
        )}
      </div>
      {writing && (
        <SkillForm
          onDone={name => {
            setWriting(false);
            if (name) setOpen(name);
          }}
        />
      )}
      {skills === undefined ? (
        <p className="py-2 text-muted-foreground">Loading…</p>
      ) : skills.length === 0 ? (
        <p className="py-2 text-muted-foreground">
          None yet. Agents start one after their first video of a kind.
        </p>
      ) : (
        <ul className="flex flex-col">
          {skills.map(skill => (
            <li className="border-b py-2 last:border-b-0" key={skill.name}>
              <SkillRow
                onToggle={() =>
                  setOpen(current =>
                    current === skill.name ? null : skill.name,
                  )
                }
                open={open === skill.name}
                skill={skill}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SkillRow({
  skill,
  open,
  onToggle,
}: {
  skill: Skill;
  open: boolean;
  onToggle: () => void;
}) {
  const [latest] = skill.versions;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-8 items-center gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{skill.name}</span>
          <span className="truncate text-muted-foreground text-xs">
            {latest.description}
          </span>
        </div>
        <span className="shrink-0 text-muted-foreground text-xs">
          v{latest.version}
        </span>
        <button
          aria-expanded={open}
          className={smallButton}
          onClick={onToggle}
          type="button"
        >
          {open ? 'Close' : 'Open'}
        </button>
      </div>
      {open && <SkillDetails skill={skill} />}
    </div>
  );
}

function SkillDetails({ skill }: { skill: Skill }) {
  const restore = useMutation(api.skills.restore);
  const remove = useMutation(api.skills.remove);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latest] = skill.versions;

  const run = (work: Promise<unknown>) => {
    setError(null);
    work.catch(failure => setError(messageOf(failure)));
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      <SkillForm key={latest.version} skill={skill} />
      <div className="flex flex-col">
        <h3 className="mb-1 font-medium text-xs">Versions</h3>
        <ol className="flex flex-col">
          {skill.versions.map(version => (
            <li
              className="flex min-h-9 items-center gap-3 border-b py-1.5 text-xs last:border-b-0"
              key={version.version}
            >
              <span className="w-6 shrink-0 text-muted-foreground">
                v{version.version}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span>{version.change}</span>
                <span className="text-muted-foreground">
                  {[
                    version.by,
                    version.via?.app,
                    version.project,
                    dateTime.format(version.at),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              {version.version !== latest.version && (
                <button
                  className={smallButton}
                  onClick={() =>
                    run(restore({ name: skill.name, version: version.version }))
                  }
                  type="button"
                >
                  Go back to this
                </button>
              )}
            </li>
          ))}
        </ol>
      </div>
      <div className="flex items-center gap-2">
        {confirming ? (
          <>
            <span className="text-xs">Delete {skill.name} for good?</span>
            <button
              className={`${smallButton} text-destructive-foreground`}
              onClick={() => run(remove({ name: skill.name }))}
              type="button"
            >
              Delete
            </button>
            <button
              className={smallButton}
              onClick={() => setConfirming(false)}
              type="button"
            >
              Keep it
            </button>
          </>
        ) : (
          <button
            className={smallButton}
            onClick={() => setConfirming(true)}
            type="button"
          >
            Delete skill
          </button>
        )}
      </div>
      {error && (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Writes a new skill, or edits one as a new version of it. */
function SkillForm({
  skill,
  onDone,
}: {
  skill?: Skill;
  onDone?: (name?: string) => void;
}) {
  const write = useMutation(api.skills.write);
  const latest = skill?.versions[0];
  const [name, setName] = useState('');
  const [description, setDescription] = useState(latest?.description ?? '');
  const [body, setBody] = useState(latest?.body ?? '');
  const [change, setChange] = useState('');
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const edited =
    !latest || description !== latest.description || body !== latest.body;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async event => {
        event.preventDefault();
        setError(null);
        try {
          const result = await write({
            name: skill?.name ?? name,
            description,
            body,
            change:
              change.trim() || (latest ? 'Edited by hand' : 'Written by hand'),
            ...(latest ? { version: latest.version } : {}),
          });
          onDone?.(result.name);
        } catch (failure) {
          setError(messageOf(failure));
        }
      }}
    >
      {!skill && (
        <>
          <label className="text-xs" htmlFor={`${id}-name`}>
            Name
          </label>
          <input
            className={`${input} h-8`}
            id={`${id}-name`}
            onChange={event => setName(event.currentTarget.value)}
            placeholder="podcast-shorts"
            value={name}
          />
        </>
      )}
      <label className="text-xs" htmlFor={`${id}-description`}>
        When to use it
      </label>
      <input
        className={`${input} h-8`}
        id={`${id}-description`}
        onChange={event => setDescription(event.currentTarget.value)}
        placeholder="Vertical shorts cut from a podcast stream"
        value={description}
      />
      <label className="text-xs" htmlFor={`${id}-body`}>
        Playbook
      </label>
      <textarea
        className={area}
        id={`${id}-body`}
        onChange={event => setBody(event.currentTarget.value)}
        rows={10}
        value={body}
      />
      {edited && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="What changed"
            className={`${input} h-8 min-w-40 flex-1`}
            onChange={event => setChange(event.currentTarget.value)}
            placeholder="What changed, for the agents"
            value={change}
          />
          {!skill && (
            <button
              className={smallButton}
              onClick={() => onDone?.()}
              type="button"
            >
              Cancel
            </button>
          )}
          <button className={smallButton} type="submit">
            {skill ? 'Save as a new version' : 'Add skill'}
          </button>
        </div>
      )}
      {error && (
        <p className="text-destructive-foreground text-xs" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
