import Link from "next/link";
import type { Post } from "@/lib/posts";
import styles from "./posts.module.css";

/** Square thumbnails linking to each post. Linked-only posts carry a small tag. */
export function PostGrid({ posts, urls }: { posts: Post[]; urls: Map<string, string> }) {
  return (
    <ul className={styles.grid}>
      {posts.map((p) => {
        const url = urls.get(p.image_path);
        return (
          <li key={p.id}>
            <Link href={`/p/${p.id}`} className={styles.tile} aria-label={p.caption ? `Post: ${p.caption.slice(0, 80)}` : "Post"}>
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
              {url && <img src={url} alt="" loading="lazy" />}
              {p.visibility === "linked" && <span className={styles.badge}>Linked</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
