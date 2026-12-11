import styles from "./DuneScene.module.css";

/**
 * Original illustration: Shekhawati dunes at dusk with a generic clock tower
 * and khejri trees on the ridge. Not an official BITS mark.
 */
export function DuneScene({ animated = false, className }: { animated?: boolean; className?: string }) {
  return (
    <div className={`${styles.scene} ${animated ? styles.animated : ""} ${className ?? ""}`} aria-hidden="true">
      <svg className={styles.svg} viewBox="0 0 400 260" preserveAspectRatio="xMidYMax slice" focusable="false">
        <defs>
          <linearGradient id="dune-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className={styles.skyTop} />
            <stop offset="1" className={styles.skyBottom} />
          </linearGradient>
        </defs>
        <rect width="400" height="260" fill="url(#dune-sky)" />
        <g className={styles.sunGroup}>
          <circle className={styles.sun} cx="286" cy="128" r="34" />
        </g>
        <g className={styles.layer}>
          <path className={styles.duneFar} d="M0 160 C 60 132, 120 130, 190 150 S 330 170, 400 140 L400 260 L0 260 Z" />
        </g>
        <g className={styles.layer}>
          <path className={styles.duneMid} d="M0 186 C 70 160, 150 168, 210 182 S 340 196, 400 172 L400 260 L0 260 Z" />
          {/* Clock tower and khejri trees on the ridge */}
          <g className={styles.silhouette}>
            <rect x="96" y="128" width="12" height="42" />
            <rect x="93" y="124" width="18" height="6" />
            <path d="M95 124 L102 110 L109 124 Z" />
            <ellipse cx="146" cy="153" rx="11" ry="6" />
            <rect x="145" y="155" width="2.4" height="17" />
            <ellipse cx="318" cy="172" rx="8" ry="4.5" />
            <rect x="317" y="173" width="2" height="12" />
          </g>
        </g>
        <g className={styles.layer}>
          <path className={styles.duneNear} d="M0 222 C 80 196, 170 204, 240 216 S 350 230, 400 208 L400 260 L0 260 Z" />
        </g>
        <g className={styles.layer}>
          <path className={styles.duneFront} d="M0 246 C 100 232, 220 236, 300 242 S 380 248, 400 240 L400 260 L0 260 Z" />
        </g>
      </svg>
    </div>
  );
}
