import type { TinyMCE } from "tinymce";
import "tinymce/icons/default";
import { __iconNode as bold } from "lucide-react/dist/esm/icons/bold.mjs";
import { __iconNode as check } from "lucide-react/dist/esm/icons/check.mjs";
import { __iconNode as down } from "lucide-react/dist/esm/icons/chevron-down.mjs";
import { __iconNode as up } from "lucide-react/dist/esm/icons/chevron-up.mjs";
import { __iconNode as more } from "lucide-react/dist/esm/icons/ellipsis.mjs";
import { __iconNode as outside } from "lucide-react/dist/esm/icons/external-link.mjs";
import { __iconNode as italic } from "lucide-react/dist/esm/icons/italic.mjs";
import { __iconNode as link } from "lucide-react/dist/esm/icons/link.mjs";
import { __iconNode as list } from "lucide-react/dist/esm/icons/list.mjs";
import { __iconNode as numbers } from "lucide-react/dist/esm/icons/list-ordered.mjs";
import { __iconNode as pencil } from "lucide-react/dist/esm/icons/pencil.mjs";
import { __iconNode as redo } from "lucide-react/dist/esm/icons/redo-2.mjs";
import { __iconNode as plain } from "lucide-react/dist/esm/icons/remove-formatting.mjs";
import { __iconNode as settings } from "lucide-react/dist/esm/icons/settings.mjs";
import { __iconNode as underline } from "lucide-react/dist/esm/icons/underline.mjs";
import { __iconNode as undo } from "lucide-react/dist/esm/icons/undo-2.mjs";
import { __iconNode as unlink } from "lucide-react/dist/esm/icons/unlink.mjs";
import { __iconNode as x } from "lucide-react/dist/esm/icons/x.mjs";

type Shape = [tag: string, attributes: Record<string, string>];

/** A lucide icon as text, for where React does not draw. */
export const svg = (shapes: Shape[], size = 15) =>
  `<svg xmlns="http://www.w3.org/2000/svg" class="line-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${
    shapes.map(([tag, { key: _, ...attributes }]) => `<${tag} ${Object.entries(attributes).map(([k, v]) => `${k}="${v}"`).join(" ")}/>`).join("")}</svg>`;

// The icons of the other windows, as an icon pack of TinyMCE's own. What is not in here comes from its default pack.
(window as { tinymce?: TinyMCE }).tinymce?.IconManager.add("vellum", {
  icons: {
    undo: svg(undo), redo: svg(redo), bold: svg(bold), italic: svg(italic), underline: svg(underline),
    "unordered-list": svg(list), "ordered-list": svg(numbers), link: svg(link), unlink: svg(unlink), "remove-formatting": svg(plain),
    "more-drawer": svg(more), "chevron-down": svg(down, 12), "action-prev": svg(up), "action-next": svg(down), close: svg(x),
    "edit-block": svg(pencil, 14), "new-tab": svg(outside, 14), preferences: svg(settings), checkmark: svg(check, 14),
  },
});
