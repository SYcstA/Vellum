import type { WidgetName } from "../utils/layout";

/** What the two extra header buttons of a floating widget window do.
 *  Placeholders until the floating-mode phase implements them. */
export function setPin(_name: WidgetName, _on: boolean): void {}

export function close(_name: WidgetName): void {}
