import {
  type ArrangeTo,
  arranged,
  resolveItems,
  unusedGroupName,
  withGroup,
  withoutGroup,
} from '../items/groups';
import { defineAction } from './types';

export interface GroupItemsArgs {
  items: string[];
  name?: string;
}

export const groupItems = defineAction<GroupItemsArgs>({
  name: 'item.group',
  title: 'Group items',
  description:
    'Puts items of one scene in a group, which is picked, moved and arranged as one. Name the items by id or name; naming an item of a group takes its whole group in. The items move together to the place of the frontmost one. `name` names the group, such as Logo and title; left out, it is Group 1, Group 2 and so on.',
  apply(items, { items: refs, name }) {
    const ids = resolveItems(items, refs);
    if (ids.length < 2) throw new Error('A group needs at least two items.');
    const taken = items.some(
      item => item.group === name && !ids.includes(item.id),
    );
    if (name !== undefined && taken) {
      throw new Error(`Another group is already named "${name}".`);
    }
    return withGroup(items, ids, name ?? unusedGroupName(items));
  },
});

export interface UngroupItemsArgs {
  items: string[];
}

export const ungroupItems = defineAction<UngroupItemsArgs>({
  name: 'item.ungroup',
  title: 'Ungroup items',
  description:
    'Takes items out of their groups, so each is its own again. Name groups by their name, or any of their items by id or name.',
  apply(items, { items: refs }) {
    return withoutGroup(items, resolveItems(items, refs));
  },
});

export interface ArrangeItemsArgs {
  items: string[];
  to: ArrangeTo;
}

export const arrangeItems = defineAction<ArrangeItemsArgs>({
  name: 'item.arrange',
  title: 'Arrange items',
  description:
    'Moves items in front of or behind the others in their scene: `front` and `back` all the way, `forward` and `backward` one step past the next item or group. Name items by id or name, or groups by name; a group moves as one.',
  apply(items, { items: refs, to }, context) {
    return arranged(
      items,
      resolveItems(items, refs),
      to,
      item => !context.itemType?.(item.type)?.annotation,
    );
  },
});
