import {
  FILE_PREVIEW_RESTORE_SCROLL_METHOD,
  FILE_PREVIEW_SCROLL_METHOD,
  FILE_PREVIEW_SCROLL_RESTORED_METHOD,
  FILE_PREVIEW_SHOW_CHANGE_METHOD,
} from "./protocol.ts";
import { showChange } from "./showChange.js";

const host = window.parent;
if (host !== window) {
  let frame = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        host.postMessage(
          {
            jsonrpc: "2.0",
            method: FILE_PREVIEW_SCROLL_METHOD,
            params: { x: scrollX, y: scrollY },
          },
          "*",
        );
      });
    },
    { passive: true },
  );

  window.addEventListener("message", ({ source, data }) => {
    if (source !== host || data?.jsonrpc !== "2.0") return;
    if (data.method === FILE_PREVIEW_SHOW_CHANGE_METHOD) showChange(data.params?.texts);
    if (data.method !== FILE_PREVIEW_RESTORE_SCROLL_METHOD) return;
    const { x, y } = data.params ?? {};
    if (typeof x !== "number" || typeof y !== "number") return;
    window.scrollTo({ left: x, top: y, behavior: "instant" });
    host.postMessage({ jsonrpc: "2.0", method: FILE_PREVIEW_SCROLL_RESTORED_METHOD }, "*");
  });
}
