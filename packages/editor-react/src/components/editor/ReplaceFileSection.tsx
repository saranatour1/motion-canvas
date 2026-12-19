import type { ItemsStore } from '../../items/useItems';
import type { EditorItem, ItemType } from '../../items/types';
import { useMediaFiles, useUploadMedia } from '../../project/store';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu';
import { Section, UploadButton } from './fields';
import { ChevronDownIcon, ImageIcon, SoundIcon, VideoIcon } from './icons';

const KIND_ICON = { video: VideoIcon, image: ImageIcon, audio: SoundIcon };

/** The item type's file field, the one that takes an upload. */
export function fileFieldOf(itemType: ItemType) {
  const field = itemType.fields.find(
    each => each.key === 'src' && each.type === 'text' && each.upload,
  );
  return field?.type === 'text' ? field : undefined;
}

/**
 * Swaps the file an image, video or sound plays for another one, in every
 * item that plays it, so its parts keep their trims, effects and motion.
 */
export function ReplaceFileSection({
  item,
  itemType,
  store,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
}) {
  const field = fileFieldOf(itemType);
  const media = useMediaFiles();
  const upload = useUploadMedia();
  const src = item.values.src;
  if (!field?.upload || typeof src !== 'string' || !src) return null;

  const prefix = field.upload.replace('*', '');
  const kind = prefix.replace('/', '') as keyof typeof KIND_ICON;
  const Icon = KIND_ICON[kind] ?? VideoIcon;
  const users = store.items.filter(other => other.values.src === src);
  const choices = (media ?? []).filter(
    file => file.type.startsWith(prefix) && file.url !== src,
  );
  const replace = (url: string) =>
    store.setMany(
      users.map(user => ({ id: user.id, values: { src: url } })),
      0,
    );
  const label = itemType.label.toLowerCase();

  return (
    <Section collapsible defaultOpen={false} title="Replace file">
      <div className="flex flex-col gap-2 px-2 py-1">
        <p className="text-muted-foreground text-xs">
          Swaps in another file and keeps the trims, effects, captions and
          motion
          {users.length > 1
            ? `, in all ${users.length} parts that play it`
            : ''}
          .
        </p>
        <div className="flex items-center gap-1">
          <Menu>
            <MenuTrigger className="flex h-7 min-w-0 flex-1 items-center justify-between gap-1 rounded-md border px-2 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent">
              <span className="truncate">Pick from media</span>
              <ChevronDownIcon className="size-3.5 shrink-0 opacity-72" />
            </MenuTrigger>
            <MenuPopup align="start" className="w-64">
              <div className="scroll-fade flex max-h-72 flex-col overflow-y-auto">
                {choices.length === 0 ? (
                  <p className="px-2 py-1.5 text-muted-foreground text-xs">
                    No other {label} files in your media yet.
                  </p>
                ) : (
                  choices.map(file => (
                    <MenuItem key={file.url} onClick={() => replace(file.url)}>
                      <Icon />
                      <span className="min-w-0 flex-1 truncate">
                        {file.name ?? file.url}
                      </span>
                    </MenuItem>
                  ))
                )}
              </div>
            </MenuPopup>
          </Menu>
          {upload && (
            <UploadButton
              accept={field.upload}
              label={`new ${label}`}
              onUploaded={replace}
              upload={upload}
            />
          )}
        </div>
      </div>
    </Section>
  );
}
