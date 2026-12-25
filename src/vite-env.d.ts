/// <reference types="vite/client" />

/** The shapes of an icon, for where React does not draw it. */
declare module "lucide-react/dist/esm/icons/*" {
  export const __iconNode: [tag: string, attributes: Record<string, string>][];
}
