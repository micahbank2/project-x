// oxlint-disable-next-line effecttsgo/node-builtin-import -- plain digests of bytes already in memory
import * as NodeCrypto from "node:crypto";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

const sha256 = (value: Uint8Array | string) =>
  NodeCrypto.createHash("sha256").update(value).digest("hex");

export interface SiteFile {
  /** Its place on the site. The first page is always index.html. */
  readonly path: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly hash: string;
}
export const siteFile = (path: string, contentType: string, bytes: Uint8Array): SiteFile => ({
  path,
  contentType,
  bytes,
  hash: sha256(bytes),
});
export type SiteContent =
  | { readonly problem: string }
  | {
      readonly problem: null;
      /** Where the first page is in the project's folder. */
      readonly page: string;
      readonly files: ReadonlyArray<SiteFile>;
      readonly warnings: ReadonlyArray<string>;
      readonly digest: string;
    };

const TEXT_TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json",
  webmanifest: "application/manifest+json",
  svg: "image/svg+xml",
};
const OTHER_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  webm: "video/webm",
  pdf: "application/pdf",
};
const MAX_ENTRIES = 5_000;
const MAX_DEPTH = 8;
const MAX_FILES = 300;
const MAX_BYTES = 50_000_000;

/** Shapes that only private keys have. Keys that are meant for a public page are left out. */
const PRIVATE_KEYS =
  /\bsk-(?:ant-|proj-)?[\w-]{20,}|\bsk_live_\w{16,}|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_\w{30,}|\bgithub_pat_\w{30,}|\bxox[abprs]-[\w-]{10,}|-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/u;
const UNFINISHED = /to be added|lorem ipsum|\bTBD\b|\[your [^\]]{1,30}\]/iu;
const MADE_UP =
  /made[- ]up|sample (?:text|review|data|quote)s?|placeholder(?!\s*=)(?:\s+(?:text|review)s?)/iu;

const extension = (name: string) => /\.([a-z0-9]+)$/iu.exec(name)?.[1]?.toLowerCase() ?? "";
const isPage = (name: string) => /\.html?$/iu.test(name);
const depth = (name: string) => name.split("/").length;

/**
 * The project's page with only the files it uses. A file goes along when a file that goes along
 * names it, so notes, settings and other private files in the folder stay private.
 */
export const readSite = Effect.fn("readSite")(function* (root: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const problem = (text: string): SiteContent => ({ problem: text });
  if (!(yield* fileSystem.exists(root))) return problem("This project's folder is missing.");
  const home = yield* fileSystem.realPath(root);

  const found: Array<string> = [];
  const packages = new Set<string>();
  const folders: Array<string> = [""];
  for (let seen = 0, folder = folders.shift(); folder !== undefined; folder = folders.shift()) {
    for (const name of (yield* fileSystem.readDirectory(path.join(home, folder))).toSorted()) {
      if (name.startsWith(".") || name === "node_modules") continue;
      if (++seen > MAX_ENTRIES) return problem("This project is too big to put online from here.");
      const relative = folder === "" ? name : `${folder}/${name}`;
      const full = path.join(home, relative);
      // A link could point at a private file somewhere else on the computer.
      const real = yield* fileSystem.realPath(full).pipe(Effect.orElseSucceed(() => null));
      if (real !== full) continue;
      const info = yield* fileSystem.stat(full);
      if (info.type === "Directory") {
        if (depth(relative) < MAX_DEPTH) folders.push(relative);
      } else if (name === "package.json") packages.add(folder);
      else if (info.type === "File") found.push(relative);
    }
  }

  const pages = found.filter(isPage).toSorted((a, b) => depth(a) - depth(b));
  const first = pages.find((page) => /(?:^|\/)index\.html?$/iu.test(page)) ?? pages[0];
  if (first === undefined) return problem("This project has no finished page yet.");
  if (!/(?:^|\/)index\.html?$/iu.test(first) && pages.length > 1)
    return problem(
      'This project has more than one page, and none is marked as the first. Ask your lead: "Make the first page index.html."',
    );
  const folder = first.includes("/") ? first.slice(0, first.lastIndexOf("/")) : "";
  if ([...packages].some((at) => at === "" || folder === at || folder.startsWith(`${at}/`)))
    return problem(
      "This app has to be built before it can go online, and Project X can't do that yet. Simple pages work today.",
    );

  const inFolder = found
    .filter((file) => folder === "" || file.startsWith(`${folder}/`))
    .map((file) => ({
      path: file === first ? "index.html" : folder === "" ? file : file.slice(folder.length + 1),
      full: path.join(home, file),
      name: file.slice(file.lastIndexOf("/") + 1),
    }))
    .filter(({ name }) => extension(name) in TEXT_TYPES || extension(name) in OTHER_TYPES);

  const files: Array<SiteFile> = [];
  const texts: Array<{ readonly path: string; readonly text: string }> = [];
  let size = 0;
  let next = inFolder.filter((file) => file.full === path.join(home, first));
  let rest = inFolder.filter((file) => file.full !== path.join(home, first));
  while (next.length > 0) {
    let named = "";
    for (const file of next) {
      size += Number((yield* fileSystem.stat(file.full)).size);
      if (size > MAX_BYTES || files.length >= MAX_FILES)
        return problem("This page and its pictures are too big to put online from here.");
      const kind = extension(file.name);
      const bytes = yield* fileSystem.readFile(file.full);
      files.push(siteFile(file.path, TEXT_TYPES[kind] ?? OTHER_TYPES[kind] ?? "", bytes));
      if (!(kind in TEXT_TYPES)) continue;
      const text = new TextDecoder().decode(bytes);
      texts.push({ path: file.path, text });
      named += `${text}\n`;
    }
    const isNamed = (file: (typeof rest)[number]) =>
      named.includes(file.name) || named.includes(encodeURIComponent(file.name));
    next = rest.filter(isNamed);
    rest = rest.filter((file) => !isNamed(file));
  }

  const leaking = texts.find(({ text }) => PRIVATE_KEYS.test(text));
  if (leaking !== undefined)
    return problem(
      `${leaking.path} has what looks like a private key in it. Anyone could copy it and use your account, so this can't go online. Ask your lead to take it out.`,
    );
  const html = texts.filter(({ path: at }) => isPage(at));
  const unfinished = html.map(({ text }) => UNFINISHED.exec(text)?.[0]).find(Boolean);
  const madeUp = html.map(({ text }) => MADE_UP.exec(text)?.[0]).find(Boolean);
  return {
    problem: null,
    page: first,
    files,
    warnings: [
      ...(unfinished ? [`The page still says "${unfinished}" somewhere.`] : []),
      ...(madeUp
        ? [`Something in the page is marked "${madeUp}". Check that nothing made up goes public.`]
        : []),
    ],
    digest: sha256(files.map((file) => `${file.path}\0${file.hash}`).join("\n")),
  } satisfies SiteContent;
});
