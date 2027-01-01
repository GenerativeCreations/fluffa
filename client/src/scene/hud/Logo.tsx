import { EDITION, GAME_NAME } from "@/state/brand";
import { Icon } from "./icons";

/** Original wordmark: slanted capitals with a gold paw. */
export function Logo({ size = 64, id, center = false }: { size?: number; id?: string; center?: boolean }) {
  return <div className="fluffa-logo" data-center={center || undefined} style={{ fontSize: size }}>
    <h1 id={id}><Icon name="paw" size={size * .92} /><span>{GAME_NAME}</span></h1>
    <p>{EDITION}</p>
  </div>;
}
