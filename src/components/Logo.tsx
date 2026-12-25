import logo from "../../logo.svg";

/** The Vellum mark: the same drawing as the app icon, readable on every theme. */
export default function Logo({ size = 40 }: { size?: number }) {
  return <img src={logo} alt="Vellum" width={size} height={size} draggable={false} />;
}
