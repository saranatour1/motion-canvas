import { useId, useRef, useState } from 'react';
import { toFontFamily } from '../../fonts/fontFamily';
import {
  addFontFile,
  addFontUrl,
  listInstalledFonts,
  removeFont,
} from '../../fonts/fontStore';
import { useFonts } from '../../fonts/useFonts';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

/**
 * The fonts added to the project: upload a font file, add a web font by its
 * link, or list the fonts installed on this computer. Added fonts are saved
 * in this browser with the project and offered in every text's Font field.
 */
export function FontsSettings() {
  const { fonts, installed, canListInstalled } = useFonts();
  const fileInput = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [family, setFamily] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlId = useId();
  const familyId = useId();
  const count = new Intl.NumberFormat().format(installed.length);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (reason) {
      setError(errorMessage(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {fonts.length > 0 && (
        <ul className="flex flex-col gap-1">
          {fonts.map(font => (
            <li className="flex items-center gap-2" key={font.id}>
              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-sm"
                  style={{ fontFamily: toFontFamily(font.family) }}
                >
                  {font.family}
                </p>
                <p className="truncate text-muted-foreground text-xs">
                  {font.source}
                </p>
              </div>
              <Button
                onClick={() => void run(() => removeFont(font.id))}
                size="xs"
                variant="ghost"
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <input
        accept=".woff2,.woff,.ttf,.otf"
        className="hidden"
        onChange={event => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          input.value = '';
          if (file) void run(() => addFontFile(file));
        }}
        ref={fileInput}
        type="file"
      />
      <Button
        className="self-start"
        onClick={() => fileInput.current?.click()}
        size="sm"
        variant="outline"
      >
        {busy ? 'Loading font…' : 'Add font file'}
      </Button>

      <form
        className="flex flex-col gap-1.5"
        onSubmit={event => {
          event.preventDefault();
          void run(() => addFontUrl(url, family)).then(added => {
            if (!added) return;
            setUrl('');
            setFamily('');
          });
        }}
      >
        <label className="text-muted-foreground text-xs" htmlFor={urlId}>
          Or add a web font by the link to its font file
        </label>
        <Input
          id={urlId}
          onChange={event =>
            setUrl((event.currentTarget as HTMLInputElement).value)
          }
          placeholder="https://…/font.woff2"
          size="sm"
          spellCheck={false}
          type="url"
          value={url}
        />
        <div className="flex items-center gap-1.5">
          <Input
            aria-label="Font name"
            id={familyId}
            onChange={event =>
              setFamily((event.currentTarget as HTMLInputElement).value)
            }
            placeholder="Font name"
            size="sm"
            value={family}
          />
          <Button size="sm" type="submit" variant="outline">
            Add
          </Button>
        </div>
      </form>

      {canListInstalled && (
        <div className="flex flex-col gap-1">
          <Button
            className="self-start"
            onClick={() => void run(listInstalledFonts)}
            size="sm"
            variant="ghost"
          >
            {installed.length > 0
              ? 'Refresh installed fonts'
              : 'Show installed fonts'}
          </Button>
          {installed.length > 0 && (
            <p className="text-muted-foreground text-xs">
              {count} installed fonts now show in the Font field.
            </p>
          )}
        </div>
      )}

      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
      <p className="text-muted-foreground text-xs">
        Type any font in a text’s Font field. Fonts you add here are saved in
        this browser with the project.
      </p>
    </div>
  );
}

const LOAD_FAILED = 'That font couldn’t load. Check the file or the link.';

function errorMessage(reason: unknown): string {
  if (!(reason instanceof Error)) return LOAD_FAILED;
  if (reason.name === 'NotAllowedError') {
    return 'The browser didn’t allow listing installed fonts.';
  }
  if (reason.name === 'NetworkError' || reason.name === 'SyntaxError') {
    return LOAD_FAILED;
  }
  return reason.message || LOAD_FAILED;
}
