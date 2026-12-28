/**
 * Picks an emoji that fits a name, such as 🐕 for "Dog walks". It runs on this device, costs nothing
 * and always gives the same answer for the same name.
 *
 * What a name is about wins over what is done to it: "Fix the login page" is about the login.
 */

/** The name that stands for chats outside any project. It picks an emoji and is never shown. */
export const NO_PROJECT = "No project";

/** Two or more words that mean something else together. */
const PHRASES: ReadonlyArray<readonly [string, string]> = [
  [NO_PROJECT.toLowerCase(), "💬"],
  ["sign in", "🔑"],
  ["sign up", "📝"],
  ["log in", "🔑"],
  ["command center", "🎛️"],
  ["dark mode", "🌙"],
  ["light mode", "☀️"],
  ["garage sale", "🏷️"],
  ["pull request", "🔀"],
  ["to do", "✅"],
  ["real estate", "🏠"],
  ["credit card", "💳"],
  ["thank you", "💐"],
  ["ice cream", "🍦"],
  ["road map", "🗺️"],
  ["home page", "🏠"],
  ["front page", "🏠"],
  ["landing page", "🛬"],
  ["make it pop", "✨"],
  ["phone number", "☎️"],
  ["pull requests", "🔀"],
  ["social media", "📣"],
  ["check in", "👋"],
  ["opening hours", "🕒"],
  ["book a", "📅"],
  ["book an", "📅"],
  ["new york", "🗽"],
  ["real time", "⏱️"],
  ["side bar", "🧭"],
];

/** What a name is about. Emojis drawn in black or dark gray are left out: they vanish on a dark screen. */
const TOPICS: Readonly<Record<string, string>> = {
  "👋": "hello hi hey greeting welcome",
  "🐕": "dog puppy",
  "🐈": "cat kitten",
  "🐾": "pet animal vet",
  "🐦": "bird",
  "🐟": "fish aquarium",
  "🐴": "horse",
  "🍲": "recipe cook soup dinner meal kitchen",
  "🍕": "pizza",
  "🍔": "burger",
  "☕": "coffee cafe",
  "🍺": "beer brewery",
  "🍷": "wine",
  "🍰": "cake bakery dessert",
  "🥗": "food diet nutrition lunch",
  "🍽️": "restaurant menu waiter",
  "🛒": "shop cart grocery store checkout ecommerce",
  "🗺️": "map town city location",
  "📍": "pin place address",
  "✈️": "trip travel flight vacation airline",
  "🏨": "hotel",
  "🧳": "luggage packing itinerary",
  "🚢": "cruise ship boat",
  "🚗": "car auto vehicle driving parking",
  "🚲": "bike bicycle",
  "🏃": "run running marathon",
  "🏋️": "gym workout fitness exercise",
  "🧘": "yoga meditation wellness",
  "⚽": "soccer",
  "🏀": "basketball",
  "🏈": "football fantasy",
  "⚾": "baseball",
  "🎾": "tennis",
  "⛳": "golf",
  "🏆": "award winner tournament league leaderboard",
  "🎮": "game gaming",
  "🎲": "dice random",
  "🧩": "puzzle plugin extension integration",
  "🎵": "music song playlist",
  "🎸": "guitar band",
  "🎧": "podcast audio",
  "🎬": "movie film video documentary",
  "📺": "tv stream",
  "📸": "photo photos image picture camera gallery screenshot",
  "🎨": "design color theme style logo brand art css",
  "✏️": "typo wording copy rename",
  "✍️": "blog write writing article essay",
  "📰": "news newsletter media press",
  "📚": "book library reading study learn course",
  "🏫": "school class student college teacher",
  "🧠": "brain memory knowledge",
  "🔬": "research science lab experiment",
  "🧪": "test testing",
  "💊": "medicine pharmacy pill drug",
  "🩺": "health doctor medical clinic",
  "🦷": "dentist dental",
  "👶": "baby kid child",
  "👪": "family parent genealogy ancestry lineage",
  "💍": "wedding ring engagement",
  "🎂": "birthday",
  "🎉": "party celebration event",
  "🎁": "gift present",
  "💐": "flower thanks",
  "🎄": "christmas holiday",
  "🎃": "halloween",
  "🏠": "home house apartment rent lease mortgage",
  "🛋️": "furniture room decor",
  "🔧": "repair plumber tool maintenance",
  "🌱": "garden plant",
  "🧹": "clean cleanup chore tidy",
  "💰": "money budget finance income salary savings",
  "💳": "pay payment billing stripe invoice subscription",
  "💵": "price pricing cost cash",
  "📈": "stock invest growth sales revenue seo",
  "🧾": "tax receipt expense",
  "🏦": "bank account",
  "📅": "calendar schedule booking appointment date",
  "⏰": "alarm timer deadline",
  "🔔": "reminder notification alert",
  "📬": "email mail inbox",
  "💬": "chat message comment text talk",
  "☎️": "call contact",
  "📱": "phone mobile ios iphone android app",
  "📣": "marketing ad campaign promote launch announcement",
  "🤝": "client customer partner deal crm meeting",
  "💼": "work job business career office",
  "📄": "resume document pdf contract paper file txt",
  "📊": "chart report dashboard analytics metric stats data spreadsheet",
  "📋": "form survey list checklist table",
  "✅": "task todo",
  "🎯": "goal target focus",
  "💡": "idea brainstorm",
  "🔑": "login password auth key access permission",
  "🔒": "security privacy lock secret",
  "👤": "profile user",
  "👥": "team people group community member",
  "🐛": "bug crash error",
  "⚡": "speed fast faster slow performance quick",
  "🔎": "search find filter lookup",
  "🧭": "sidebar navigation nav explore onboarding guide",
  "🔘": "button",
  "🖼️": "icon banner background",
  "🔗": "link url domain",
  "🌐": "website site web browser page internet",
  "🗄️": "database sql backup storage migration",
  "☁️": "cloud server deploy hosting",
  "📡": "api webhook connector",
  "🤖": "bot agent ai robot automation claude",
  "🏭": "factory pipeline workflow",
  "💻": "code computer laptop desktop mac terminal",
  "⚙️": "setting config setup",
  "🌙": "night sleep",
  "☀️": "sun summer",
  "🌦️": "weather",
  "❄️": "winter snow",
  "🌊": "ocean beach surf",
  "⛰️": "mountain hike camping",
  "🌍": "world global language translate",
  "🚀": "startup release ship",
  "🪃": "boomerang",
  "👗": "fashion clothes outfit",
  "💄": "beauty makeup",
  "💇": "hair salon",
  "🗳️": "vote election poll",
  "⚖️": "legal law lawyer",
  "⭐": "review rating favorite star",
  "❤️": "love dating relationship",
  "🧵": "thread",
  "🗓️": "week plan planner roadmap",
  "📦": "package delivery shipping order inventory",
  "🔖": "bookmark save",
  "📝": "note journal draft summary changelog",
  "🏷️": "tag label coupon discount sale",
  "🧮": "calculator calc math sum",
};

/** What is done. Used only when no telling topic is found. */
const ACTIONS: Readonly<Record<string, string>> = {
  "🧹": "remove delete drop prune",
  "🔧": "fix resolve patch debug",
  "✨": "improve polish redesign refresh better beautiful",
  "🐣": "add create new make",
  "🧱": "build implement scaffold",
  "♻️": "refactor rewrite reorganize simplify",
  "👀": "check inspect audit look verify",
  "🔄": "update upgrade sync refresh change",
  "🚚": "move import export transfer",
  "❓": "why how what question explain",
  "⏭️": "skip",
  "🚫": "cancel block stop disable",
};

const NEUTRAL = ["📁", "🗂️", "📦", "🧩", "🎈", "🪁", "🧱", "🪴"] as const;
const STARTS_WITH_EMOJI =
  /^(?:\p{Emoji_Presentation}|\p{Emoji}\uFE0F)(?:\u200D(?:\p{Emoji_Presentation}|\p{Emoji}\uFE0F?))*/u;

function lookup(groups: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
  const words = new Map<string, string>();
  for (const [emoji, list] of Object.entries(groups))
    for (const word of list.split(" ")) if (!words.has(word)) words.set(word, emoji);
  return words;
}
const topicOf = lookup(TOPICS);
const actionOf = lookup(ACTIONS);

/** The word itself, then the forms it may come from: "walks", "cooking", "cities". */
function forms(word: string): ReadonlyArray<string> {
  const found = [word];
  if (word.endsWith("ies")) found.push(`${word.slice(0, -3)}y`);
  if (word.endsWith("es")) found.push(word.slice(0, -2));
  if (word.endsWith("s")) found.push(word.slice(0, -1));
  if (word.endsWith("ing"))
    found.push(word.slice(0, -3), `${word.slice(0, -3)}e`, word.slice(0, -4));
  if (word.endsWith("ed")) found.push(word.slice(0, -2), word.slice(0, -1));
  return found.filter((form) => form.length > 1);
}

function firstMatch(words: ReadonlyArray<string>, table: ReadonlyMap<string, string>) {
  for (const word of words)
    for (const form of forms(word)) {
      const emoji = table.get(form);
      if (emoji !== undefined) return emoji;
    }
  return null;
}

/** Words so common in software names that a more telling one should win. */
const WEAK_TOPICS = new Set([
  "file",
  "txt",
  "page",
  "app",
  "site",
  "website",
  "web",
  "list",
  "text",
  "new",
  "data",
  "user",
  "people",
  "group",
  "home",
  "work",
  "code",
  "client",
  "customer",
]);

const cache = new Map<string, string>();
const CACHE_LIMIT = 2_000;

function pick(title: string): string {
  const own = STARTS_WITH_EMOJI.exec(title.trim());
  if (own) return own[0];
  const words = title
    .replace(/<[^>]*>/g, " ")
    // "myDogApp" is three words.
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const text = ` ${words.join(" ")} `;
  const strong = words.filter((word) => !forms(word).some((form) => WEAK_TOPICS.has(form)));
  const phrase = PHRASES.find(([value]) => text.includes(` ${value} `));
  if (phrase && !/ (home|front|landing) page /.test(` ${phrase[0]} `)) return phrase[1];
  const topic = firstMatch(strong, topicOf);
  if (topic) return topic;
  if (phrase) return phrase[1];
  const fallback = firstMatch(words, actionOf) ?? firstMatch(words, topicOf);
  if (fallback) return fallback;
  let hash = 0;
  for (const glyph of text) hash = (hash * 31 + (glyph.codePointAt(0) ?? 0)) >>> 0;
  return NEUTRAL[hash % NEUTRAL.length]!;
}

export function titleEmoji(title: string): string {
  const known = cache.get(title);
  if (known !== undefined) return known;
  if (cache.size >= CACHE_LIMIT) cache.clear();
  const emoji = pick(title);
  cache.set(title, emoji);
  return emoji;
}
