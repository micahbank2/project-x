import { activeWebProduct } from "../product/activeWebProduct";

/** Emojis in place of project icons belong to Project X, so a build without it keeps the original icons. */
export const showsTitleEmoji = () =>
  activeWebProduct().features.some((feature) => feature.id === "glasshouse.web");
