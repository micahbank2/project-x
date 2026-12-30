import {
  type Bot,
  type BotAppearance,
  defaultBotAppearance,
  type FactoryRole,
} from "@t3tools/tasks-contracts/v1";
import type { AvatarDefinition } from "open-bot-avatar";

export interface BotFaceLook {
  readonly name: string;
  readonly color: string;
  readonly definition: AvatarDefinition;
}

/** Drawn by Open Bot Avatar. A bot saves the `definition.id`, so these ids stay as they are. */
export const botFaces: ReadonlyArray<BotFaceLook> = [
  {
    name: "Friday",
    color: "#c26be8",
    definition: {
      version: 1,
      id: "chat",
      name: "Chat",
      body: {
        path: "M28 14H72C82 14 90 22 90 32V54C90 64 82 72 72 72H42L25 86C23.5 87.3 21.5 86 22.3 84L27 71.5C17 70 10 63 10 54V32C10 22 18 14 28 14Z",
      },
      eyes: { x: 50, y: 42, spacing: 18, scale: 1.25 },
    },
  },
  {
    name: "Builder",
    color: "#ff5a2e",
    definition: {
      version: 1,
      id: "hammer",
      name: "Hammer",
      body: {
        path: "M26 16H60C74 16 85 22 91 36C92 39 89 41 86 39C80 35 75 36 70 42C68 45 65 46 62 46H26C24 46 23 45 22 44H17C12 44 9 41 9 37V25C9 21 12 18 17 18H22C23 17 24 16 26 16ZM39 42H55L58 82C58 86 55 89 51 89H43C39 89 36 86 36 82Z",
      },
      eyes: { x: 43, y: 31, spacing: 16, scale: 1 },
    },
  },
  {
    name: "Checker",
    color: "#1f7cf2",
    definition: {
      version: 1,
      id: "magnifier",
      name: "Magnifier",
      body: {
        path: "M41 12A29 29 0 0 1 64.44 58.08L68.50 62.13A8 8 0 0 1 75.65 64.33L87.67 76.36A8 8 0 0 1 76.36 87.67L64.33 75.65A8 8 0 0 1 62.13 68.50L58.08 64.44A29 29 0 1 1 41 12Z",
      },
      eyes: { x: 41, y: 40, spacing: 17, scale: 1.15 },
    },
  },
  {
    name: "Tester",
    color: "#a5cf2a",
    definition: {
      version: 1,
      id: "clipboard",
      name: "Clipboard",
      body: {
        path: "M41 15C42 10 45 8 50 8C55 8 58 10 59 15H62C65 15 67 17 67 20V24H76C81 24 84 27 84 32V83C84 88 81 91 76 91H24C19 91 16 88 16 83V32C16 27 19 24 24 24H33V20C33 17 35 15 38 15Z",
      },
      eyes: { x: 50, y: 53, spacing: 18, scale: 1.2 },
    },
  },
  {
    name: "Idea Bot",
    color: "#f8b01c",
    definition: {
      version: 1,
      id: "lightbulb",
      name: "Lightbulb",
      body: {
        path: "M36 72V66C36 60 18 55 18 40A32 32 0 0 1 82 40C82 55 64 60 64 66V72ZM36 68H64V77A4 4 0 0 1 60 81H40A4 4 0 0 1 36 77ZM43 78H57V84A4 4 0 0 1 53 88H47A4 4 0 0 1 43 84Z",
      },
      eyes: { x: 50, y: 40, spacing: 17, scale: 1.2 },
    },
  },
  {
    name: "Scout",
    color: "#1fbf68",
    definition: {
      version: 1,
      id: "binoculars",
      name: "Binoculars",
      body: {
        path: "M24 14H36C39 14 41 16 41 19V26C43 27 45 28 46 30H54C55 28 57 27 59 26V19C59 16 61 14 64 14H76C79 14 81 16 81 19V27C86 38 92 54 92 72C92 80 88 85 81 85H66C59 85 56 80 56 73V66H44V73C44 80 41 85 34 85H19C12 85 8 80 8 72C8 54 14 38 19 27V19C19 16 21 14 24 14Z",
      },
      eyes: { x: 50, y: 48, spacing: 28, scale: 1.15 },
    },
  },
  {
    name: "Security",
    color: "#8d99a8",
    definition: {
      version: 1,
      id: "shield",
      name: "Shield",
      body: {
        path: "M50 14C60 18 72 18 82 16Q86 16 86 20L86 46C86 64 72 78 54 86.5Q50 88.5 46 86.5C28 78 14 64 14 46L14 20Q14 16 18 16C28 18 40 18 50 14Z",
      },
      eyes: { x: 50, y: 42, spacing: 17, scale: 1.15 },
    },
  },
  {
    name: "Watcher",
    color: "#e23b5a",
    definition: {
      version: 1,
      id: "bell",
      name: "Bell",
      body: {
        path: "M50 9C55 9 58 12 58 17V20C71 23 78 34 78 47C78 58 80 63 86 68C91 72 89 79 83 79H17C11 79 9 72 14 68C20 63 22 58 22 47C22 34 29 23 42 20V17C42 12 45 9 50 9ZM50 72A10.5 10.5 0 0 1 50 93A10.5 10.5 0 0 1 50 72Z",
      },
      eyes: { x: 50, y: 47, spacing: 17, scale: 1.15 },
    },
  },
  {
    name: "Writer",
    color: "#f06fa8",
    definition: {
      version: 1,
      id: "pencil",
      name: "Pencil",
      body: {
        path: "M66 11A7 7 0 0 1 76 11L89 24A7 7 0 0 1 89 34L82 41L59 18ZM62 15L85 38L40 83L14 90A3.4 3.4 0 0 1 10 86L17 60Z",
      },
      eyes: { x: 51, y: 46, spacing: 15, scale: 1.05 },
    },
  },
  {
    name: "Designer",
    color: "#16b5b0",
    definition: {
      version: 1,
      id: "palette",
      name: "Palette",
      body: {
        path: "M50 13C74 13 92 28 92 48C92 61 83 66 73 64C64 62 60 68 63 75C67 83 60 88 50 88C26 88 8 71 8 50C8 29 26 13 50 13ZM22 53A5.5 5.5 0 1 0 22 64A5.5 5.5 0 1 0 22 53ZM37 67A5.5 5.5 0 1 0 37 78A5.5 5.5 0 1 0 37 67Z",
      },
      eyes: { x: 50, y: 39, spacing: 18, scale: 1.2 },
    },
  },
  {
    name: "Explainer",
    color: "#a9713f",
    definition: {
      version: 1,
      id: "book",
      name: "Book",
      body: {
        path: "M50 26C58 18 74 16 88 18A4 4 0 0 1 92 22V72A4 4 0 0 1 88 76C74 74 58 77 50 84C42 77 26 74 12 76A4 4 0 0 1 8 72V22A4 4 0 0 1 12 18C26 16 42 18 50 26Z",
      },
      eyes: { x: 50, y: 48, spacing: 22, scale: 1.2 },
    },
  },
  {
    name: "Cleaner",
    color: "#6cc4f5",
    definition: {
      version: 1,
      id: "watering-can",
      name: "Watering can",
      body: {
        path: "M32 38H62C68 38 71 41 72 47L74 76C74.5 82 70 86 64 86H30C24 86 19.5 82 20 76L22 47C23 41 26 38 32 38ZM23 63C14 63 8.5 57 8.5 48C8.5 37 13 30.5 19 30.5C25 30.5 28.5 34 30 39.5L26 52ZM23.5 42C22 38 20 36 17.5 36C15 36 14 41 14 48C14 54 16 57.5 22 58L23.5 47ZM69 66C75 61 78 55 80 46.5L88 49.5C85 62 80 73 72 81ZM78.7 43A7 4.5 25 0 1 91.3 49A7 4.5 25 0 1 78.7 43Z",
      },
      eyes: { x: 47, y: 61, spacing: 16, scale: 1.15 },
    },
  },
  {
    name: "Sprout",
    color: "#d9b98c",
    definition: {
      version: 1,
      id: "sprout",
      name: "Sprout",
      body: {
        path: "M49.5 19H50.5A3 3 0 0 1 53.5 22V46H46.5V22A3 3 0 0 1 49.5 19ZM49 38C36 41 22.5 36 17.6 23.4A1.4 1.4 0 0 1 18.4 21.6C29 17.5 41.5 21.5 49 34ZM51 30C57 14.5 72 8.5 82.6 11.8A1.4 1.4 0 0 1 83.5 13.4C80.5 27.5 66 35.5 51 34ZM24 44H76A4 4 0 0 1 80 48V54A4 4 0 0 1 76 58H24A4 4 0 0 1 20 54V48A4 4 0 0 1 24 44ZM24 56H76L71 84C70.4 87.5 68 90 64.5 90H35.5C32 90 29.6 87.5 29 84Z",
      },
      eyes: { x: 50, y: 71, spacing: 16, scale: 1.05 },
    },
  },
];

/** Undefined for a bot without a face, and for a face that only a newer app knows. */
export const botFaceOf = (appearance: Pick<BotAppearance, "face"> | null | undefined) =>
  botFaces.find(({ definition }) => definition.id === appearance?.face);

/** An app that does not know the faces draws the shape. */
export const FRIDAY_LOOK: BotAppearance = {
  shape: "cloud",
  color: "purple",
  accessory: "none",
  face: "chat",
};

export const WORKER_LOOKS: Readonly<Record<FactoryRole, BotAppearance>> = {
  builder: { shape: "squircle", color: "blue", accessory: "none", face: "hammer" },
  checker: { shape: "triangle", color: "coral", accessory: "none", face: "magnifier" },
  tester: { shape: "drop", color: "teal", accessory: "none", face: "clipboard" },
};

/** Whether nobody chose a look for this bot. */
export function hasDefaultLook(
  bot: Pick<Bot, "appearance"> & { readonly agent: Pick<Bot["agent"], "id"> },
) {
  const { agent, appearance } = bot;
  if (appearance == null) return true;
  const { shape, color, accessory } = defaultBotAppearance(agent.id);
  return (
    appearance.face === undefined &&
    appearance.portrait === undefined &&
    appearance.style === undefined &&
    appearance.shape === shape &&
    appearance.color === color &&
    appearance.accessory === accessory
  );
}
