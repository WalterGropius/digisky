import { starsInView, type SkyState } from '../engine/index';

/** The real stars over the place shown, in the ink colour, so the ember filter warms them too. */
export function Stars({ state }: { state: SkyState }) {
  const stars = starsInView(state.date, state.lat, state.lon, state.sun.altitude, state.palette);
  if (!stars.length) return null;
  return (
    <svg className="stars" aria-hidden="true">
      {stars.map((s) => (
        // The horizon is at 80 % of the height, as in the shader.
        <circle key={s.name} cx={`${s.x * 100}%`} cy={`${s.y * 80}%`} r={Math.max(0.7, 2.1 - s.magnitude * 0.42)} opacity={s.brightness} />
      ))}
    </svg>
  );
}
