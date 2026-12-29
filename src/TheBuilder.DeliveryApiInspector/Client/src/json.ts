/** Paths, search and diff over a Delivery API response. No DOM, so it is unit tested. */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Segment = string | number;

const identifier = /^[A-Za-z_$][\w$]*$/;

/** A path as a frontend developer writes it after `data`: properties.image[0].url, cultures["en-us"].path. */
export function formatPath(segments: readonly Segment[]): string {
  let out = "";
  for (const segment of segments) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
    } else if (identifier.test(segment)) {
      out += out ? `.${segment}` : segment;
    } else {
      out += `[${JSON.stringify(segment)}]`;
    }
  }
  return out;
}

/** The path's key for maps and sets: unambiguous, unlike the formatted path. */
export const pathKey = (segments: readonly Segment[]): string => JSON.stringify(segments);

export const isContainer = (value: Json | undefined): value is Json[] | { [key: string]: Json } =>
  value !== null && typeof value === "object";

export function children(value: Json[] | { [key: string]: Json }): [Segment, Json][] {
  return Array.isArray(value) ? value.map((item, index) => [index, item]) : Object.entries(value);
}

/** Whether a key or a leaf value contains the query, ignoring case. Containers match on their key only. */
export function matches(key: Segment | null, value: Json, query: string): boolean {
  if (!query) {
    return false;
  }
  const needle = query.toLowerCase();
  if (typeof key === "string" && key.toLowerCase().includes(needle)) {
    return true;
  }
  return !isContainer(value) && String(value).toLowerCase().includes(needle);
}

/**
 * Every row that matches, in document order, and the set of rows a filtered tree keeps open: each
 * match and its ancestors. A row matches on its key or its leaf value, or, when the query looks like
 * a path (it has a . or a [), on its path as formatPath writes it, so properties.rel finds
 * properties.related. Only the topmost row on a matching path counts, not everything under it.
 */
export function search(root: Json, query: string): { hits: Segment[][]; keep: Set<string> } {
  const hits: Segment[][] = [];
  const keep = new Set<string>();
  const needle = /[.[]/.test(query) ? query.replace(/^(data|\$)(?=[.[])/, "").replace(/^\./, "").toLowerCase() : undefined;
  const walk = (key: Segment | null, value: Json, path: Segment[], parentOnPath: boolean): boolean => {
    const onPath = !!needle && key !== null && formatPath(path).toLowerCase().includes(needle);
    let found = key !== null && ((onPath && !parentOnPath) || matches(key, value, query));
    if (found) {
      hits.push(path);
    }
    if (isContainer(value)) {
      for (const [childKey, child] of children(value)) {
        if (walk(childKey, child, [...path, childKey], onPath)) {
          found = true;
        }
      }
    }
    if (found) {
      keep.add(pathKey(path));
    }
    return found;
  };
  if (query) {
    walk(null, root, [], false);
  }
  return { hits, keep };
}

/** What a row in the draft is: only there, or a value that differs from the published one. */
export type Change = { kind: "added" } | { kind: "changed"; before: Json };

/** What publishing a draft would change. */
export interface Changes {
  /** Added and changed values, by their path in the draft. */
  marked: Map<string, Change>;
  /** Values only in published, by the draft path of what held them, each with its published key. */
  removed: Map<string, [Segment, Json][]>;
  count: number;
}

/**
 * What changed from `before` (published) to `after` (draft). A value whose type changes, or any
 * leaf that differs, is one change; containers of the same type are compared entry by entry, and
 * lists item by item as pairItems lines them up.
 */
export function diff(before: Json, after: Json): Changes {
  const changes: Changes = { marked: new Map(), removed: new Map(), count: 0 };
  const mark = (path: Segment[], change: Change) => {
    changes.marked.set(pathKey(path), change);
    changes.count++;
  };
  const remove = (parent: Segment[], key: Segment, value: Json) => {
    const at = pathKey(parent);
    changes.removed.set(at, [...(changes.removed.get(at) ?? []), [key, value]]);
    changes.count++;
  };
  const walk = (a: Json, b: Json, path: Segment[]) => {
    if (Array.isArray(a) && Array.isArray(b)) {
      const pairs = pairItems(a, b);
      const kept = new Set(pairs.values());
      a.forEach((value, index) => {
        if (!kept.has(index)) remove(path, index, value);
      });
      b.forEach((value, index) => {
        const from = pairs.get(index);
        if (from === undefined) mark([...path, index], { kind: "added" });
        else walk(a[from], value, [...path, index]);
      });
    } else if (isContainer(a) && isContainer(b) && !Array.isArray(a) && !Array.isArray(b)) {
      for (const [key, value] of Object.entries(a)) {
        if (!Object.hasOwn(b, key)) remove(path, key, value);
      }
      for (const [key, value] of Object.entries(b)) {
        if (Object.hasOwn(a, key)) walk(a[key], value, [...path, key]);
        else mark([...path, key], { kind: "added" });
      }
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      mark(path, { kind: "changed", before: a });
    }
  };
  walk(before, after, []);
  return changes;
}

/** The id of a picked item, or of a block's content. Undefined for anything else, such as a tag. */
function itemId(item: Json): string | undefined {
  if (!isContainer(item) || Array.isArray(item)) return undefined;
  if (typeof item.id === "string") return item.id;
  return item.content === undefined ? undefined : itemId(item.content);
}

/**
 * Which published item each draft item is, by index, so an item put in at the top does not make
 * every item below it look changed. Items are the same when their ids are, or without an id when
 * they are equal, and the longest run in the same order is kept: an item that moved shows as
 * removed and added. Items without an id between two that match are paired in order.
 */
function pairItems(before: Json[], after: Json[]): Map<number, number> {
  const sign = (item: Json) => itemId(item) ?? JSON.stringify(item);
  const a = before.map(sign);
  const b = after.map(sign);
  // The longest common subsequence: longest[i][j] is its length from a[i] and b[j] on.
  const longest = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      longest[i][j] = a[i] === b[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
    }
  }
  const pairs = new Map<number, number>();
  let looseBefore: number[] = [];
  let looseAfter: number[] = [];
  const pairLoose = () => {
    looseAfter.slice(0, looseBefore.length).forEach((index, at) => pairs.set(index, looseBefore[at]));
    looseBefore = [];
    looseAfter = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      pairLoose();
      pairs.set(j++, i++);
    } else if (j === b.length || (i < a.length && longest[i + 1][j] >= longest[i][j + 1])) {
      if (itemId(before[i]) === undefined) looseBefore.push(i);
      i++;
    } else {
      if (itemId(after[j]) === undefined) looseAfter.push(j);
      j++;
    }
  }
  pairLoose();
  return pairs;
}

/** The paths under which something changed, so the Changes view can open exactly those. */
export function changedAncestors(changes: Changes): Set<string> {
  const open = new Set<string>();
  const add = (path: Segment[]) => {
    for (let length = 0; length <= path.length; length++) open.add(pathKey(path.slice(0, length)));
  };
  for (const key of changes.marked.keys()) add((JSON.parse(key) as Segment[]).slice(0, -1));
  for (const key of changes.removed.keys()) add(JSON.parse(key) as Segment[]);
  return open;
}

export const isGuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export type ItemKind = "document" | "media";

/**
 * What a GUID in a Delivery API response points at, read from where it sits: the `id` of an object
 * with a `mediaType` is media, the `id` of one with a `contentType` and a `route` (or of a
 * `startItem`) is a document. Undefined when the shape does not say.
 */
export function guidKind(parent: Json | undefined, key: Segment, parentKey: Segment | undefined): ItemKind | undefined {
  if (key !== "id" || !isContainer(parent) || Array.isArray(parent)) {
    return undefined;
  }
  if ("mediaType" in parent) {
    return "media";
  }
  if (("contentType" in parent && "route" in parent) || parentKey === "startItem") {
    return "document";
  }
  return undefined;
}

const imageExtensions = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "svg", "bmp", "tif", "tiff"]);

/** Whether `url` in this object is an image the backoffice can show a thumbnail of. */
export function isImageUrl(parent: Json | undefined, key: Segment, value: Json): value is string {
  if (key !== "url" || typeof value !== "string" || !isContainer(parent) || Array.isArray(parent) || !("mediaType" in parent)) {
    return false;
  }
  const extension = typeof parent.extension === "string" ? parent.extension : value.split("?")[0].split(".").pop();
  return !!extension && imageExtensions.has(extension.toLowerCase());
}
