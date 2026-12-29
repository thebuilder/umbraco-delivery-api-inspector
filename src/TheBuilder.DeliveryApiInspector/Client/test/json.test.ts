import { describe, expect, it } from "vitest";
import { changedAncestors, diff, formatPath, guidKind, isImageUrl, pathKey, search, type Changes, type Json } from "../src/json.js";

// A trimmed Delivery API response for a home page, as Umbraco 17 returns it.
const home: Json = {
  contentType: "home",
  name: "Home",
  route: { path: "/", startItem: { id: "cc1e073a-20b7-4f4e-bf52-a24e9c24c620", path: "home" } },
  id: "cc1e073a-20b7-4f4e-bf52-a24e9c24c620",
  properties: {
    title: "Really cool title",
    image: [
      { id: "6d60cc72-dd46-4c36-9b19-b65d2dc4717f", name: "Dark Blue", mediaType: "Image", url: "/media/otgga1kg/dark-blue.jpg", extension: "jpg", width: 900 },
    ],
    file: [{ id: "a1b2c3d4-0000-4000-8000-000000000001", mediaType: "File", url: "/media/x/terms.pdf", extension: "pdf" }],
  },
  cultures: { "en-us": { path: "/" } },
};

describe("paths", () => {
  it("writes the path a frontend developer would type after data", () => {
    expect(formatPath(["properties", "image", 0, "url"])).toBe("properties.image[0].url");
    expect(formatPath(["cultures", "en-us", "path"])).toBe('cultures["en-us"].path');
  });
});

describe("search", () => {
  it("finds keys and leaf values in document order, and keeps their ancestors open", () => {
    const { hits, keep } = search(home, "url");
    expect(hits.map(formatPath)).toEqual(["properties.image[0].url", "properties.file[0].url"]);
    expect(keep).toEqual(
      new Set([[], ["properties"], ["properties", "image"], ["properties", "image", 0], ["properties", "image", 0, "url"], ["properties", "file"], ["properties", "file", 0], ["properties", "file", 0, "url"]].map(pathKey)),
    );
  });

  it("matches values without regard to case", () => {
    expect(search(home, "DARK").hits.map(formatPath)).toEqual(["properties.image[0].name", "properties.image[0].url"]);
  });

  it("finds a partly typed path at the topmost row on it, not at every row under it", () => {
    expect(search(home, "properties.ima").hits.map(formatPath)).toEqual(["properties.image"]);
    expect(search(home, "image[0].u").hits.map(formatPath)).toEqual(["properties.image[0].url"]);
  });

  it("reads a path pasted from code, with data. in front", () => {
    expect(search(home, 'data.cultures["en-us"]').hits.map(formatPath)).toEqual(['cultures["en-us"]']);
  });

  it("keeps the rows above a path match open, and not the rows under it", () => {
    expect(search(home, "properties.ima").keep).toEqual(new Set([[], ["properties"], ["properties", "image"]].map(pathKey)));
  });

  it("finds a path that is not open in the tree", () => {
    const deep: Json = { properties: { related: [{ name: "About", properties: { related: [] } }] } };
    expect(search(deep, "properties.related").hits.map(formatPath)).toEqual(["properties.related"]);
    expect(search(deep, "related[0].properties.rel").hits.map(formatPath)).toEqual(["properties.related[0].properties.related"]);
  });

  it("finds nothing for an empty query", () => {
    expect(search(home, "").hits).toEqual([]);
  });
});

/** Changes by readable path, with what only published has under its parent's path. */
const readable = (changes: Changes) => ({
  ...Object.fromEntries([...changes.marked].map(([key, change]) => [formatPath(JSON.parse(key)), change])),
  ...Object.fromEntries([...changes.removed].map(([key, removed]) => [`${formatPath(JSON.parse(key))} removed`, removed])),
});

describe("diff", () => {
  const published: Json = { name: "Home", updateDate: "2023-11-10T22:01:19", properties: { title: "Old", image: null, tags: ["a", "b"], hidden: true } };
  const draft: Json = { name: "Home", updateDate: "2023-11-10T23:14:28", properties: { title: "New", image: [{ id: "x" }], tags: ["a"], extra: 1 } };

  it("reports added, removed and changed entries by path, with the published value", () => {
    expect(readable(diff(published, draft))).toEqual({
      updateDate: { kind: "changed", before: "2023-11-10T22:01:19" },
      "properties.title": { kind: "changed", before: "Old" },
      "properties.image": { kind: "changed", before: null },
      "properties.tags removed": [[1, "b"]],
      "properties removed": [["hidden", true]],
      "properties.extra": { kind: "added" },
    });
  });

  it("finds no changes between equal responses", () => {
    expect(diff(home, structuredClone(home)).count).toBe(0);
  });

  const block = (id: string, text: string): Json => ({ content: { id, contentType: "text", properties: { text } }, settings: null });

  it("marks only the block put in at the top, not the ones below it", () => {
    const before = [block("a", "One"), block("b", "Two")];
    const after = [block("new", "Zero"), block("a", "One"), block("b", "Two, edited")];
    expect(readable(diff(before, after))).toEqual({
      "[0]": { kind: "added" },
      "[2].content.properties.text": { kind: "changed", before: "Two" },
    });
  });

  it("shows a replaced item as removed and added, with both at the same index", () => {
    const changes = diff([{ id: "a", name: "Old" }], [{ id: "b", name: "New" }]);
    expect(readable(changes)).toEqual({ "[0]": { kind: "added" }, " removed": [[0, { id: "a", name: "Old" }]] });
    expect(changes.count).toBe(2);
  });

  it("shows an item that moved, so a new order is never reported as no change", () => {
    expect(readable(diff([{ id: "a" }, { id: "b" }, { id: "c" }], [{ id: "c" }, { id: "a" }, { id: "b" }]))).toEqual({
      "[0]": { kind: "added" },
      " removed": [[2, { id: "c" }]],
    });
  });

  it("compares items without an id in order, between the ones that did not change", () => {
    const before: Json = { links: [{ title: "Docs", url: "/a" }, { title: "Blog", url: "/b" }] };
    const after: Json = { links: [{ title: "Guides", url: "/a" }, { title: "Blog", url: "/b" }, { title: "Shop", url: "/c" }] };
    expect(readable(diff(before, after))).toEqual({
      "links[0].title": { kind: "changed", before: "Docs" },
      "links[2]": { kind: "added" },
    });
  });

  it("opens the branches that hold a change, including one that only lost something", () => {
    const changes = diff({ a: { tags: ["x"] }, b: { title: "Old" }, c: { same: 1 } }, { a: { tags: [] }, b: { title: "New" }, c: { same: 1 } });
    expect(changedAncestors(changes)).toEqual(new Set([[], ["a"], ["a", "tags"], ["b"]].map(pathKey)));
  });
});

describe("Umbraco-aware rows", () => {
  const props = (home as { properties: { image: Json[]; file: Json[] } }).properties;

  it("knows media ids and document ids from where they sit", () => {
    expect(guidKind(props.image[0], "id", 0)).toBe("media");
    expect(guidKind(home, "id", undefined)).toBe("document");
    expect(guidKind((home as { route: { startItem: Json } }).route.startItem, "id", "startItem")).toBe("document");
    expect(guidKind({ id: "6d60cc72-dd46-4c36-9b19-b65d2dc4717f" }, "id", "picked")).toBeUndefined();
  });

  it("offers thumbnails for image media only", () => {
    expect(isImageUrl(props.image[0], "url", "/media/otgga1kg/dark-blue.jpg")).toBe(true);
    expect(isImageUrl(props.file[0], "url", "/media/x/terms.pdf")).toBe(false);
    expect(isImageUrl({ url: "/media/a.jpg" }, "url", "/media/a.jpg")).toBe(false);
  });
});
