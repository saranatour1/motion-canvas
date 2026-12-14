import { useLocation } from '@docusaurus/router';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import Category from '@site/src/components/Api/Group/Category';
import { ApiLookup, useApiLookup } from '@site/src/contexts/api';
import { Filters, matchFilters, useFilters } from '@site/src/contexts/filters';
import Heading from '@theme/Heading';
import TabItem from '@theme/TabItem';
import Tabs from '@theme/Tabs';
import React, { useEffect, useMemo, useState } from 'react';
import type { JSONOutput } from 'typedoc';

export interface FilteredGroup {
  title: string;
  external: JSONOutput.DeclarationReflection[];
  nested: JSONOutput.DeclarationReflection[];
  /**
   * Members the filters hide. They still get an anchor, so that links to them
   * (from the docs, the blog or other API pages) work.
   */
  hidden: JSONOutput.DeclarationReflection[];
  // Reflections with their own page have no anchor.
  anchors: (string | undefined)[];
}

function filterGroup(
  group: JSONOutput.ReflectionGroup,
  lookup: ApiLookup,
  filters: Filters,
  target: string | undefined,
): FilteredGroup {
  const external: JSONOutput.DeclarationReflection[] = [];
  const nested: JSONOutput.DeclarationReflection[] = [];
  const hidden: JSONOutput.DeclarationReflection[] = [];
  const anchors: (string | undefined)[] = [];
  for (const child of group.children ?? []) {
    const reference = lookup[child];
    if (!reference) continue;

    // A member the URL hash points to is shown even if the filters hide it.
    const isTarget =
      !reference.hasOwnPage && !!target && reference.anchor === target;
    if (!isTarget && !matchFilters(filters, reference)) {
      // Members with their own page are linked to that page, not to an anchor.
      if (!reference.hasOwnPage) {
        hidden.push(reference);
      }
      continue;
    }

    anchors.push(reference.anchor);
    if (reference.hasOwnPage) {
      external.push(reference);
    } else {
      nested.push(reference);
    }
  }

  return {
    title: group.title,
    external,
    nested,
    hidden,
    anchors,
  };
}

export default function Group({
  group,
  project,
}: {
  group: JSONOutput.ReflectionGroup;
  project: number;
}) {
  const location = useLocation();
  const lookup = useApiLookup(project);
  const hash = location.hash.split('-')[0].slice(1);
  const [filters] = useFilters();

  // The server doesn't know the hash, so it's only read once the page is
  // hydrated. Reading it while rendering would make the client's first render
  // differ from the server's HTML.
  const [target, setTarget] = useState<string>();
  useEffect(() => {
    const hash = location.hash.slice(1);
    let decoded = hash;
    try {
      decoded = decodeURIComponent(hash);
    } catch {
      // A hash that isn't valid percent-encoding (`#%`, a cut-off `#%E0%A4`)
      // can't name a member. Without this, the error crashes the page.
    }
    setTarget(decoded || undefined);
  }, [location.hash]);

  const allCategories = useMemo(
    () =>
      (group.categories ?? [group]).map(group =>
        filterGroup(group, lookup, filters, target),
      ),
    [group, lookup, filters, target],
  );
  const categories = useMemo(
    () =>
      allCategories.filter(
        category => category.external.length > 0 || category.nested.length > 0,
      ),
    [allCategories],
  );
  const hidden = useMemo(
    () => allCategories.flatMap(category => category.hidden),
    [allCategories],
  );

  // The browser can't scroll to a hidden member, so once the member the hash
  // points to is shown, scroll to it.
  const isTargetRevealed = allCategories.some(category =>
    category.nested.some(
      reflection =>
        reflection.anchor === target && !matchFilters(filters, reflection),
    ),
  );
  useEffect(() => {
    if (isTargetRevealed && target) {
      document.getElementById(target)?.scrollIntoView();
    }
  }, [isTargetRevealed, target]);

  useEffect(() => {
    if (categories.length === 1) return;

    const hash = location.hash.split('-')[0].slice(1);
    for (const category of categories) {
      if (category.anchors.includes(hash)) {
        // TODO Find a way to select the current tab
        // setTabGroupChoices(group.title, category.title);
        return;
      }
    }
  }, [location.hash, categories]);

  return (
    <>
      {categories.length > 0 && (
        <>
          <Heading as={'h2'} id={group.title}>
            {group.title}
          </Heading>
          {categories.length > 1 ? (
            <Tabs groupId={group.title}>
              {categories.map(category => {
                return (
                  <TabItem
                    default={category.anchors.includes(hash)}
                    value={category.title}
                    label={category.title}
                    className="margin-top--lg"
                  >
                    <Category group={category} />
                  </TabItem>
                );
              })}
            </Tabs>
          ) : (
            <Category group={categories[0]} />
          )}
        </>
      )}
      {hidden.map(child => (
        // Only members without their own page are hidden, and those have an anchor.
        <HiddenAnchor key={child.id} id={child.anchor!} />
      ))}
    </>
  );
}

/**
 * An empty, hidden anchor for a member the filters hide. Following a link to it
 * shows the member, see `target` in `Group`.
 */
function HiddenAnchor({ id }: { id: string }) {
  useBrokenLinks().collectAnchor(id);
  return <span id={id} hidden />;
}
